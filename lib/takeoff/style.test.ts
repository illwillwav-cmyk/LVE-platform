import { expect, it } from 'vitest'
import { nextStyle, styleOf } from './style'

it('hands out styles in order and reuses a freed one', () => { expect(nextStyle([])).toBe(0); expect(nextStyle([0, 1, 3, null])).toBe(2) })
it('wraps when all 72 are taken', () => expect(nextStyle(Array.from({ length: 72 }, (_, i) => i))).toBe(0))
it('gives 72 different colour and symbol pairs', () => expect(new Set(Array.from({ length: 72 }, (_, i) => JSON.stringify(styleOf(i)))).size).toBe(72))
