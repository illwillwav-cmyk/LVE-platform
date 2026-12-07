import { describe, expect, it } from 'vitest'
import { landingFor } from '@/lib/auth'
import { fieldScope, readMode } from '@/lib/mode'

const jar = (v?: string) => ({ get: (n: string) => (n === 'lve_mode' && v ? { value: v } : undefined) })

describe('landingFor', () => {
  it.each([
    ['office', 'field', '/field'],
    ['office', 'office', '/'],
    ['supervisor', 'office', '/field'],
    ['supervisor', 'field', '/field'],
    ['tech', 'field', '/my'],
    ['tech', 'office', '/my'],
    [null, 'field', '/no-access'],
  ] as const)('%s in %s mode -> %s', (role, mode, to) => expect(landingFor(role, mode)).toBe(to))
})

describe('readMode', () => {
  it('reads field and office, and treats anything else as office', () => {
    expect(readMode(jar('field'))).toBe('field')
    expect(readMode(jar('office'))).toBe('office')
    expect(readMode(jar('junk'))).toBe('office')
    expect(readMode(jar())).toBe('office')
  })
})

describe('fieldScope', () => {
  it('is all for office with no viewAs, mine otherwise', () => {
    expect(fieldScope('office', null)).toBe('all')
    expect(fieldScope('office', 'u1')).toBe('mine')
    expect(fieldScope('supervisor', null)).toBe('mine')
    expect(fieldScope('tech', null)).toBe('mine')
  })
})
