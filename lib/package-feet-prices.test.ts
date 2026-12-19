import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from './database.types'
import { pricesToPerFoot } from './package-feet'

// Item i1 is a 1000 ft box, now with vendor A preferred (its price already moved with the item's cost).
const rows: Record<string, unknown[]> = {
  items: [{ supplier_id: 'A' }],
  item_vendor_prices: [{ supplier_id: 'A', unit_cost_cents: 25 }, { supplier_id: 'B', unit_cost_cents: 24000 }],
  customer_item_costs: [{ customer_id: 'c1', unit_cost_cents: 23000 }],
}
function fakeDb(writes: unknown[], blocked: string[] = []) {   // blocked: tables whose updates RLS filters to 0 rows
  return { from: (table: string) => {
    let update: unknown = null
    const where: Record<string, unknown> = {}
    const chain = {
      select: () => chain,
      update: (row: unknown) => { update = row; return chain },
      eq: (col: string, v: unknown) => { where[col] = v; return chain },
      single: async () => ({ data: rows[table][0], error: null }),
      then: (resolve: (v: unknown) => unknown) => {
        if (update) writes.push({ table, update, where })
        return Promise.resolve({ data: update ? (blocked.includes(table) ? [] : [{}]) : rows[table], error: null }).then(resolve)
      },
    }
    return chain
  } } as unknown as SupabaseClient<Database>
}

describe('pricesToPerFoot', () => {
  it('converts every other vendor price and each customer special cost; leaves the preferred vendor, already moved', async () => {
    const writes: unknown[] = []
    await pricesToPerFoot(fakeDb(writes), 'i1', 1000)
    expect(writes).toEqual([
      { table: 'item_vendor_prices', update: { unit_cost_cents: 24 }, where: { item_id: 'i1', supplier_id: 'B' } },
      { table: 'customer_item_costs', update: { unit_cost_cents: 23 }, where: { item_id: 'i1', customer_id: 'c1' } },
    ])
  })

  it.each(['item_vendor_prices', 'customer_item_costs'])('fails when RLS lets an update on %s match no rows', async (table) => {
    await expect(pricesToPerFoot(fakeDb([], [table]), 'i1', 1000)).rejects.toThrow(/not allowed/i)
  })
})
