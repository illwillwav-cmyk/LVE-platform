// The add-line search: narrow the catalog by vendor and manufacturer, match typed words, and sort.
import type { ItemRow } from '@/lib/library'
import type { SupplierRow } from '@/lib/suppliers'

export type CatalogSort = 'best' | 'vendor' | 'manufacturer' | 'cost'
export type CatalogQuery = {
  text: string
  supplierId: string | 'none' | null // null = all vendors, 'none' = items with no vendor
  manufacturer: string | null // null = all, else a lowercased manufacturer as catalogMakers gives it
  sort: CatalogSort
}

const makerKey = (s: string) => s.trim().toLowerCase()

// "Axis", "AXIS" and "axis" are one maker, listed under the first spelling found: [key, shown name] pairs.
export function catalogMakers(items: ItemRow[]): [string, string][] {
  const byKey = new Map<string, string>()
  for (const r of items) {
    const m = r.manufacturer.trim()
    if (m && !byKey.has(m.toLowerCase())) byKey.set(m.toLowerCase(), m)
  }
  return [...byKey].sort(([a], [b]) => a.localeCompare(b))
}

// Blank names sort after every name; ties go by item name.
const byName = (a: string, b: string) => (!a !== !b ? (a ? -1 : 1) : a.localeCompare(b, undefined, { sensitivity: 'base' }))

export function filterCatalog(items: ItemRow[], q: CatalogQuery, suppliers: SupplierRow[]): ItemRow[] {
  const vendor = new Map(suppliers.map((s) => [s.id, s.name]))
  const vendorOf = (i: ItemRow) => (i.supplier_id && vendor.get(i.supplier_id)) || ''
  const words = q.text.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = items.filter((i) => {
    if (q.supplierId && (i.supplier_id ?? 'none') !== q.supplierId) return false
    if (q.manufacturer && makerKey(i.manufacturer) !== q.manufacturer) return false
    const hay = [i.name, i.part_number, i.manufacturer, vendorOf(i)].join('\n').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  if (q.sort === 'best') return shown
  const key = q.sort === 'vendor' ? vendorOf : q.sort === 'manufacturer' ? (i: ItemRow) => i.manufacturer.trim() : null
  return shown.sort((a, b) =>
    key ? byName(key(a), key(b)) || byName(a.name, b.name) : a.unit_cost_cents - b.unit_cost_cents || byName(a.name, b.name))
}
