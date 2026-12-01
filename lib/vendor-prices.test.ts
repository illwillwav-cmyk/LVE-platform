import { describe, expect, it } from 'vitest'
import { preferredHint, syncVendorPrices, type VendorPriceRow } from './vendor-prices'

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

describe('syncVendorPrices', () => {
  const saved: unknown[] = []
  const db = { from: () => ({ upsert: (row: unknown) => { saved.push(row); return Promise.resolve({ error: null }) } }) } as never
  const row = { item_id: 'i1', supplier_id: 's-adi', unit_cost_cents: 100, vendor_part_number: null, updated_at: '2026-01-01T00:00:00Z', price_requested_at: '2026-11-20T00:00:00Z' } as VendorPriceRow

  it('skips an unchanged price, and saves a confirmed one with its new date and no request', async () => {
    saved.length = 0
    await syncVendorPrices(db, 'i1', [row], [{ ...row }])
    expect(saved).toEqual([])
    await syncVendorPrices(db, 'i1', [row], [{ ...row, updated_at: '2026-11-30T00:00:00Z' }])
    expect(saved).toEqual([{ item_id: 'i1', supplier_id: 's-adi', unit_cost_cents: 100, vendor_part_number: null, updated_at: '2026-11-30T00:00:00Z', price_requested_at: null }])
  })
  it('lets the database date a new cost', async () => {
    saved.length = 0
    await syncVendorPrices(db, 'i1', [row], [{ ...row, unit_cost_cents: 90 }])
    expect(saved).toEqual([{ item_id: 'i1', supplier_id: 's-adi', unit_cost_cents: 90, vendor_part_number: null }])
  })
})
