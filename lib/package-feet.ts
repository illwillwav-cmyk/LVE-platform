// Cable sold by the box or reel. Crew-safe: the job material list imports it, so it has no runtime imports and never a
// money module (the per-foot sums are plain arithmetic on the item's own numbers).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { ItemRow } from '@/lib/library'

const FEET_PER_METRE = 3.28084
// A number ("1000", "1,000", "2.5") not glued to a digit, letter or decimal before it, then its unit.
const NUMBER = String.raw`(?<![\w.,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`
const PATTERN = new RegExp(`${NUMBER}\\s*(?:(ft|feet|foot)\\b|(')|(M)\\b|(m)\\b)`, 'gi')

// The footage in a name or description: 1000ft, 1000 ft, 1,000', 500' reel, 1M BOX (a thousand feet), 305m (metres, to the
// nearest foot). Null when there is none, or two different ones. An upper-case M under 10 is thousands of feet ("1M"),
// any other m is metres ("305m", "305M").
export function parsePackageFeet(text: string): number | null {
  const found = new Set<number>()
  for (const m of text.matchAll(PATTERN)) {
    const n = Number(m[1].replace(/,/g, ''))
    const thousands = m[4] !== undefined && m[4] === 'M' && n < 10
    const feet = m[2] || m[3] ? n : thousands ? n * 1000 : Math.round(n * FEET_PER_METRE)
    if (feet > 0) found.add(feet)
  }
  return found.size === 1 ? [...found][0] : null
}

// Unit cost per foot in cents, kept to 4 decimals (the column's scale): $97.49 a 1000 ft box → 9.749.
export const perFootFromPackage = (packageCostCents: number, packageFeet: number) =>
  Math.round((packageCostCents / packageFeet) * 1e4) / 1e4

// Whole boxes or reels to order; toFixed drops float noise so 2000 / 1000 is 2, not 3.
export const packagesToOrder = (feet: number, packageFeet: number | null) =>
  packageFeet === null ? null : Math.ceil(Number((feet / packageFeet).toFixed(6)))

// The job material list's and BOM's "To order": "3 boxes (3,000 ft)". Blank when the item is not sold by the box.
export function toOrderText(feet: number, packageFeet: number | null | undefined): string {
  const n = packagesToOrder(feet, packageFeet ?? null)
  if (n === null || n <= 0) return ''
  return `${n} ${n === 1 ? 'box' : 'boxes'} (${(n * packageFeet!).toLocaleString('en-US')} ft)`
}

// Switch to per foot: a Count item priced by the box becomes a Length item priced by the foot. Hours are rounded to the
// column's 4 decimals, so the screen shows what is saved.
export const toPerFoot = (item: ItemRow, feet: number): Partial<ItemRow> => ({
  measure: 'length', unit: 'ft', package_feet: feet, unit_cost_cents: perFootFromPackage(item.unit_cost_cents, feet),
  labour_hours_per_unit: Math.round((item.labour_hours_per_unit / feet) * 1e4) / 1e4,
})

// After an item is switched to per foot (its own update saved): its other vendors' prices and its customer special costs
// were box prices too, so each is divided the same way. The preferred vendor's price already moved with the item's cost
// (items_cost_to_vendor_price), so it is left alone. Run it once per switch: a second run would divide again.
// shortcut: not one transaction with the item's update; a failure here leaves those prices per box (the caller says so).
export async function pricesToPerFoot(db: SupabaseClient<Database>, itemId: string, feet: number): Promise<void> {
  const item = await db.from('items').select('supplier_id').eq('id', itemId).single()
  if (item.error) throw item.error
  const [vendors, specials] = await Promise.all([
    db.from('item_vendor_prices').select('supplier_id, unit_cost_cents').eq('item_id', itemId),
    db.from('customer_item_costs').select('customer_id, unit_cost_cents').eq('item_id', itemId),
  ])
  if (vendors.error) throw vendors.error
  if (specials.error) throw specials.error
  const results = await Promise.all([
    ...vendors.data.filter((v) => v.supplier_id !== item.data.supplier_id).map((v) =>
      db.from('item_vendor_prices').update({ unit_cost_cents: perFootFromPackage(v.unit_cost_cents, feet) })
        .eq('item_id', itemId).eq('supplier_id', v.supplier_id).select('item_id')),
    ...specials.data.map((c) =>
      db.from('customer_item_costs').update({ unit_cost_cents: perFootFromPackage(c.unit_cost_cents, feet) })
        .eq('item_id', itemId).eq('customer_id', c.customer_id).select('item_id')),
  ])
  const failed = results.find((r) => r.error)
  if (failed) throw failed.error
  // RLS turns a write the user may not make into 0 rows and no error (e.g. See costs without vendor prices).
  if (results.some((r) => !r.data?.length)) throw new Error('Not allowed to change some of these prices')
}
