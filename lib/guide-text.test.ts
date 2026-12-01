import { expect, it } from 'vitest'
import { hasPrice, lines, parseGuideText } from './guide-text'

const links = (text: string) => parseGuideText(text).flatMap((b) => (b.type === 'p' ? [b.parts] : b.items))
  .flat().flatMap((p) => (p.href ? [p.href] : []))

it('markup becomes elements, never HTML', () => expect(parseGuideText('<script>alert(1)</script>')).toEqual([{ type: 'p', parts: [{ text: '<script>alert(1)</script>' }] }]))

it('bold, bullets and numbered lines', () => expect(parseGuideText('Use **two** ties\n- one\n- two\n1. first\n2. **second**')).toEqual([
  { type: 'p', parts: [{ text: 'Use ' }, { text: 'two', bold: true }, { text: ' ties' }] },
  { type: 'ul', items: [[{ text: 'one' }], [{ text: 'two' }]] },
  { type: 'ol', items: [[{ text: 'first' }], [{ text: 'second', bold: true }]] },
]))

it('an unclosed ** is plain text', () => expect(parseGuideText('a **b')).toEqual([{ type: 'p', parts: [{ text: 'a **b' }] }]))

it('blank lines make paragraphs', () => expect(parseGuideText('a\nb\n\n  \nc')).toEqual([
  { type: 'p', parts: [{ text: 'a\nb' }] }, { type: 'p', parts: [{ text: 'c' }] },
]))

it('only http and https links', () => {
  expect(links('see https://x.test/a.pdf.')).toEqual(['https://x.test/a.pdf'])
  expect(links('(http://x.test/a), then **https://y.test**')).toEqual(['http://x.test/a', 'https://y.test'])
  expect(links('javascript:alert(1)')).toEqual([]); expect(links('ftp://x')).toEqual([])
  expect(parseGuideText('see https://x.test.')).toEqual([{ type: 'p', parts: [{ text: 'see ' }, { text: 'https://x.test', href: 'https://x.test' }, { text: '.' }] }])
})

it('finds a dollar figure the way the database does', () => {
  expect(hasPrice('$40')).toBe(true); expect(hasPrice('$ 5')).toBe(true)
  expect(hasPrice('US$')).toBe(false); expect(hasPrice('40 dollars')).toBe(false)
})

it('reads one thing per line', () => expect(lines(' crimper \n\n tester')).toEqual(['crimper', 'tester']))
