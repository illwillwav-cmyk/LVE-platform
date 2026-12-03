// Crew-safe Warehouse, Tech Van, and Field/Site Inventory helpers.
// Zero cost, price, or money imports — 100% Tech-Wall safe.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

export type InventoryLocationRow = Database['public']['Tables']['inventory_locations']['Row']
export type InventoryStockRow = Database['public']['Tables']['inventory_stock']['Row']
export type InventoryTxRow = Database['public']['Tables']['inventory_transactions']['Row']

export type LocationType = 'warehouse' | 'tech_van' | 'site'
export type InventoryTxType = 'receive' | 'transfer' | 'consume' | 'return' | 'adjust'

export interface CrewCatalogItem {
  id: string
  name: string
  manufacturer: string
  part_number: string
  unit: string
}

export interface StockWithItem extends InventoryStockRow {
  item: CrewCatalogItem | null
}

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  warehouse: 'Warehouse',
  tech_van: 'Tech Van',
  site: 'Field / Site',
}

export const inventoryLocationsKey = ['inventory', 'locations'] as const
export const inventoryStockKey = ['inventory', 'stock'] as const
export const inventoryTxKey = ['inventory', 'transactions'] as const
export const crewCatalogKey = ['inventory', 'crew-catalog'] as const

export async function fetchInventoryLocations(db: SupabaseClient<Database>): Promise<InventoryLocationRow[]> {
  const { data, error } = await db
    .from('inventory_locations')
    .select('*')
    .eq('is_active', true)
    .order('location_type')
    .order('name')
  if (error) throw error
  return data
}

export async function fetchInventoryStock(db: SupabaseClient<Database>): Promise<InventoryStockRow[]> {
  return fetchAll((from, to) =>
    db.from('inventory_stock').select('*').order('updated_at', { ascending: false }).order('id').range(from, to),
  )
}

export async function fetchInventoryTransactions(db: SupabaseClient<Database>, limit = 60): Promise<InventoryTxRow[]> {
  const { data, error } = await db
    .from('inventory_transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data
}

export async function fetchCrewCatalogItems(db: SupabaseClient<Database>): Promise<CrewCatalogItem[]> {
  return fetchAll((from, to) =>
    db.rpc('list_crew_catalog_items').order('name').order('id').range(from, to),
  )
}

export async function createInventoryLocation(
  db: SupabaseClient<Database>,
  input: { name: string; location_type: LocationType; profile_id?: string | null; job_id?: string | null; notes?: string },
): Promise<InventoryLocationRow> {
  const { data, error } = await db
    .from('inventory_locations')
    .insert({
      name: input.name.trim(),
      location_type: input.location_type,
      profile_id: input.profile_id ?? null,
      job_id: input.job_id ?? null,
      notes: input.notes?.trim() ?? '',
    })
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function recordInventoryTransaction(
  db: SupabaseClient<Database>,
  input: {
    type: InventoryTxType
    itemId: string
    quantity: number
    fromLocationId?: string | null
    toLocationId?: string | null
    jobId?: string | null
    binLocation?: string
    minQuantity?: number
    note?: string
    requestId?: string   // one per submission: the same key again records nothing more
  },
): Promise<InventoryTxRow> {
  const { data, error } = await db.rpc('record_inventory_transaction', {
    p_type: input.type,
    p_item_id: input.itemId,
    p_quantity: input.quantity,
    ...(input.fromLocationId ? { p_from_location_id: input.fromLocationId } : {}),
    ...(input.toLocationId ? { p_to_location_id: input.toLocationId } : {}),
    ...(input.jobId ? { p_job_id: input.jobId } : {}),
    ...(input.binLocation ? { p_bin_location: input.binLocation } : {}),
    ...(input.minQuantity !== undefined ? { p_min_quantity: input.minQuantity } : {}),
    p_note: input.note?.trim() ?? '',
    ...(input.requestId ? { p_request_id: input.requestId } : {}),
  })
  if (error) throw error
  return data
}

// The part picker: the first part until one is picked, then that part only. Undefined once the picked part has run
// out here, so recording the last of it never leaves another part picked.
export const pickedPart = <T extends { id: string }>(items: T[], itemId: string): T | undefined =>
  itemId ? items.find((i) => i.id === itemId) : items[0]

// "Use on Job": the active jobs row-level security lets this user see, and the one they're checked in on (picked first).
export const consumeJobsKey = ['inventory', 'consume-jobs'] as const
export async function fetchConsumeJobs(db: SupabaseClient<Database>) {
  const { data: { user } } = await db.auth.getUser()
  const [jobs, open] = await Promise.all([
    db.from('jobs').select('id, job_number, phase_no, title').eq('status', 'active').order('job_number', { ascending: false }),
    user ? db.from('time_entries').select('job_id').eq('user_id', user.id).is('ended_at', null).maybeSingle() : null,
  ])
  if (jobs.error) throw jobs.error
  return { jobs: jobs.data, checkedInJobId: open?.data?.job_id ?? null }
}

export interface StockUsedRow { id: string; item_id: string; quantity: number; created_at: string; performed_by_name: string; item: { name: string } | null; from: { name: string } | null }
export const jobStockUsedKey = (jobId: string) => ['inventory', 'job-used', jobId] as const
export async function fetchJobStockUsed(db: SupabaseClient<Database>, jobId: string): Promise<StockUsedRow[]> {
  const { data, error } = await db.from('inventory_transactions')
    .select('id, item_id, quantity, created_at, performed_by_name, item:items(name), from:inventory_locations!from_location_id(name)')
    .eq('job_id', jobId).eq('transaction_type', 'consume').order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as StockUsedRow[]
}
