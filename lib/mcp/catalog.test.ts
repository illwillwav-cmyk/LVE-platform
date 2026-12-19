/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from 'vitest'
import type { McpCtx } from './session'

vi.mock('@/lib/special-costs', async (orig) => ({
  ...(await orig<object>()),
  fetchSpecialCosts: vi.fn(async () => [{ customer_id: 'c1', item_id: 'i1', unit_cost_cents: 80, expires_on: null }]),
}))
const { catalogTool } = await import('./catalog')

const DAY = 86_400_000
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString()
const item = (o: object) => ({ id: 'i1', name: 'Dome Camera', manufacturer: 'Axis', part_number: 'P3245', unit: 'ea', measure: 'count', device_type: 'camera', labour_hours_per_unit: 1, is_active: true, supplier_id: 's1', unit_cost_cents: 100, ...o })

function fake(tables: Record<string, any>) {
  const db = {
    from: (t: string) => {
      const chain: any = new Proxy({}, { get: (_x, p: string) => p === 'then' ? (res: any) => res({ data: tables[t] ?? [], error: null }) : () => chain })
      return chain
    },
  }
  return { db } as unknown as McpCtx
}
const base = {
  items: [item({}), item({ id: 'i2', name: 'Cable', manufacturer: 'Belden', part_number: 'B1', supplier_id: null }), item({ id: 'i3', name: 'Dome Old', is_active: false })],
  suppliers: [{ id: 's1', name: 'Acme' }, { id: 's2', name: 'Bolt' }],
  item_vendor_prices: [
    { item_id: 'i1', supplier_id: 's1', unit_cost_cents: 100, vendor_part_number: 'A-1', updated_at: ago(100), price_requested_at: null },
    { item_id: 'i1', supplier_id: 's2', unit_cost_cents: 90, vendor_part_number: null, updated_at: ago(2), price_requested_at: ago(1) },
  ],
  assemblies: [{ id: 'a1', name: 'Dome Kit', is_active: true }],
  estimates: { customer_id: 'c1' },
}

describe('catalog_search', () => {
  it('is read-only', () => expect(catalogTool.annotations).toEqual({ readOnlyHint: true }))
  it('lists vendor prices cheapest first with age, the preferred vendor, and assemblies; skips inactive', async () => {
    const out: any = await catalogTool.run(fake(base), { text: 'dome' })
    expect(out.items.map((i: any) => i.id)).toEqual(['i1'])
    const i = out.items[0]
    expect(i.preferred_vendor).toEqual({ id: 's1', name: 'Acme' })
    expect(i.item_cost_cents).toBe(100)
    expect(i.vendor_prices.map((p: any) => [p.vendor, p.unit_cost_cents, p.age_days, p.requested])).toEqual([['Bolt', 90, 2, true], ['Acme', 100, 100, false]])
    expect(i).not.toHaveProperty('special_cost_cents')
    expect(out.assemblies).toEqual([{ id: 'a1', name: 'Dome Kit', kind: 'assembly' }])
  })
  it('shows the special cost only with an estimate', async () => {
    const out: any = await catalogTool.run(fake(base), { text: 'dome', estimate_id: 'e1' })
    expect(out.items[0].special_cost_cents).toBe(80)
    const none: any = await catalogTool.run(fake(base), { text: 'cable', estimate_id: 'e1' })
    expect(none.items[0].special_cost_cents).toBeNull()
  })
  it('gives an empty vendor list when RLS hides prices', async () => {
    const out: any = await catalogTool.run(fake({ ...base, item_vendor_prices: [] }), { text: 'dome' })
    expect(out.items[0].vendor_prices).toEqual([])
  })
  it('includes inactive items on request and filters by manufacturer', async () => {
    const out: any = await catalogTool.run(fake(base), { text: 'dome', include_inactive: true })
    expect(out.items.map((i: any) => i.id)).toEqual(['i1', 'i3'])
    expect(((await catalogTool.run(fake(base), { manufacturer: 'belden' })) as any).items.map((i: any) => i.id)).toEqual(['i2'])
  })
  it('filters by a vendor that has a price, not only the preferred one', async () => {
    const out: any = await catalogTool.run(fake(base), { vendor_id: 's2' })
    expect(out.items.map((i: any) => i.id)).toEqual(['i1'])
  })
})
