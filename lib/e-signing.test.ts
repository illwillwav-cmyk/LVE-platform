import { describe, expect, it } from 'vitest'
import { crc32, deflateSync } from 'node:zlib'
import { pngProblem } from '@/lib/e-signing-server'
import { clientIp, isPng, readSignFields, signatureRecordRows, signFieldsProblem, totalWithAlternates, type SignatureRow, type SignFields } from '@/lib/e-signing'
import type { ProposalSnapshot } from '@/lib/proposal'

const ok: SignFields = { name: 'Jane Doe', title: '', company: 'Acme', alternateIds: [], typed: false, agreed: true }
const altId = '11111111-1111-4111-8111-111111111111'

describe('signFieldsProblem', () => {
  it('passes a complete form', () => expect(signFieldsProblem(ok)).toBeNull())
  it('needs a name, at most 200 characters', () => {
    expect(signFieldsProblem({ ...ok, name: '   ' })).toBe('Enter your full name.')
    expect(signFieldsProblem({ ...ok, name: 'x'.repeat(201) })).toMatch(/at most 200/)
    expect(signFieldsProblem({ ...ok, name: 'x'.repeat(200) })).toBeNull()
  })
  it('caps title and company', () => {
    expect(signFieldsProblem({ ...ok, title: 'x'.repeat(201) })).toMatch(/title/)
    expect(signFieldsProblem({ ...ok, company: 'x'.repeat(201) })).toMatch(/company/)
  })
  it('refuses an option id that is not a uuid', () => expect(signFieldsProblem({ ...ok, alternateIds: ['x'] })).toMatch(/options/))
  it('needs the agreement ticked', () => expect(signFieldsProblem({ ...ok, agreed: false })).toMatch(/agree/))
})

it('reads the form fields', () => {
  const f = new FormData()
  f.set('name', 'Jane'); f.append('alternate', altId); f.set('typed', 'yes'); f.set('agree', 'yes')
  expect(readSignFields(f)).toEqual({ name: 'Jane', title: '', company: '', alternateIds: [altId], typed: true, agreed: true })
})

it('knows a PNG by its first bytes, not its name', () => {
  expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true)
  expect(isPng(new TextEncoder().encode('<svg>not a png</svg>'))).toBe(false)
  expect(isPng(new Uint8Array([0x89, 0x50]))).toBe(false)
})

it('takes the IP from the host, Netlify first, then the first forwarded hop', () => {
  expect(clientIp(new Headers({ 'x-nf-client-connection-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' }))).toBe('203.0.113.9')
  expect(clientIp(new Headers({ 'x-forwarded-for': '198.51.100.7, 10.0.0.1' }))).toBe('198.51.100.7')
  expect(clientIp(new Headers())).toBe('')
})

const snap = {
  number: 'E-1001 v1', totalCents: 100000,
  alternates: [{ id: altId, name: 'Option A', priceCents: 25000, lines: [] }, { id: 'b', name: 'Option B', priceCents: null, lines: [] }],
} as unknown as ProposalSnapshot

it('adds the ticked priced alternates to the total', () => {
  expect(totalWithAlternates(snap, [])).toBe(100000)
  expect(totalWithAlternates(snap, [altId, 'b'])).toBe(125000)
})

it('writes the signature record page', () => {
  const sig = {
    signer_name: 'Jane Doe', signer_title: 'PM', signer_company: 'Acme', typed: false, accepted_alternate_ids: [altId],
    signed_at: '2026-12-01T19:30:00Z', ip: '203.0.113.9', user_agent: 'TestBrowser/1', proposal_number: 'E-1001 v1', snapshot_sha256: 'a'.repeat(64),
  } as SignatureRow
  expect(Object.fromEntries(signatureRecordRows(sig, snap))).toEqual({
    Signer: 'Jane Doe', Title: 'PM', Company: 'Acme', Signature: 'Drawn', 'Alternates chosen': 'Option A',
    Signed: 'Dec 1, 2026, 12:30 PM Arizona time', 'IP address': '203.0.113.9', Device: 'TestBrowser/1',
    Proposal: 'E-1001 v1 (number and version)', 'SHA-256 of the proposal as sent': 'a'.repeat(64),
  })
  expect(Object.fromEntries(signatureRecordRows({ ...sig, typed: true, ip: '', accepted_alternate_ids: [], signer_title: '' }, snap)))
    .toMatchObject({ Signature: 'Typed name', 'IP address': 'Not recorded', 'Alternates chosen': 'None', Title: '—' })
})

// A PNG put together chunk by chunk: an IHDR (8-bit RGBA unless said otherwise) and one IDAT of `pixels` deflated.
function png(w: number, h: number, pixels: Buffer, colorType = 6) {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])))
    return Buffer.concat([len, Buffer.from(type), data, crc])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = colorType
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]))
}

describe('pngProblem', () => {
  it('passes a whole signature-sized PNG', () => {
    expect(pngProblem(png(1, 1, Buffer.from([0, 1, 2, 3, 255])))).toBeNull()
    expect(pngProblem(png(2700, 540, Buffer.alloc(540 * (1 + 2700 * 4))))).toBeNull()
    expect(pngProblem(png(2, 1, Buffer.from([0, 1, 2, 3, 4, 5, 6]), 2))).toBeNull()   // 8-bit RGB
  })
  it('refuses a small file that claims a huge image', () =>
    expect(pngProblem(png(20000, 20000, Buffer.from([0, 1, 2, 3, 255])))).toMatch(/too large/))
  it('refuses pixel data that inflates past its size (a decompression bomb)', () =>
    expect(pngProblem(png(10, 10, Buffer.alloc(50_000_000)))).toMatch(/PNG/))
  it('refuses pixel data that is short or not deflate', () => {
    expect(pngProblem(png(10, 10, Buffer.from([0, 1])))).toMatch(/PNG/)
    const bad = png(1, 1, Buffer.from([0, 1, 2, 3, 255])); bad[41] ^= 0xff   // inside the IDAT data
    expect(pngProblem(bad)).toMatch(/PNG/)
  })
  it('refuses what is not a PNG or is cut short', () => {
    expect(pngProblem(new TextEncoder().encode('<svg>not a png</svg>'))).toMatch(/PNG/)
    expect(pngProblem(png(1, 1, Buffer.from([0, 1, 2, 3, 255])).subarray(0, 40))).toMatch(/PNG/)
  })
})
