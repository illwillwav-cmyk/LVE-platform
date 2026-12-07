import { describe, expect, it } from 'vitest'
import { applyPreset } from '@/components/tech/problem-presets'

describe('applyPreset', () => {
  it('writes the kind into an empty note', () => expect(applyPreset('', 'no_power')).toBe('No power. '))
  it('swaps a previous kind\'s words', () => expect(applyPreset('No power. ', 'damaged')).toBe('Damaged. '))
  it('clears its own words when un-picked', () => expect(applyPreset('Damaged. ', null)).toBe(''))
  it('never overwrites typed text', () => {
    expect(applyPreset('Conduit stubbed, no circuit', 'no_power')).toBe('Conduit stubbed, no circuit')
    expect(applyPreset('No power. At PED-1', 'damaged')).toBe('No power. At PED-1')
  })
})
