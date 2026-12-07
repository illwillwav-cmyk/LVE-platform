// Office only: what the stock is worth at today's catalog cost, and the office-only lookups the Receive sheet uses.
// Never imported by the crew-safe board (components/inventory/inventory-board.tsx) or any /my or /field screen:
// lib/tech.test.ts and lib/field-wall.test.ts list this module with the money modules.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

export const itemCostsKey = ['inventory', 'item-costs'] as const
export const vendorPartsKey = ['inventory', 'vendor-parts'] as const

// Item id → catalog unit cost in cents (row-level security: the office reads every item).
export async function fetchItemCosts(db: SupabaseClient<Database>): Promise<Map<string, number>> {
  const rows = await fetchAll((from, to) => db.from('items').select('id, unit_cost_cents').order('id').range(from, to))
  return new Map(rows.map((r) => [r.id, Number(r.unit_cost_cents)]))
}

// Vendors' part numbers, so a packing slip's numbers match too (item_vendor_prices is office only).
export async function fetchVendorParts(db: SupabaseClient<Database>): Promise<{ item_id: string; vendor_part_number: string | null }[]> {
  return fetchAll((from, to) => db.from('item_vendor_prices').select('item_id, vendor_part_number')
    .not('vendor_part_number', 'is', null).order('item_id').order('supplier_id').range(from, to))
}

// Value on hand: quantity × unit cost per stock row, summed per location and in all, rounded to the cent once at the end.
// An item with no catalog cost counts as $0 and its id is listed once in noCost, so it can be fixed.
export function stockValue(
  stock: { location_id: string; item_id: string; quantity: number }[],
  costs: Map<string, number>,
  locations: { id: string; name: string }[],
): { totalCents: number; byLocation: { id: string; name: string; cents: number }[]; noCost: string[] } {
  const per = new Map<string, number>()
  const noCost = new Set<string>()
  const listed = new Set(locations.map((l) => l.id))   // stock at a closed (inactive) location is not on hand
  let total = 0
  for (const s of stock) {
    const qty = Number(s.quantity)
    if (!(qty > 0) || !listed.has(s.location_id)) continue
    const cost = costs.get(s.item_id) ?? 0
    if (!(cost > 0)) noCost.add(s.item_id)
    total += qty * cost
    per.set(s.location_id, (per.get(s.location_id) ?? 0) + qty * cost)
  }
  return {
    totalCents: Math.round(total),
    byLocation: locations.filter((l) => per.has(l.id)).map((l) => ({ id: l.id, name: l.name, cents: Math.round(per.get(l.id)!) })),
    noCost: [...noCost],
  }
}

// One stock row's value (the table's Value column), in cents.
export const rowValueCents = (quantity: number, unitCostCents: number | undefined) => Math.round(Number(quantity) * (unitCostCents ?? 0))
