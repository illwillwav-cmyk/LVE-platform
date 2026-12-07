// Crew-safe purchasing, vendor PO tracking, shop pickup staging, and site inventory helpers.
// Zero pricing, cost, or money imports — safe to import from /my and /field screens.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { PinTone } from '@/lib/plans'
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

const PO_TONE: Record<string, PinTone> = {
  waiting_po: 'todo', po_issued: 'scheduled', ordered: 'scheduled', received_shop: 'prog', ready_pickup: 'prog',
  pushed_site: 'prog', picked_up: 'done', on_site: 'done',
}
// The Studio status tone for a PO; anything unknown reads as to-do.
export const poTone = (s: string): PinTone => PO_TONE[s] ?? 'todo'

// The plain steps a PO moves through; the stored statuses stay (the chip keeps their labels).
export type PoStepId = 'not_sent' | 'sent' | 'arrived' | 'done'
export const PO_STEPS: { id: PoStepId; label: string; statuses: PoStatus[] }[] = [
  { id: 'not_sent', label: 'Not sent', statuses: ['waiting_po'] },
  { id: 'sent', label: 'Sent', statuses: ['po_issued', 'ordered'] },
  { id: 'arrived', label: 'Arrived / Ready', statuses: ['received_shop', 'ready_pickup', 'pushed_site'] },
  { id: 'done', label: 'Picked up / On site', statuses: ['picked_up', 'on_site'] },
]
export const poStep = (status: string): PoStepId => PO_STEPS.find((s) => s.statuses.includes(status as PoStatus))?.id ?? 'not_sent'

// The buttons of the office's Status control.
export function poStepChoices(fulfillment: FulfillmentMethod): { status: PoStatus; label: string }[] {
  return [
    { status: 'waiting_po', label: 'Not sent' },
    { status: 'po_issued', label: 'Sent' },
    ...(fulfillment === 'site_delivery'
      ? [{ status: 'pushed_site' as const, label: 'Delivered to site' }]
      : [{ status: 'received_shop' as const, label: 'Arrived at shop' }, { status: 'ready_pickup' as const, label: 'Ready for pickup' }]),
    { status: 'picked_up', label: 'Picked up' },
    { status: 'on_site', label: 'On site' },
  ]
}

// A plain date (YYYY-MM-DD) read as local, so Dec 6 never shows as Dec 5 west of UTC.
const day = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number)
  return new Date(y, m - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// One line, office and crew: "PO 10482 sent Dec 6 · Pickup at Anixter Tempe, ready Tue 7:00 AM, order #88123".
export function poLogistics(po: Pick<PoRow, 'status' | 'po_number' | 'sent_on' | 'sent_how' | 'carrier' | 'tracking_number' | 'expected_date'
  | 'pickup_location' | 'pickup_ready_at' | 'pickup_ref'>): string {
  // Set back to Not sent: the office pulled it back, so nobody heads to the counter.
  if (!po.sent_on || po.status === 'waiting_po') return ''
  const head = `PO ${po.po_number} sent ${day(po.sent_on)}`
  let how: string
  if (po.sent_how === 'pickup') {
    const ready = po.pickup_ready_at
      ? new Date(po.pickup_ready_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/[ ,]/g, (c) => (c === ',' ? '' : ' '))
      : ''
    how = [po.pickup_location ? `Pickup at ${po.pickup_location}` : 'Pickup', ready && `ready ${ready}`, po.pickup_ref && `order #${po.pickup_ref}`]
      .filter(Boolean).join(', ')
  } else if (po.sent_how === 'shipping') {
    how = [['Shipping', po.carrier, po.tracking_number].filter(Boolean).join(' '), po.expected_date && `expected ${day(po.expected_date)}`]
      .filter(Boolean).join(', ')
  } else how = ''
  return how ? `${head} · ${how}` : head
}

type LineKey = { item_id: string | null; manufacturer: string; part_number: string; description: string; unit: string }
// The same key as job_flow_counts: the item, else manufacturer|part|description|unit.
const lineKey = (l: LineKey) => l.item_id ?? [l.manufacturer, l.part_number, l.description, l.unit].join('|')

// The first PO past Waiting for PO that holds this BOM line, else a draft (Waiting for PO) that holds it, else null.
export function bomLinePo(line: LineKey, pos: PoWithItems[]): PoWithItems | null {
  const k = lineKey(line)
  const holds = (po: PoWithItems) => po.items.some((i) => lineKey(i) === k)
  return pos.find((po) => po.status !== 'waiting_po' && holds(po)) ?? pos.find(holds) ?? null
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
    fetchAll((from, to) => db.from('job_purchase_order_items').select('*').eq('job_id', jobId).order('sort_order').order('id').range(from, to)),
  ])
  if (posRes.error) throw posRes.error
  const byPo = new Map<string, PoItemRow[]>()
  for (const item of itemsRes) {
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

export interface PoSentFields {
  poNumber: string; sentOn: string; how: 'shipping' | 'pickup'; carrier: string; tracking: string; expected: string | null
  pickupLocation: string; pickupReadyAt: string | null; pickupRef: string; notes: string
}

export async function markPoSent(db: SupabaseClient<Database>, poId: string, f: PoSentFields): Promise<PoRow> {
  const { data, error } = await db.rpc('mark_po_sent', {
    p_po_id: poId, p_po_number: f.poNumber, p_sent_on: f.sentOn, p_how: f.how, p_carrier: f.carrier, p_tracking: f.tracking,
    p_expected: f.expected as string, p_pickup_location: f.pickupLocation, p_pickup_ready_at: f.pickupReadyAt as string,
    p_pickup_ref: f.pickupRef, p_notes: f.notes,
  })
  if (error) throw error
  return data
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
