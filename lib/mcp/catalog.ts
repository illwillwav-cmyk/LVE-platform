import type { SupabaseClient } from '@supabase/supabase-js'
import { filterCatalog } from '@/lib/catalog-search'
import type { Database } from '@/lib/database.types'
import type { ItemRow } from '@/lib/library'
import { fetchAll } from '@/lib/paging'
import { fetchSpecialCosts, specialCostFor } from '@/lib/special-costs'
import type { SupplierRow } from '@/lib/suppliers'
import type { VendorPriceRow } from '@/lib/vendor-prices'
import type { Tool } from './rpc'

type Db = SupabaseClient<Database>
const DAY = 86_400_000
const str = { type: 'string' }

export const catalogTool: Tool = {
  description: "Search the catalogue the way the app's add-line search does. Each item shows its preferred vendor, item_cost_cents (the preferred vendor's price), every vendor's price (cheapest first, with age_days) and, with estimate_id, that customer's special_cost_cents. Use it before estimate_add_item and ask which pricing to use.",
  inputSchema: {
    type: 'object',
    properties: {
      text: { ...str, description: 'Words matched against name, part number, manufacturer and vendor.' },
      vendor_id: { ...str, description: 'Only items this vendor is preferred for or has a price for.' },
      manufacturer: str, device_type: str,
      estimate_id: { ...str, description: "Adds the estimate's customer special cost per item." },
      include_inactive: { type: 'boolean' }, limit: { type: 'number', description: 'Up to 50; default 20.' },
    },
  },
  annotations: { readOnlyHint: true },
  async run(ctx, a) {
    const db = ctx.db as Db
    const limit = Math.min(50, Math.max(1, Math.floor(Number(a.limit ?? 20)) || 20))
    // shortcut: loads the whole catalogue per search to match the app's filterCatalog exactly; move the search into SQL if items grow past ~10k.
    const all = await fetchAll<ItemRow>((from, to) => db.from('items').select('*').order('id').range(from, to))
    const sup = await fetchAll<SupplierRow>((from, to) => db.from('suppliers').select('*').order('id').range(from, to))
    const text = typeof a.text === 'string' ? a.text : ''
    const maker = typeof a.manufacturer === 'string' && a.manufacturer.trim() ? a.manufacturer.trim().toLowerCase() : null
    let found = filterCatalog(all, { text, supplierId: null, manufacturer: maker, sort: 'best' }, sup)
      .filter((i) => (a.include_inactive === true || i.is_active) && (typeof a.device_type !== 'string' || i.device_type === a.device_type))
    if (typeof a.vendor_id === 'string') {
      const priced = new Set((await fetchAll<VendorPriceRow>((from, to) =>
        db.from('item_vendor_prices').select('*').eq('supplier_id', a.vendor_id).order('item_id').range(from, to))).map((p) => p.item_id))
      found = found.filter((i) => i.supplier_id === a.vendor_id || priced.has(i.id))
    }
    found = found.slice(0, limit)

    const { data: prices, error } = found.length
      ? await db.from('item_vendor_prices').select('*').in('item_id', found.map((i) => i.id))
      : { data: [] as VendorPriceRow[], error: null }
    if (error) throw new Error(error.message)
    const name = new Map(sup.map((s) => [s.id, s.name]))
    const now = Date.now()

    let special: ((itemId: string) => number | null) | null = null
    if (typeof a.estimate_id === 'string') {
      const { data: est } = await db.from('estimates').select('customer_id').eq('id', a.estimate_id).single()
      if (!est) throw new Error('Estimate not found.')
      const rows = est.customer_id ? await fetchSpecialCosts(db, { customerId: est.customer_id }) : []
      special = (id) => specialCostFor(est.customer_id, id, rows, new Date())
    }

    const items = found.map((i) => ({
      id: i.id, name: i.name, manufacturer: i.manufacturer, part_number: i.part_number, unit: i.unit, measure: i.measure,
      device_type: i.device_type, labour_hours_per_unit: i.labour_hours_per_unit, active: i.is_active,
      preferred_vendor: i.supplier_id ? { id: i.supplier_id, name: name.get(i.supplier_id) ?? '' } : null,
      item_cost_cents: Number(i.unit_cost_cents),
      vendor_prices: (prices ?? []).filter((p) => p.item_id === i.id).map((p) => ({
        vendor_id: p.supplier_id, vendor: name.get(p.supplier_id) ?? '', unit_cost_cents: Number(p.unit_cost_cents),
        vendor_part_number: p.vendor_part_number, updated_at: p.updated_at,
        age_days: Math.max(0, Math.floor((now - Date.parse(p.updated_at)) / DAY)), requested: p.price_requested_at !== null,
      })).sort((x, y) => x.unit_cost_cents - y.unit_cost_cents),
      ...(special ? { special_cost_cents: special(i.id) } : {}),
    }))

    const words: string[] = text.toLowerCase().split(/\s+/).filter(Boolean)
    const { data: asm } = words.length ? await db.from('assemblies').select('id, name, is_active').order('name') : { data: [] }
    const assemblies = (asm ?? [])
      .filter((x) => (a.include_inactive === true || x.is_active) && words.every((w) => x.name.toLowerCase().includes(w)))
      .slice(0, limit).map((x) => ({ id: x.id, name: x.name, kind: 'assembly' as const }))
    return { items, assemblies }
  },
}
