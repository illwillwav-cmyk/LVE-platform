import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from 'barcode-detector/ponyfill'
import { describe, expect, it } from 'vitest'
import { normalizeMac, parseScan } from './scan'

describe('normalizeMac', () => {
  it.each([
    ['00408c123456', '00:40:8C:12:34:56'],
    ['00-40-8C-12-34-56', '00:40:8C:12:34:56'],
    ['0040.8c12.3456', '00:40:8C:12:34:56'],
    ['00:40:8c:12:34', null],
    ['zz:zz', null],
  ])('%s -> %s', (raw, want) => expect(normalizeMac(raw)).toBe(want))
})

describe('parseScan', () => {
  it('reads a labelled serial', () => expect(parseScan('S/N: ACCC8E12345')).toEqual({ serial: 'ACCC8E12345', mac: null }))
  it('reads a serial and a MAC from one code', () =>
    expect(parseScan('SN=Q1234 MAC=00408C123456')).toEqual({ serial: 'Q1234', mac: '00:40:8C:12:34:56' }))
  it('reads both from a URL code', () =>
    expect(parseScan('https://x.test/d?sn=AB12&mac=00408c123456')).toEqual({ serial: 'AB12', mac: '00:40:8C:12:34:56' }))
  it('gives nulls for a URL without them', () => expect(parseScan('https://x.test/d?id=1')).toEqual({ serial: null, mac: null }))
  it('reads a bare 12-hex code as both a serial and a MAC', () => expect(parseScan('00408C123456')).toEqual({ serial: '00408C123456', mac: '00:40:8C:12:34:56' }))
  it('reads a separated MAC as a MAC, not a serial', () => expect(parseScan('00:40:8C:12:34:56')).toEqual({ serial: null, mac: '00:40:8C:12:34:56' }))
  it('takes a bare code as the serial', () => expect(parseScan(' ACCC8E0001 ')).toEqual({ serial: 'ACCC8E0001', mac: null }))
  it('a labelled MAC alone is not a serial', () => expect(parseScan('MAC: 00408C123456')).toEqual({ serial: null, mac: '00:40:8C:12:34:56' }))
  it('gives nothing for words', () => expect(parseScan('hello world')).toEqual({ serial: null, mac: null }))
  it('gives nothing for a code too short', () => expect(parseScan('AB1')).toEqual({ serial: null, mac: null }))
})

// Scan loads ZXing's .wasm from our own origin: the copy in public/ must be the installed package's file, byte for byte.
// After a barcode-detector or zxing-wasm bump: cp node_modules/zxing-wasm/dist/reader/zxing_reader.wasm public/zxing_reader-<version>.wasm
it('serves the installed zxing-wasm reader from public/', () => {
  const copy = readFileSync(`public/zxing_reader-${ZXING_WASM_VERSION}.wasm`)
  expect(createHash('sha256').update(copy).digest('hex')).toBe(ZXING_WASM_SHA256)
  expect(copy.equals(readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'))).toBe(true)
})
