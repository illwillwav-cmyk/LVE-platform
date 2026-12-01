// Crew-safe purchasing, vendor PO tracking, shop pickup staging, and site inventory helpers.
// Zero pricing, cost, or money imports — safe to import from /my and /field screens.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

export type PoRow = Database['public']['Tables']['job_purchase_orders']['Row']
export type PoItemRow = Database['public']['Tables']['job_purchase_order_items']['Row']

export type PoStatus =
  | 'waiting_po'
  | 'po_issued'
  | 'ordered'
  | 'received_shop'
  | 'ready_pickup'
  | 'pushed_site'
  | 'picked_up'
  | 'on_site'

export type FulfillmentMethod = 'pickup' | 'site_delivery'

export const PO_STATUSES: { value: PoStatus; label: string; short: string; tone: string }[] = [
  { value: 'waiting_po', label: 'Waiting for PO', short: 'Waiting PO', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  { value: 'po_issued', label: 'PO Issued', short: 'PO Issued', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  { value: 'ordered', label: 'Ordered / In Transit', short: 'Ordered', tone: 'border-blue-300 bg-blue-50 text-blue-900' },
  { value: 'received_shop', label: 'Received at Shop', short: 'At Shop', tone: 'border-indigo-300 bg-indigo-50 text-indigo-900' },
  { value: 'ready_pickup', label: 'Ready for Pickup', short: 'Ready Pickup', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  { value: 'pushed_site', label: 'Pushed to Site', short: 'Pushed to Site', tone: 'border-teal-300 bg-teal-50 text-teal-900' },
  { value: 'picked_up', label: 'Picked Up by Tech', short: 'Picked Up', tone: 'border-neutral-300 bg-neutral-100 text-neutral-800' },
  { value: 'on_site', label: 'Verified On Site', short: 'On Site', tone: 'border-green-400 bg-green-100 text-green-900' },
]

export function poStatusMeta(status: string) {
  return PO_STATUSES.find((s) => s.value === status) ?? { value: status as PoStatus, label: status, short: status, tone: 'border-neutral-300 bg-neutral-100 text-neutral-800' }
}

export interface PoWithItems extends PoRow {
  items: PoItemRow[]
}

export interface PurchasingQueueRow extends PoRow {
  job: {
    id: string
    job_number: number
    phase_no: number | null
    title: string
    status: string
    customer_name: string
    site_address: string
  } | null
  item_count: number
}

export const jobPosKey = (jobId: string) => ['job-pos', jobId] as const
export const purchasingQueueKey = ['purchasing-queue'] as const

export async function fetchJobPurchaseOrders(db: SupabaseClient<Database>, jobId: string): Promise<PoWithItems[]> {
  const [posRes, itemsRes] = await Promise.all([
    db.from('job_purchase_orders').select('*').eq('job_id', jobId).order('vendor_name').order('created_at'),
    db.from('job_purchase_order_items').select('*').eq('job_id', jobId).order('sort_order').order('id'),
  ])
  if (posRes.error) throw posRes.error
  if (itemsRes.error) throw itemsRes.error
  const byPo = new Map<string, PoItemRow[]>()
  for (const item of itemsRes.data) {
    const list = byPo.get(item.po_id)
    if (list) list.push(item)
    else byPo.set(item.po_id, [item])
  }
  return posRes.data.map((po) => ({ ...po, items: byPo.get(po.id) ?? [] }))
}

export async function fetchAllPurchaseOrders(db: SupabaseClient<Database>): Promise<PurchasingQueueRow[]> {
  const rows = await fetchAll((from, to) =>
    db.from('job_purchase_orders')
      .select('*, job:jobs(id, job_number, phase_no, title, status, customer_name, site_address), job_purchase_order_items(count)')
      .order('updated_at', { ascending: false })
      .order('id')
      .range(from, to),
  )
  return rows.map((r) => {
    const { job_purchase_order_items, ...po } = r
    const job = r.job as unknown as PurchasingQueueRow['job']
    const counts = job_purchase_order_items as unknown as { count: number }[] | null
    return { ...po, job, item_count: counts?.[0]?.count ?? 0 }
  })
}

export async function generateJobPosFromBom(db: SupabaseClient<Database>, jobId: string): Promise<number> {
  const { data, error } = await db.rpc('generate_job_pos_from_bom', { p_job_id: jobId })
  if (error) throw error
  return data ?? 0
}

export async function generatePosForNewMaterial(db: SupabaseClient<Database>, jobId: string): Promise<number> {
  const { data, error } = await db.rpc('generate_job_pos_for_new_material', { p_job_id: jobId })
  if (error) throw error
  return data ?? 0
}

export async function updatePurchaseOrder(
  db: SupabaseClient<Database>,
  poId: string,
  patch: Database['public']['Tables']['job_purchase_orders']['Update'],
): Promise<PoRow> {
  const { data, error } = await db.from('job_purchase_orders').update(patch).eq('id', poId).select('*').single()
  if (error) throw error
  return data
}

export async function updatePoItemReceived(
  db: SupabaseClient<Database>,
  itemId: string,
  quantityReceived: number,
): Promise<void> {
  const { error } = await db.from('job_purchase_order_items').update({ quantity_received: quantityReceived }).eq('id', itemId)
  if (error) throw error
}

export async function deletePurchaseOrder(db: SupabaseClient<Database>, poId: string): Promise<void> {
  const { error } = await db.from('job_purchase_orders').delete().eq('id', poId)
  if (error) throw error
}

export async function confirmMaterialFulfillment(
  db: SupabaseClient<Database>,
  poId: string,
  action: 'picked_up' | 'on_site',
): Promise<PoRow> {
  const { data, error } = await db.rpc('confirm_material_fulfillment', { p_po_id: poId, p_action: action })
  if (error) throw error
  return data
}
