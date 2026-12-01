// node scripts/make-big-pdf.mjs <out path> [GB, default 5.2] [--broken]
// A test input for e2e/takeoff-bigfile.spec.ts that stands in for the SIZE of a real combined drawing set, not its content.
// One flat /Pages node; each page's dictionary and content written next to its 7200 x 5400 uncompressed grey image (every
// sample 0x80), so page dictionaries are spread through the whole file; a classic xref table at the end. Labels S-001...
// --broken points startxref into the first page's image data, so PDF.js has to fall back to reading the whole file.
// Written with fs.writeSync in a loop; the file is never held in memory. Never commit the output.
import fs from 'node:fs'

const args = process.argv.slice(2)
const broken = args.includes('--broken')
const [out, gb = '5.2'] = args.filter((a) => a !== '--broken')
if (!out) { console.error('usage: node scripts/make-big-pdf.mjs <out path> [GB] [--broken]'); process.exit(1) }

const W = 7200, H = 5400, IMG = W * H
const n = Math.ceil(Number(gb) * 1e9 / IMG)
const fd = fs.openSync(out, 'w')
let pos = 0
const off = []
const w = (b) => { if (typeof b === 'string') b = Buffer.from(b, 'latin1'); let o = 0; while (o < b.length) o += fs.writeSync(fd, b, o, b.length - o); pos += b.length }
const obj = (num, body) => { off[num] = pos; w(`${num} 0 obj\n${body}\nendobj\n`) }
const label = (i) => `S-${String(i).padStart(3, '0')}`

w('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')
const kids = Array.from({ length: n }, (_, i) => `${3 + 3 * i} 0 R`).join(' ')
const nums = Array.from({ length: n }, (_, i) => `${i} << /P (${label(i + 1)}) >>`).join(' ')
obj(1, `<< /Type /Catalog /Pages 2 0 R /PageLabels << /Nums [ ${nums} ] >> >>`)
obj(2, `<< /Type /Pages /Count ${n} /Kids [ ${kids} ] >>`)
const img = Buffer.alloc(IMG, 0x80)
const c = 'q 3456 0 0 2592 0 0 cm /Im Do Q'
let firstImage = 0
for (let i = 0; i < n; i++) {
  const p = 3 + 3 * i
  obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 3456 2592] /Contents ${p + 1} 0 R /Resources << /XObject << /Im ${p + 2} 0 R >> >> >>`)
  obj(p + 1, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`)
  off[p + 2] = pos
  w(`${p + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${IMG} >>\nstream\n`)
  if (i === 0) firstImage = pos
  w(img)
  w('\nendstream\nendobj\n')
}
const xref = pos, size = 3 + 3 * n
w(`xref\n0 ${size}\n0000000000 65535 f \n` + off.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join(''))
w(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${broken ? firstImage + 1000 : xref}\n%%EOF\n`)
fs.closeSync(fd)
console.log(JSON.stringify({ out, bytes: pos, pages: n, lastPageAt: off[3 + 3 * (n - 1)], broken }))
