import type { Database } from '@/lib/database.types'
import type { QueryClient } from '@tanstack/react-query'
import { fetchAll } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'

export type ItemRow = Database['public']['Tables']['items']['Row']
export type ItemInsert = Database['public']['Tables']['items']['Insert']
export type ItemUpdate = Database['public']['Tables']['items']['Update']
export type LabourClassRow = Database['public']['Tables']['labour_classes']['Row']
export type CompanySettingsRow = Database['public']['Tables']['company_settings']['Row']

type LineRow = Database['public']['Tables']['estimate_lines']['Row']

export function newItem(): ItemRow {
  return {
    id: crypto.randomUUID(), created_at: new Date().toISOString(), name: '', description: '', category: '',
    manufacturer: '', part_number: '', unit: 'ea', measure: 'count', unit_cost_cents: 0, labour_hours_per_unit: 0,
    labour_class_id: null, jobber_id: null, is_active: true, device_type: null, device_style: null, device_type_confirmed: false, cable_kind: null,
    ports: null, poe_watts: null, poe_draw_w: null, channels: null, outputs: null, amps: null, doors: null, hfov_deg: null,
    includes_storage: null, self_powered: null, supplier_id: null, package_feet: null, warranty_months: null, hardware_kit: false,
    price_check_days: null, cost_updated_at: new Date().toISOString(), msrp_cents: null,
  }
}

// A catalogue item created on the spot from a typed name (assemblies page). A blank name gives none.
export function newItemNamed(name: string): ItemRow | null {
  const trimmed = name.trim()
  return trimmed ? { ...newItem(), name: trimmed } : null
}

// Save to catalog: the library item a one-off estimate line becomes. What a line does not hold gets the Items page's defaults.
export function itemFromLine(line: LineRow): ItemRow {
  return {
    ...newItem(), name: line.description.trim(), unit: line.unit, measure: line.measure, unit_cost_cents: line.unit_cost_cents,
    labour_hours_per_unit: line.labour_hours_per_unit, labour_class_id: line.labour_class_id,
    device_type: line.device_type, cable_kind: line.cable_kind, // unconfirmed: the office confirms it on the Items page
  }
}

// Save to catalog: the line's values that differ from its library item, as the patch that brings the item up to date.
const catalogFields = ['unit_cost_cents', 'labour_hours_per_unit', 'labour_class_id'] as const
export type CatalogPatch = Partial<Pick<ItemRow, (typeof catalogFields)[number]>>
export function catalogChanges(line: LineRow, item: ItemRow): CatalogPatch {
  return Object.fromEntries(catalogFields.filter((f) => line[f] !== item[f]).map((f) => [f, line[f]]))
}

// The catalogue, assemblies, labour classes and company settings change rarely and only from the office's own saves,
// which update or invalidate them: kept fresh for 10 minutes so opening an estimate doesn't download them again.
export const catalogueStaleTime = 10 * 60_000

// Assemblies embed their items, so a catalogue change reloads both.
export function invalidateCatalogue(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['items'] })
  queryClient.invalidateQueries({ queryKey: ['assemblies'] })
}

export const itemsQuery = {
  queryKey: ['items'],
  staleTime: catalogueStaleTime,
  queryFn: (): Promise<ItemRow[]> => {
    const db = createClient()
    return fetchAll((from, to) => db.from('items').select('*').order('name').order('id').range(from, to))
  },
}

// Office only (RLS): the Company tab and the House standards tab's labour rates share this cache.
export const companySettingsQuery = {
  queryKey: ['company-settings'],
  staleTime: catalogueStaleTime,
  queryFn: async (): Promise<CompanySettingsRow> => {
    const { data, error } = await createClient().from('company_settings').select('*').single()
    if (error) throw error
    return data
  },
}
export async function saveCompanySettings(patch: Partial<CompanySettingsRow>): Promise<void> {
  const { data, error } = await createClient().from('company_settings').update(patch).eq('id', true).select('id')
  if (error) throw error
  if (data.length === 0) throw new Error('No row saved')
}

export const labourClassesQuery = {
  queryKey: ['labour-classes'],
  staleTime: catalogueStaleTime,
  queryFn: async (): Promise<LabourClassRow[]> => {
    const { data, error } = await createClient().from('labour_classes').select('*').order('sort_order').order('name')
    if (error) throw error
    return data
  },
}

export type AssemblyLine = Database['public']['Tables']['assembly_items']['Row'] & { items: ItemRow }
export type AssemblyRow = Database['public']['Tables']['assemblies']['Row'] & { assembly_items: AssemblyLine[] }

export const assembliesQuery = {
  queryKey: ['assemblies'],
  staleTime: catalogueStaleTime,
  queryFn: (): Promise<AssemblyRow[]> => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('assemblies').select('*, assembly_items(*, items(*))').order('name').order('id').range(from, to))
  },
}

// What the assemblies page edits on a part's catalogue item.
export type ItemPatch = Partial<Pick<ItemRow, 'unit' | 'unit_cost_cents' | 'labour_hours_per_unit'>>

// The item is one catalogue row, so its new values show in every assembly that holds it.
export function patchItemInAssemblies(rows: AssemblyRow[], itemId: string, patch: ItemPatch): AssemblyRow[] {
  return rows.map((r) => ({
    ...r,
    assembly_items: r.assembly_items.map((l) => (l.item_id === itemId ? { ...l, items: { ...l.items, ...patch } } : l)),
  }))
}
