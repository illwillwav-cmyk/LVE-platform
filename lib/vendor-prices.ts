// Office-only vendor prices per catalogue item.
// Never import this module from /my or /field screens (enforced by lib/tech.test.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll, updateInChunks } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'
import type { SupplierRow } from '@/lib/suppliers'

export type VendorPriceRow = Database['public']['Tables']['item_vendor_prices']['Row']

export interface VendorPriceDraft {
  supplier_id: string
  unit_cost_cents: number
  vendor_part_number: string | null
  updated_at?: string | null
  price_requested_at?: string | null
}

export const vendorPricesForItemKey = (itemId: string) => ['item-vendor-prices', itemId] as const
export const allVendorPricesKey = ['item-vendor-prices'] as const

export async function fetchVendorPrices(
  db: SupabaseClient<Database>,
  itemId: string,
): Promise<VendorPriceRow[]> {
  const { data, error } = await db
    .from('item_vendor_prices')
    .select('*')
    .eq('item_id', itemId)
    .order('updated_at', { ascending: false })
  if (error) throw error
  return data
}

export async function fetchAllVendorPricesForSupplier(
  db: SupabaseClient<Database>,
  supplierId: string,
): Promise<VendorPriceRow[]> {
  return fetchAll((from, to) =>
    db
      .from('item_vendor_prices')
      .select('*')
      .eq('supplier_id', supplierId)
      .order('item_id')
      .range(from, to),
  )
}

export async function saveVendorPrice(
  db: SupabaseClient<Database>,
  row: {
    item_id: string
    supplier_id: string
    unit_cost_cents: number
    vendor_part_number: string | null
    updated_at?: string // only to confirm an unchanged price: the trigger dates a new cost itself
    price_requested_at?: null
  },
): Promise<void> {
  const { error } = await db
    .from('item_vendor_prices')
    .upsert(row, { onConflict: 'item_id,supplier_id' })
  if (error) throw error
}

export async function deleteVendorPrice(
  db: SupabaseClient<Database>,
  itemId: string,
  supplierId: string,
): Promise<void> {
  const { error } = await db
    .from('item_vendor_prices')
    .delete()
    .eq('item_id', itemId)
    .eq('supplier_id', supplierId)
  if (error) throw error
}

export function preferredHint(
  itemSupplierId: string | null,
  prices: Pick<VendorPriceRow, 'supplier_id'>[],
  suppliers: Pick<SupplierRow, 'id' | 'name'>[],
): string | null {
  if (!itemSupplierId) return null
  if (prices.some((p) => p.supplier_id === itemSupplierId)) return null
  const supplier = suppliers.find((s) => s.id === itemSupplierId)
  if (!supplier) return null
  return `No price from ${supplier.name} yet`
}

// Diffs the initial vendor prices against the edited draft and persists only removals and additions/changes.
// Unchanged rows are skipped so an item-level unit_cost_cents edit can propagate via DB trigger without being overwritten.
export async function syncVendorPrices(
  db: SupabaseClient<Database>,
  itemId: string,
  initial: VendorPriceRow[],
  drafts: VendorPriceDraft[],
): Promise<void> {
  const initialBySupplier = new Map(initial.map((r) => [r.supplier_id, r]))
  const draftSupplierIds = new Set(drafts.map((d) => d.supplier_id))

  for (const old of initial) {
    if (!draftSupplierIds.has(old.supplier_id)) {
      await deleteVendorPrice(db, itemId, old.supplier_id)
    }
  }

  for (const d of drafts) {
    const prev = initialBySupplier.get(d.supplier_id)
    const cleanPart = d.vendor_part_number?.trim() || null
    // Mark price confirmed: same price, newer date.
    const confirmed = !!prev && !!d.updated_at && d.updated_at !== prev.updated_at
    const changed =
      !prev ||
      confirmed ||
      Number(prev.unit_cost_cents) !== Number(d.unit_cost_cents) ||
      (prev.vendor_part_number ?? null) !== cleanPart
    if (changed) {
      await saveVendorPrice(db, {
        item_id: itemId,
        supplier_id: d.supplier_id,
        unit_cost_cents: d.unit_cost_cents,
        vendor_part_number: cleanPart,
        ...(confirmed && { updated_at: d.updated_at!, price_requested_at: null }),
      })
    }
  }
}

// Every vendor price, for price age on the Items page and Request new pricing. Under allVendorPricesKey, so a save refreshes it.
export const everyVendorPriceQuery = {
  queryKey: [...allVendorPricesKey, 'all'],
  queryFn: (): Promise<VendorPriceRow[]> => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('item_vendor_prices').select('*').order('item_id').order('supplier_id').range(from, to))
  },
}

// Records that this vendor was just asked for new prices on these items; a new price clears it (database trigger).
export const markPricingRequested = (db: SupabaseClient<Database>, supplierId: string, itemIds: string[]) =>
  updateInChunks(itemIds, (chunk) =>
    db.from('item_vendor_prices').update({ price_requested_at: new Date().toISOString() })
      .eq('supplier_id', supplierId).in('item_id', chunk).select('item_id'))

// Mark price confirmed (a vendor said "same price"): every price of these items, and their own cost, is dated now and no
// longer asked about. The amounts don't change. Not updateInChunks: an item may have any number of vendor prices.
export async function confirmPrices(db: SupabaseClient<Database>, itemIds: string[]): Promise<void> {
  const now = new Date().toISOString()
  for (let i = 0; i < itemIds.length; i += 100) {
    const chunk = itemIds.slice(i, i + 100)
    const vp = await db.from('item_vendor_prices').update({ updated_at: now, price_requested_at: null }).in('item_id', chunk)
    if (vp.error) throw vp.error
    const it = await db.from('items').update({ cost_updated_at: now }).in('id', chunk)
    if (it.error) throw it.error
  }
}
