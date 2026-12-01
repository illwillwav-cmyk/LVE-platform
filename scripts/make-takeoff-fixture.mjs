// Writes the takeoff test fixtures, byte-identical on every run (no dates, no random ids):
//   e2e/fixtures/takeoff-set.pdf  three pages labelled E-101..E-103: a plain ARCH E sheet, the same with /Rotate 90 and an
//                                 unflattened Bluebeam-style markup, and a page whose media box does not start at 0,0
//   e2e/fixtures/blank.png        a 64 x 48 white PNG, the stand-in sheet image the browser tests seed
// Node built-ins only: no installed package writes /Rotate or an offset media box.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const dir = path.join(import.meta.dirname, '..', 'e2e', 'fixtures')
fs.mkdirSync(dir, { recursive: true })

// --- PDF -------------------------------------------------------------------------------------------------------------
const pages = [
  { label: 'E-101', box: [0, 0, 3456, 2592] },
  { label: 'E-102', box: [0, 0, 3456, 2592], rotate: 90, markup: true },
  { label: 'E-103', box: [100, 100, 1324, 892] },
]

function content({ label, box: [x0, y0, x1, y1] }) {
  const w = x1 - x0, h = y1 - y0
  const cross = (x, y) => `${x - 12} ${y} m ${x + 12} ${y} l ${x} ${y - 12} m ${x} ${y + 12} l S`
  return [
    `1 w ${x0 + 36} ${y0 + 36} ${w - 72} ${h - 72} re S`,
    // 900 pt = 100 ft at 1/8" = 1'-0", with end ticks and its dimension text
    `2 w ${x0 + 300} ${y0 + 300} m ${x0 + 1200} ${y0 + 300} l S`,
    `${x0 + 300} ${y0 + 288} m ${x0 + 300} ${y0 + 312} l ${x0 + 1200} ${y0 + 288} m ${x0 + 1200} ${y0 + 312} l S`,
    `BT /F1 24 Tf ${x0 + 700} ${y0 + 320} Td (100'-0") Tj ET`,
    `4 w ${cross(x0 + 500, y0 + 500)} ${cross(x0 + 700, y0 + 500)}`,
    `BT /F1 36 Tf ${x0 + 72} ${y0 + 72} Td (${label}) Tj ET`,
  ].join('\n')
}

const objs = [] // objs[n - 1] = body of object n
const add = (body) => objs.push(body) // returns the new object's number
const catalog = add(''), pagesNode = add(''), font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
const kids = []
for (const p of pages) {
  const c = content(p)
  const stream = add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`)
  let annots = ''
  if (p.markup) {
    const ap = '0 g 0 0 48 48 re f'
    const form = add(`<< /Type /XObject /Subtype /Form /BBox [0 0 48 48] /Length ${ap.length} >>\nstream\n${ap}\nendstream`)
    const annot = add(`<< /Type /Annot /Subtype /Square /Rect [876 876 924 924] /F 4 /C [0 0 0] /IC [0 0 0] /AP << /N ${form} 0 R >> >>`)
    annots = ` /Annots [${annot} 0 R]`
  }
  kids.push(add(`<< /Type /Page /Parent ${pagesNode} 0 R /MediaBox [${p.box.join(' ')}]${p.rotate ? ` /Rotate ${p.rotate}` : ''}` +
    ` /Contents ${stream} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>${annots} >>`))
}
const nums = pages.map((p, i) => `${i} << /P (${p.label}) >>`).join(' ')
objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesNode} 0 R /PageLabels << /Nums [${nums}] >> >>`
objs[pagesNode - 1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`

let pdf = '%PDF-1.7\n%\xE2\xE3\xCF\xD3\n'
const offsets = objs.map((body, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at })
const xref = pdf.length
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
fs.writeFileSync(path.join(dir, 'takeoff-set.pdf'), Buffer.from(pdf, 'latin1'))

// --- PNG -------------------------------------------------------------------------------------------------------------
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => {
  const len = Buffer.alloc(4), sum = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, sum])
}
const W = 64, H = 48
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2 // 8-bit RGB
const raw = Buffer.alloc(H * (1 + W * 3), 0xff); for (let y = 0; y < H; y++) raw[y * (1 + W * 3)] = 0 // filter byte per row
fs.writeFileSync(path.join(dir, 'blank.png'), Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]))
console.log('wrote', path.join(dir, 'takeoff-set.pdf'), 'and blank.png')
