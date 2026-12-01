import { expect, test, vi } from 'vitest'

// A stand-in PDF.js: each getDocument is one loading task; a page read through it charges `perPage` bytes.
const h = vi.hoisted(() => ({ tasks: [] as { destroyed: boolean; transport: { requestDataRange(b: number, e: number): void } }[], perPage: 0 }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  PDFDataRangeTransport: class {
    constructor(readonly length: number) {}
    onDataRange() {}
  },
  getDocument({ range }: { range: { requestDataRange(b: number, e: number): void } }) {
    const t = { destroyed: false, transport: range, destroy: async () => { t.destroyed = true } }
    h.tasks.push(t)
    const doc = {
      numPages: 3,
      getPageLabels: async () => null,
      async getPage() {
        range.requestDataRange(0, h.perPage)
        await new Promise((r) => setTimeout(r, 5))
        if (t.destroyed) throw new Error('Worker was destroyed')
        return { view: [0, 0, 100, 100], rotate: 0, userUnit: 1, cleanup() {} }
      },
    }
    return { ...t, promise: Promise.resolve(doc), destroy: t.destroy }
  },
}))

import { openPdf, REOPEN_AFTER_BYTES } from './pdf'

// A file that reports any size and hands back empty slices of the asked length, without holding the bytes.
const bigFile = { size: 10e9, name: 'set.pdf', slice: (b: number, e: number) => ({ arrayBuffer: async () => ({ byteLength: e - b }) }) } as unknown as Blob

test('overlapping page() calls past the reopen threshold reopen once and never lose a page', async () => {
  h.tasks.length = 0
  h.perPage = REOPEN_AFTER_BYTES + 1
  const doc = await openPdf(bigFile)
  const first = await doc.page(1)
  first.release()
  // read is now past the threshold and no page is in use: the next calls overlap.
  const pages = await Promise.all([doc.page(2), doc.page(3)])
  expect(pages).toHaveLength(2)
  expect(h.tasks).toHaveLength(2) // the first open, then exactly one reopen
  expect(h.tasks.filter((t) => !t.destroyed)).toHaveLength(1)
  pages.forEach((p) => p.release())
  await doc.close()
})

test('a reopen never destroys the task under a page() that is still loading', async () => {
  h.tasks.length = 0
  h.perPage = REOPEN_AFTER_BYTES + 1
  const doc = await openPdf(bigFile)
  const a = doc.page(1) // passes the check, then its read crosses the threshold while it waits
  await new Promise((r) => setTimeout(r, 1)) // a's slice has landed; its getPage is still waiting
  const b = doc.page(2)
  const pages = await Promise.all([a, b])
  expect(pages).toHaveLength(2)
  pages.forEach((p) => p.release())
  await doc.close()
})
