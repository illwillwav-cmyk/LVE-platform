// Office-only customer special costs (customer_item_costs). Never import from /my or /field (lib/tech.test.ts).
// A PO line's special cost is chosen by the database (private.po_line_default_cost); this is the estimate side.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { LineRow } from '@/lib/estimate-data'
import { fetchAll } from '@/lib/paging'

type Db = SupabaseClient<Database>
export type SpecialCostRow = Database['public']['Tables']['customer_item_costs']['Row']
export type SpecialCostSave = Pick<SpecialCostRow, 'customer_id' | 'item_id' | 'unit_cost_cents' | 'supplier_id' | 'note' | 'expires_on'>

export const specialCostsKey = ['customer-item-costs'] as const
export const customerSpecialCostsKey = (customerId: string) => [...specialCostsKey, 'customer', customerId] as const
export const itemSpecialCostsKey = (itemId: string) => [...specialCostsKey, 'item', itemId] as const

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' })
// YYYY-MM-DD in Phoenix, the day the database compares expires_on with.
export const phoenixDay = (d: Date) => dayFmt.format(d)

// An expiry is the last day it counts: "expires today" still applies today.
export const isExpired = (row: Pick<SpecialCostRow, 'expires_on'>, today: Date) =>
  row.expires_on !== null && row.expires_on < phoenixDay(today)

export function specialCostFor(customerId: string | null, itemId: string | null, rows: SpecialCostRow[], today: Date): number | null {
  if (!customerId || !itemId) return null
  const row = rows.find((r) => r.customer_id === customerId && r.item_id === itemId && !isExpired(r, today))
  return row ? Number(row.unit_cost_cents) : null
}

// Item id → special cost, for one customer's unexpired rows.
export function activeSpecialCosts(customerId: string | null, rows: SpecialCostRow[], today: Date): Map<string, number> {
  return new Map(rows.filter((r) => r.customer_id === customerId && !isExpired(r, today)).map((r) => [r.item_id, Number(r.unit_cost_cents)]))
}

// Item lines (not assemblies) whose cost should change, given item id → catalog cost (`catalog`), this customer's unexpired
// special costs (`costs`) and every customer's special costs (`anyCosts`). Lines keep their cost (a snapshot), so:
// - a line still at the catalog cost whose item has a lower special cost here: Use special cost;
// - a line at another customer's special cost (the estimate's customer changed), at neither the catalog cost nor this
//   customer's: Use special cost when this customer has one, else Use catalog cost.
// A line the estimator priced by hand is left alone. shortcut: "came from a special cost" is judged by the amount matching
// some customer's special cost for that item, so a hand price that happens to match one is flagged too; record the source
// on the line if that ever bites.
export function specialCostMisses<L extends Pick<LineRow, 'id' | 'item_id' | 'unit_cost_cents' | 'description'>>(
  lines: L[], catalog: Map<string, number>, costs: Map<string, number>,
  anyCosts: Pick<SpecialCostRow, 'item_id' | 'unit_cost_cents'>[],
): { line: L; cost: number; use: 'special' | 'catalog' }[] {
  return lines.flatMap((l) => {
    const list = l.item_id ? catalog.get(l.item_id) : undefined
    if (list === undefined) return []
    const cost = Number(l.unit_cost_cents)
    const special = costs.get(l.item_id!)
    if (cost === list) return special !== undefined && special < list ? [{ line: l, cost: special, use: 'special' as const }] : []
    if (cost === special) return []
    const fromSpecial = anyCosts.some((r) => r.item_id === l.item_id && Number(r.unit_cost_cents) === cost)
    if (!fromSpecial) return []
    return [special !== undefined ? { line: l, cost: special, use: 'special' as const } : { line: l, cost: list, use: 'catalog' as const }]
  })
}

// Every customer's when `by` is omitted (the estimate's check for a line priced for another customer).
export async function fetchSpecialCosts(db: Db, by?: { customerId: string } | { itemId: string }): Promise<SpecialCostRow[]> {
  return fetchAll((from, to) => {
    const q = db.from('customer_item_costs').select('*')
    return (!by ? q : 'customerId' in by ? q.eq('customer_id', by.customerId) : q.eq('item_id', by.itemId))
      .order('customer_id').order('item_id').range(from, to)
  })
}

export async function saveSpecialCost(db: Db, row: SpecialCostSave): Promise<void> {
  const { error } = await db.from('customer_item_costs').upsert({ ...row, note: row.note.trim() }, { onConflict: 'customer_id,item_id' })
  if (error) throw error
}

export async function deleteSpecialCost(db: Db, customerId: string, itemId: string): Promise<void> {
  const { error } = await db.from('customer_item_costs').delete().eq('customer_id', customerId).eq('item_id', itemId)
  if (error) throw error
}
