import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { approveChangeOrder, baselineByChangeOrder, coLabel, contractTotals } from './change-orders'

describe('contractTotals', () => {
  it('counts only approved COs; open ones are pending', () =>
    expect(contractTotals(4_820_000, [
      { status: 'accepted', value_cents: 615_000 },
      { status: 'draft', value_cents: 100 },
      { status: 'sent', value_cents: 200 },
      { status: 'viewed', value_cents: 300 },
      { status: 'declined', value_cents: 400 },
      { status: 'expired', value_cents: 500 },
    ])).toEqual({ originalCents: 4_820_000, changeOrdersCents: 615_000, contractCents: 5_435_000, pending: 3 }))
  it('a deduct CO lowers the contract', () =>
    expect(contractTotals(1000, [{ status: 'accepted', value_cents: -300 }])).toEqual(
      { originalCents: 1000, changeOrdersCents: -300, contractCents: 700, pending: 0 }))
  it('a job with no estimate starts from 0', () =>
    expect(contractTotals(0, [{ status: 'accepted', value_cents: 500 }]).contractCents).toBe(500))
})

describe('baselineByChangeOrder', () => {
  it('puts the original bid first, then each CO in order of first appearance', () => {
    const rows = [
      { id: 'a', change_order_id: 'co2' }, { id: 'b', change_order_id: null }, { id: 'c', change_order_id: 'co1' },
      { id: 'd', change_order_id: 'co2' }, { id: 'e', change_order_id: null },
    ]
    expect(baselineByChangeOrder(rows)).toEqual([
      { changeOrderId: null, rows: [rows[1], rows[4]] },
      { changeOrderId: 'co2', rows: [rows[0], rows[3]] },
      { changeOrderId: 'co1', rows: [rows[2]] },
    ])
  })
  it('has no original group when there are no original rows', () =>
    expect(baselineByChangeOrder([{ change_order_id: 'co1' }])).toEqual([{ changeOrderId: 'co1', rows: [{ change_order_id: 'co1' }] }]))
})

describe('approveChangeOrder', () => {
  // A hand-rolled fake: records the one call and answers with `result`.
  function fake(result: { data: string | null; error: { code: string; message: string } | null }) {
    const calls: unknown[] = []
    const db = { rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return result } } as unknown as SupabaseClient<Database>
    return { db, calls }
  }
  const payload = {
    valueCents: 500,
    baseline: [{ section_id: 's1', material_cost_cents: 1, labour_cost_cents: 2, labour_hours: 3, overhead_cents: 4,
      material_sell_cents: 5, labour_sell_cents: 6, sell_cents: 500, labour_material_cost_cents: 0, labour_material_sell_cents: 0 }],
    materials: [{ section_id: 's1', item_id: 'i1', description: 'Dome', unit: 'ea', quantity: 2, sort_order: 1, device_type: null, cable_kind: null }],
  }

  it('sends the payload unchanged and returns the job', async () => {
    const { db, calls } = fake({ data: 'j1', error: null })
    await expect(approveChangeOrder(db, { estimateId: 'e1', alternateIds: ['alt'], payload, approvedBy: 'Pat Lee', method: 'email', note: 'n' }))
      .resolves.toBe('j1')
    expect(calls).toEqual([{ fn: 'approve_change_order', args: {
      p_estimate_id: 'e1', p_alternate_ids: ['alt'], p_value_cents: 500, p_baseline: payload.baseline, p_materials: payload.materials,
      p_approved_by: 'Pat Lee', p_method: 'email', p_note: 'n' } }])
  })
  it('throws the database message with its cause', async () => {
    const error = { code: 'P0001', message: 'job is not active' }
    const p = approveChangeOrder(fake({ data: null, error }).db,
      { estimateId: 'e1', alternateIds: [], payload, approvedBy: 'Pat', method: 'verbal', note: '' })
    await expect(p).rejects.toThrow('job is not active')
    await expect(p).rejects.toHaveProperty('cause', error)
  })
})

it('labels a CO by its number', () => expect(coLabel(2)).toBe('CO-2'))
