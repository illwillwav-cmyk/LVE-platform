import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extractText, MAX_TEXT, textKind } from './file-text.mjs'

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../e2e/fixtures/${name}`, import.meta.url)))

describe('extractText', () => {
  it('reads the words in a PDF', async () => {
    expect(await extractText(fixture('site-search.pdf'), 'Rack.PDF', null)).toContain('zebracorn lockbox')
  })
  it('reads a .docx, paragraph by paragraph, with entities decoded', async () => {
    expect(await extractText(fixture('site-search.docx'), 'panel.docx', null)).toBe('Panel schedule for the quokkatron closet & roof\nSecond line')
  })
  it('reads text files and caps the length', async () => {
    expect(await extractText(new TextEncoder().encode('gate  code\n\n 1234'), 'notes.txt', null)).toBe('gate code\n1234')
    expect((await extractText(new TextEncoder().encode('a'.repeat(MAX_TEXT + 10)), 'big.csv', 'text/csv')).length).toBe(MAX_TEXT)
  })
  it('has nothing to say about a photo or a broken zip', async () => {
    expect(textKind('IMG_1.jpg', 'image/jpeg')).toBeNull()
    expect(await extractText(new Uint8Array([1, 2, 3]), 'IMG_1.jpg', 'image/jpeg')).toBe('')
    expect(await extractText(new Uint8Array([1, 2, 3]), 'x.docx', null)).toBe('')
  })
})
