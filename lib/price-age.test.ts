import { describe, expect, it } from 'vitest'
import { ageLabel, askedLabel, needsCheck, priceAge, priceAges, pricingRequestEmails, type PriceAgeVendorPrice } from '@/lib/price-age'

const today = new Date('2026-11-30T19:00:00Z')
const ago = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString()
const item = (over: Partial<{ cost_updated_at: string; price_check_days: number | null }> = {}) =>
  ({ id: 'i1', unit_cost_cents: 18950, cost_updated_at: ago(10), price_check_days: null, ...over })
const vp = (over: Partial<PriceAgeVendorPrice> = {}): PriceAgeVendorPrice =>
  ({ item_id: 'i1', supplier_id: 's1', unit_cost_cents: 18950, vendor_part_number: null, updated_at: ago(10), price_requested_at: null, ...over })

describe('priceAge', () => {
  it('uses the item cost when there are no vendor prices', () => {
    expect(priceAge(item({ cost_updated_at: ago(100) }), [], 90, today)).toEqual(
      { ageDays: 100, old: true, source: 'item', requestedAt: null, requestedRecently: false })
  })
  it('is old only after the check period', () => {
    expect(priceAge(item({ cost_updated_at: ago(90) }), [], 90, today).old).toBe(false)
    expect(priceAge(item({ cost_updated_at: ago(91) }), [], 90, today).old).toBe(true)
  })
  it('an item override beats the company setting', () => {
    expect(priceAge(item({ cost_updated_at: ago(40), price_check_days: 30 }), [], 90, today).old).toBe(true)
    expect(priceAge(item({ cost_updated_at: ago(100), price_check_days: 365 }), [], 90, today).old).toBe(false)
  })
  it('a vendor price changed today wins over a year-old item cost (Review focus 4)', () => {
    const a = priceAge(item({ cost_updated_at: ago(365) }), [vp({ updated_at: ago(0) })], 90, today)
    expect(a).toMatchObject({ ageDays: 0, old: false, source: 'vendor' })
  })
  it('the newest vendor price dates the item, and other items\' prices are ignored', () => {
    const prices = [vp({ updated_at: ago(200) }), vp({ supplier_id: 's2', updated_at: ago(20) }), vp({ item_id: 'i2', updated_at: ago(1) })]
    expect(priceAge(item(), prices, 90, today)).toMatchObject({ ageDays: 20, old: false })
    expect(priceAge(item(), [vp({ updated_at: ago(120) })], 90, today)).toMatchObject({ ageDays: 120, old: true })
  })
  it('stops nagging for 14 days after a request', () => {
    const asked = (d: number) => priceAge(item(), [vp({ updated_at: ago(120), price_requested_at: ago(d) })], 90, today)
    expect(asked(13)).toMatchObject({ old: true, requestedRecently: true })
    expect(needsCheck(asked(13))).toBe(false)
    expect(asked(14).requestedRecently).toBe(false)
    expect(needsCheck(asked(14))).toBe(true)
    expect(asked(14).requestedAt).toBe(ago(14))
  })
})

describe('priceAges', () => {
  it('dates each item by its own vendor prices', () => {
    const ages = priceAges([item({ cost_updated_at: ago(300) }), { ...item(), id: 'i2' }], [vp({ updated_at: ago(5) }), vp({ item_id: 'i2', updated_at: ago(100) })], 90, today)
    expect([ages.get('i1')?.ageDays, ages.get('i2')?.old]).toEqual([5, true])
  })
})

describe('labels', () => {
  it('reads like a person', () => {
    expect([0, 1, 12, 59, 60, 125, 729, 730, 800].map(ageLabel)).toEqual(
      ['today', '1 day old', '12 days old', '59 days old', '1 month old', '4 months old', '23 months old', '1 year old', '2 years old'])
    expect(askedLabel('2026-12-01T03:00:00Z')).toBe('Asked Nov 30')   // Arizona's day
  })
})

describe('pricingRequestEmails', () => {
  const items = [
    { id: 'i1', name: 'Dome', description: '4MP dome', manufacturer: 'Axis', part_number: 'P3265' },
    { id: 'i2', name: 'NVR', description: '', manufacturer: 'Avigilon', part_number: 'NVR5' },
  ]
  const suppliers = [{ id: 's1', name: 'ADI', email: 'orders@adi.test' }, { id: 's2', name: 'Anixter', email: null }, { id: 's3', name: 'Idle', email: 'x@y.test' }]
  const prices = [
    vp({ updated_at: '2026-07-01T18:00:00Z', vendor_part_number: 'AX-P3265' }),
    vp({ item_id: 'i2', unit_cost_cents: 120000.5, updated_at: '2026-06-01T18:00:00Z' }),
    vp({ supplier_id: 's2', unit_cost_cents: 19000, updated_at: '2026-07-02T18:00:00Z', vendor_part_number: 'P3265' }),
    vp({ item_id: 'i3', supplier_id: 's3' }),
  ]
  const out = pricingRequestEmails(items, prices, suppliers, { company_name: 'Smart Guy Solutions' })
  const decode = (m: string) => {
    const [to, q] = m.slice('mailto:'.length).split('?')
    const params = new URLSearchParams(q.replace(/\+/g, '%2B'))
    return { to: decodeURIComponent(to), subject: params.get('subject'), body: params.get('body') }
  }

  it('makes one email per vendor that holds a price for the items', () => {
    expect(out.map((e) => [e.supplierId, e.supplierName, e.itemIds])).toEqual([['s1', 'ADI', ['i2', 'i1']], ['s2', 'Anixter', ['i1']]])
  })
  it('lists manufacturer, part (vendor part), description and the price with its date', () => {
    const adi = decode(out[0].mailto)
    expect(adi.to).toBe('orders@adi.test')
    expect(adi.subject).toBe('Pricing request from Smart Guy Solutions')
    expect(adi.body).toContain('Axis · P3265 (AX-P3265) · 4MP dome · $189.50 as of 2026-07-01')
    expect(adi.body).toContain('Avigilon · NVR5 · NVR · $1,200.01 as of 2026-06-01')
    expect(adi.body?.endsWith('Smart Guy Solutions')).toBe(true)
  })
  it('a vendor part number equal to ours is not repeated; a vendor with no email gets no address', () => {
    const anixter = decode(out[1].mailto)
    expect(out[1].mailto.startsWith('mailto:?subject=')).toBe(true)
    expect(anixter.to).toBe('')
    expect(anixter.body).toContain('Axis · P3265 · 4MP dome · $190.00 as of 2026-07-02')
  })
  it('splits a long list into emails under the link limit, with CRLF breaks and one-line items (finding 5)', () => {
    const many = Array.from({ length: 60 }, (_, n) => ({
      id: `m${n}`, name: 'Cam', description: `4MP\n  dome   camera ${n}`, manufacturer: 'Axis', part_number: `P${String(n).padStart(3, '0')}` }))
    const out = pricingRequestEmails(many, many.map((i) => vp({ item_id: i.id })), suppliers.slice(0, 1), { company_name: 'SGS' })
    expect(out.length).toBeGreaterThan(1)
    for (const e of out) expect(e.mailto.length).toBeLessThanOrEqual(1800)
    expect(out.flatMap((e) => e.itemIds)).toEqual(many.map((i) => i.id))
    expect(out.map((e) => [e.part, e.parts])).toEqual(out.map((_, k) => [k + 1, out.length]))
    expect(decode(out[1].mailto).subject).toBe(`Pricing request from SGS (2 of ${out.length})`)
    expect(out[0].mailto).toContain('%0D%0A')
    expect(decode(out[0].mailto).body).toContain('Axis · P000 · 4MP dome camera 0 ·')
  })
  it('makes nothing for no items', () => {
    expect(pricingRequestEmails([], prices, suppliers, { company_name: 'X' })).toEqual([])
  })
})
