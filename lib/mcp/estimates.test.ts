/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { example } from '@/lib/estimate-fixture'
import { toPricingInput, type EstimateData } from '@/lib/estimate-data'
import { priceEstimate } from '@/lib/pricing'
import type { McpCtx } from './session'

const m = vi.hoisted(() => ({ data: null as any, saveEdit: null as any }))
vi.mock('@/lib/estimate-data', async (orig) => ({
  ...(await orig<object>()),
  fetchEstimateData: vi.fn(async () => m.data),
  saveEdit: vi.fn((...a: unknown[]) => m.saveEdit(...a)),
}))
const sc = vi.hoisted(() => ({ rows: [] as any[] }))
vi.mock('@/lib/special-costs', async (orig) => ({ ...(await orig<object>()), fetchSpecialCosts: vi.fn(async () => sc.rows) }))

const { estimateTools, refreshEstimateValue } = await import('./estimates')
const { generalTools } = await import('./general')
const { saveEdit, VersionLockedError } = await import('@/lib/estimate-data')

type Call = [string, ...unknown[]]
/** Recording fake: awaiting any chain yields `result(table)`. */
function fake(result: (table: string) => any = () => ({ data: [], error: null })) {
  const calls: Call[] = []
  const db = {
    from: vi.fn((t: string) => {
      calls.push(['from', t])
      const chain: any = new Proxy({}, {
        get: (_x, p: string) => p === 'then'
          ? (res: any) => res(result(t))
          : (...a: unknown[]) => { calls.push([p, ...a]); return chain },
      })
      return chain
    }),
  }
  return { ctx: { db } as unknown as McpCtx, calls }
}
const priced = (d: EstimateData) => { const p = toPricingInput(d); return priceEstimate(p.sections, p.settings) }

beforeEach(() => {
  m.data = example
  m.saveEdit = async () => {}
  sc.rows = []
})

describe('estimate_get', () => {
  it('prices the estimate with the app pricing', async () => {
    const out: any = await estimateTools.estimate_get.run(fake().ctx, { estimate_id: 'e1' })
    const p = priced(example)
    expect(out.totals).toEqual({ base: p.base, selected: p.selected, taxCents: p.taxCents, totalCents: p.totalCents })
    expect(out.warnings).toEqual(p.warnings)
    expect(out.sections.map((s: any) => s.id)).toEqual(['s1', 's2'])
    expect(out.sections[0].totals).toEqual(p.sections.find((s) => s.id === 's1'))
    expect(out.sections[0].lines.map((l: any) => [l.id, l.totals.sellCents]))
      .toEqual(p.sections.find((s) => s.id === 's1')!.lines.map((l) => [l.id, l.sellCents]))
    expect(out.sections[1].lines[0].components.map((c: any) => c.id)).toEqual(['k1', 'k2', 'k3'])
    expect(out).not.toHaveProperty('marks')
    expect(estimateTools.estimate_get.annotations).toEqual({ readOnlyHint: true })
  })
})

describe('estimate_add_item', () => {
  const item = { id: 'i9', name: 'Cam', unit: 'ea', measure: 'count', unit_cost_cents: 100, labour_hours_per_unit: 1, labour_class_id: null, device_type: 'camera', cable_kind: null, is_active: true }
  it('refuses a locked version', async () => {
    m.data = { ...example, version: { ...example.version, locked_at: '2026-12-01' } }
    await expect(estimateTools.estimate_add_item.run(fake((t) => ({ data: t === 'items' ? item : [], error: null })).ctx,
      { estimate_id: 'e1', section_id: 's1', item_id: 'i9', quantity: 2 }))
      .rejects.toThrow('This version is locked. Use lve_call revise_estimate first.')
  })
  it('turns a lock found while saving into the same message', async () => {
    m.saveEdit = async () => { throw new VersionLockedError() }
    await expect(estimateTools.estimate_add_item.run(fake((t) => ({ data: t === 'items' ? item : [], error: null })).ctx,
      { estimate_id: 'e1', section_id: 's1', item_id: 'i9', quantity: 2 }))
      .rejects.toThrow('This version is locked. Use lve_call revise_estimate first.')
  })
  it('saves a line.add after the last line of the section and returns the new total', async () => {
    vi.mocked(saveEdit).mockClear()
    const f = fake((t) => ({ data: t === 'items' ? item : [], error: null }))
    const out: any = await estimateTools.estimate_add_item.run(f.ctx, { estimate_id: 'e1', section_id: 's1', item_id: 'i9', quantity: 2 })
    const edit = vi.mocked(saveEdit).mock.calls[0][2] as any
    expect(edit).toMatchObject({ type: 'line.add', components: [], line: { item_id: 'i9', section_id: 's1', sort_order: 3, quantity: 2, version_id: 'v1' } })
    expect(out.estimate_total).toEqual({ sellCents: priced(example).selected.sellCents, totalCents: priced(example).totalCents })
  })
})

describe('estimate_add_item pricing choice', () => {
  const item = { id: 'i9', name: 'Cam', unit: 'ea', measure: 'count', unit_cost_cents: 100, supplier_id: 's1', labour_hours_per_unit: 1, labour_class_id: null, device_type: 'camera', cable_kind: null, is_active: true }
  const tables = (t: string) => ({
    data: t === 'items' ? item : t === 'suppliers' ? [{ id: 's1', name: 'Acme' }, { id: 's2', name: 'Bolt' }]
      : t === 'item_vendor_prices' ? [{ item_id: 'i9', supplier_id: 's2', unit_cost_cents: 70, vendor_part_number: 'B-9' }] : [],
    error: null,
  })
  const add = async (extra: object) => {
    vi.mocked(saveEdit).mockClear()
    const out: any = await estimateTools.estimate_add_item.run(fake(tables).ctx, { estimate_id: 'e1', section_id: 's1', item_id: 'i9', quantity: 1, ...extra })
    return { out, cost: (vi.mocked(saveEdit).mock.calls[0]?.[2] as any)?.line.unit_cost_cents }
  }
  it('defaults to the item cost from the preferred vendor', async () => {
    const { out, cost } = await add({})
    expect(cost).toBe(100)
    expect(out.price_source).toBe('preferred vendor Acme')
  })
  it('defaults to an active special cost', async () => {
    sc.rows = [{ customer_id: example.estimate.customer_id, item_id: 'i9', unit_cost_cents: 60, expires_on: null }]
    const { out, cost } = await add({})
    expect(cost).toBe(60)
    expect(out.price_source).toBe('customer special cost')
  })
  it("price_from 'vendor' uses that vendor's price and part number", async () => {
    sc.rows = [{ customer_id: example.estimate.customer_id, item_id: 'i9', unit_cost_cents: 60, expires_on: null }]
    const { out, cost } = await add({ price_from: 'vendor', vendor_id: 's2' })
    expect(cost).toBe(70)
    expect(out.price_source).toBe('vendor Bolt')
    expect(out.vendor_part_number).toBe('B-9')
  })
  it("price_from 'preferred' ignores the special cost", async () => {
    sc.rows = [{ customer_id: example.estimate.customer_id, item_id: 'i9', unit_cost_cents: 60, expires_on: null }]
    expect((await add({ price_from: 'preferred' })).cost).toBe(100)
  })
  it('refuses a vendor with no price, a missing vendor_id and an absent special cost', async () => {
    await expect(add({ price_from: 'vendor', vendor_id: 's1' })).rejects.toThrow('Acme has no price for this item.')
    await expect(add({ price_from: 'vendor' })).rejects.toThrow('Give vendor_id when price_from is vendor.')
    await expect(add({ price_from: 'special' })).rejects.toThrow('This customer has no active special cost for this item.')
    await expect(add({ price_from: 'cheap' })).rejects.toThrow('price_from must be preferred, special or vendor.')
  })
})

describe('estimate_add_item after a successful save', () => {
  it('returns the line and a note when the value cache fails, without throwing', async () => {
    const item = { id: 'i9', name: 'Cam', unit: 'ea', measure: 'count', unit_cost_cents: 100, labour_hours_per_unit: 1, labour_class_id: null, device_type: 'camera', cable_kind: null, is_active: true }
    const f = fake((t) => t === 'items' ? { data: item, error: null } : t === 'estimates' ? { data: null, error: { message: 'boom' } } : { data: [], error: null })
    const out: any = await estimateTools.estimate_add_item.run(f.ctx, { estimate_id: 'e1', section_id: 's1', item_id: 'i9', quantity: 2 })
    expect(out.line).toMatchObject({ item_id: 'i9', section_id: 's1' })
    expect(out.components).toEqual([])
    expect(out.note).toBe('The line was saved, but the estimate total could not be refreshed; it updates when the estimate is opened.')
  })
})

describe('estimate_add_assembly', () => {
  it('saves the assembly as one line.add with its components', async () => {
    vi.mocked(saveEdit).mockClear()
    const asm = { id: 'a1', name: 'Door', device_type: 'access_control', is_active: true,
      assembly_items: [{ item_id: 'i9', quantity: 2, sort_order: 1, items: { id: 'i9', name: 'Reader', unit: 'ea', unit_cost_cents: 100, labour_hours_per_unit: 1, labour_class_id: null, device_type: null, cable_kind: null } }] }
    const f = fake((t) => ({ data: t === 'assemblies' ? asm : [], error: null }))
    await estimateTools.estimate_add_assembly.run(f.ctx, { estimate_id: 'e1', section_id: 's2', assembly_id: 'a1', quantity: 1 })
    const edit = vi.mocked(saveEdit).mock.calls[0][2] as any
    expect(edit.type).toBe('line.add')
    expect(edit.line).toMatchObject({ assembly_id: 'a1', section_id: 's2', sort_order: 2 })
    expect(edit.components).toHaveLength(1)
  })
})

describe('refreshEstimateValue', () => {
  it('writes the selected sell to value_cents', async () => {
    const f = fake()
    const sell = await refreshEstimateValue(f.ctx.db, 'e1')
    expect(sell).toBe(priced(example).selected.sellCents)
    expect(f.calls).toContainEqual(['update', { value_cents: sell }])
  })
  it('leaves a locked version alone', async () => {
    m.data = { ...example, version: { ...example.version, locked_at: '2026-12-01' } }
    const f = fake()
    expect(await refreshEstimateValue(f.ctx.db, 'e1')).toBeNull()
    expect(f.calls.some((c) => c[0] === 'update')).toBe(false)
  })
  it('runs after lve_insert into estimate_lines', async () => {
    const f = fake((t) => ({ data: t === 'estimate_lines' ? [{ id: 'l9', version_id: 'v1' }] : [{ id: 'v1', estimate_id: 'e1' }], error: null }))
    await generalTools.lve_insert.run(f.ctx, { table: 'estimate_lines', rows: [{ version_id: 'v1' }] })
    expect(f.calls).toContainEqual(['from', 'estimates'])
    expect(f.calls).toContainEqual(['update', { value_cents: priced(example).selected.sellCents }])
  })
})
