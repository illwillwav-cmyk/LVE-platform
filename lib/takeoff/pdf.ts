// The only file that imports pdfjs-dist, and only dynamically, in the browser, on the import path (Task 6).
// Nothing that shows a stored sheet imports it. The drawing-set PDF is read from the estimator's disk in slices and is
// never uploaded, stored or read whole.
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PageGeom } from './geometry'

export class PdfOpenError extends Error {
  constructor(readonly reason: 'password' | 'invalid' | 'damaged' | 'other') {
    super(`PDF could not be opened (${reason})`)
    this.name = 'PdfOpenError'
  }
}

export interface PdfPage {
  geom: PageGeom
  // Draws the page at its own /Rotate, `scale` pixels per page-space unit, annotations included. Canvas pixel (0, 0) is
  // pixel (x, y) of that full-page image. The caller sizes the canvas. A cancelled render resolves `done` without throwing.
  render(canvas: HTMLCanvasElement, o: { scale: number; x: number; y: number }): { done: Promise<void>; cancel(): void }
  release(): void
}

export interface PdfDoc {
  pageCount: number
  labels: (string | null)[]
  bytesRead(): number
  page(pageNo: number): Promise<PdfPage>
  close(): Promise<void>
}

// A slice once read stays in PDF.js's whole-file buffer; past this, page() reopens the document when no page is in use.
export const REOPEN_AFTER_BYTES = 256 * 1024 * 1024
// Bytes PDF.js may ask for before the document is open. A damaged index makes it ask for the whole file; that is refused.
export const openBudget = (size: number) => Math.max(256 * 1024 * 1024, size / 10)

type PdfJs = typeof import('pdfjs-dist')
let lib: Promise<PdfJs> | null = null
function pdfjs(): Promise<PdfJs> {
  lib ??= import('pdfjs-dist').then((p) => {
    p.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
    return p
  })
  return lib
}

const ROTATIONS = [0, 90, 180, 270] as const
const geomOf = (p: PDFPageProxy): PageGeom => ({
  view: p.view as PageGeom['view'],
  rotate: ROTATIONS.find((r) => r === ((p.rotate % 360) + 360) % 360) ?? 0,
  userUnit: p.userUnit,
})

// Rejects with PdfOpenError, or with an Error whose message says the file can no longer be read from disk.
export async function openPdf(file: Blob): Promise<PdfDoc> {
  const p = await pdfjs()
  const name = (file as File).name || 'The file'
  let read = 0, readAtOpen = 0, inUse = 0
  let reopening: Promise<void> | null = null
  const lostError = new Error(`${name} can no longer be read from disk. Choose the file again.`)
  let failLost!: () => void
  // The transport has no error channel: a slice that cannot be read rejects this, and every wait is raced against it.
  const lost = new Promise<never>((_, reject) => { failLost = () => reject(lostError) })
  lost.catch(() => {})
  const raced = <T,>(x: Promise<T>) => Promise.race([x, lost])

  class FileRangeTransport extends p.PDFDataRangeTransport {
    constructor(private allow: (n: number) => boolean, private onFail: () => void) { super(file.size, null) }
    requestDataRange(begin: number, end: number) {
      if (!this.allow(end - begin)) return
      file.slice(begin, end).arrayBuffer().then((b) => { read += b.byteLength; this.onDataRange(begin, new Uint8Array(b)) }, this.onFail)
    }
  }

  let task: PDFDocumentLoadingTask
  let doc: PDFDocumentProxy
  const open = async () => {
    let opened = false, asked = 0
    let refuse!: (e: Error) => void
    const refused = new Promise<never>((_, reject) => { refuse = reject })
    const transport = new FileRangeTransport(
      (n) => {
        if (opened) return true
        asked += n
        if (asked <= openBudget(file.size)) return true
        refuse(new PdfOpenError('damaged'))
        void task.destroy()
        return false
      },
      () => { failLost(); void task.destroy() },
    )
    // The file length comes from the transport: pdfjs-dist 6.5 has no `length` option.
    task = p.getDocument({ range: transport, disableAutoFetch: true, disableStream: true })
    try {
      doc = await Promise.race([task.promise, refused, lost])
    } catch (e) {
      void task.destroy()
      if (e === lostError || e instanceof PdfOpenError) throw e
      const kind = (e as { name?: string })?.name
      throw new PdfOpenError(kind === 'PasswordException' ? 'password' : kind === 'InvalidPDFException' ? 'invalid' : 'other')
    }
    opened = true
    readAtOpen = read
  }

  await open()
  const labels = await raced(doc!.getPageLabels())
  const pageCount = doc!.numPages

  return {
    pageCount,
    labels: Array.from({ length: pageCount }, (_, i) => labels?.[i] || null),
    bytesRead: () => read,
    async page(pageNo) {
      // Counted before any wait, so a reopen starts only when no other page() is loading or held, and later calls
      // wait for that one reopen instead of starting their own.
      inUse++
      let page: PDFPageProxy
      try {
        if (inUse === 1 && read - readAtOpen > REOPEN_AFTER_BYTES) reopening = task.destroy().then(open)
        await reopening
        page = await raced(doc.getPage(pageNo))
      } catch (e) {
        inUse--
        throw e
      }
      let released = false
      return {
        geom: geomOf(page),
        render(canvas, { scale, x, y }) {
          // PDF.js's viewport multiplies its scale by the page's UserUnit, so divide it out here.
          const t = page.render({ canvas, viewport: page.getViewport({ scale: scale / page.userUnit }), transform: [1, 0, 0, 1, -x, -y] })
          const done = raced(t.promise).catch((e) => { if ((e as { name?: string })?.name !== 'RenderingCancelledException') throw e })
          return { done, cancel: () => t.cancel() }
        },
        release() { if (released) return; released = true; inUse--; page.cleanup() },
      }
    },
    close: () => task.destroy(),
  }
}
