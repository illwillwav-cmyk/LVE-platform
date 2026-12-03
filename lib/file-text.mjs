// Server only: the words inside an uploaded file, for site search. Plain .mjs with no path aliases so
// scripts/site-file-text-backfill.mjs runs it with plain node. PDF through pdfjs-dist (already installed, legacy
// build for Node), .docx by unzipping word/document.xml with node:zlib, text files as UTF-8. Anything else: ''.
import { inflateRawSync } from 'node:zlib'

// tsvector refuses more than 1 MB; this many characters stays well under it and covers any real spec sheet.
export const MAX_TEXT = 200_000

const ext = (name) => (name.toLowerCase().match(/\.([a-z0-9]+)$/) ?? [])[1] ?? ''

/** @param {string} name @param {string | null} mime */
export function textKind(name, mime) {
  const e = ext(name)
  if (e === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (e === 'docx') return 'docx'
  if (['txt', 'csv', 'md', 'log'].includes(e) || mime?.startsWith('text/')) return 'text'
  return null
}

/** @param {Uint8Array} bytes */
async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false, verbosity: 0 })
  const doc = await task.promise
  const parts = []
  let length = 0
  try {
    for (let n = 1; n <= doc.numPages && length < MAX_TEXT; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      const page = content.items.map((i) => ('str' in i ? i.str : '')).join(' ')
      parts.push(page)
      length += page.length
    }
  } finally {
    await task.destroy()
  }
  return parts.join('\n')
}

// One entry out of a zip, by its central directory (a .docx is a zip). Null when it isn't there.
/** @param {Uint8Array} bytes @param {string} want */
function unzipEntry(bytes, want) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return null
  let p = v.getUint32(end + 16, true)
  const count = v.getUint16(end + 10, true)
  for (let i = 0; i < count && v.getUint32(p, true) === 0x02014b50; i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen))
    if (name === want) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
      const data = bytes.subarray(start, start + size)
      return method === 8 ? inflateRawSync(data) : method === 0 ? data : null
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  return null
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** @param {Uint8Array} bytes */
function docxText(bytes) {
  const xml = unzipEntry(bytes, 'word/document.xml')
  if (!xml) return ''
  return new TextDecoder().decode(xml)
    .replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => XML_ENTITIES[e])
}

/**
 * The file's words, whitespace squeezed, at most MAX_TEXT characters; '' for a file kind with no text.
 * @param {Uint8Array} bytes @param {string} name @param {string | null} mime
 * @returns {Promise<string>}
 */
export async function extractText(bytes, name, mime) {
  const kind = textKind(name, mime)
  const raw = kind === 'pdf' ? await pdfText(bytes) : kind === 'docx' ? docxText(bytes) : kind === 'text' ? new TextDecoder().decode(bytes) : ''
  return raw.replace(/\u0000/g, '').replace(/[ \t\r\f\v]+/g, ' ').replace(/\n\s*/g, '\n').trim().slice(0, MAX_TEXT)
}
