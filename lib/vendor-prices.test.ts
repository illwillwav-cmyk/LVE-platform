import { describe, expect, it } from 'vitest'
import { preferredHint } from './vendor-prices'

const suppliers = [
  { id: 's-adi', name: 'ADI' },
  { id: 's-wesco', name: 'Wesco' },
]

describe('preferredHint', () => {
  it('returns null when no preferred vendor is selected', () => {
    expect(preferredHint(null, [], suppliers)).toBeNull()
  })

  it('returns null when the preferred vendor already has a price row', () => {
    expect(preferredHint('s-adi', [{ supplier_id: 's-adi' }], suppliers)).toBeNull()
  })

  it('returns a plain-English hint when the preferred vendor has no price yet', () => {
    expect(preferredHint('s-adi', [{ supplier_id: 's-wesco' }], suppliers)).toBe('No price from ADI yet')
  })

  it('returns null when the supplier id is not in the loaded supplier list', () => {
    expect(preferredHint('s-unknown', [], suppliers)).toBeNull()
  })
})
