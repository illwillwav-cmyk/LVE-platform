// Office-only PO money rollups and mailto helper. Never imported from /my or crew-safe modules.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'
import type { PoItemRow, PoStatus } from '@/lib/purchasing'

export interface PoMoney {
  orderedCents: number
  committedCents: number
  receivedCents: number
  noCostLines: number
}

export const ARRIVED: PoStatus[] = ['received_shop', 'ready_pickup', 'pushed_site', 'picked_up', 'on_site']

export const ZERO_MONEY: PoMoney = {
  orderedCents: 0,
  committedCents: 0,
  receivedCents: 0,
  noCostLines: 0,
}

export const jobPoMoneyKey = (jobId: string) => ['job-po-money', jobId] as const
export const poMoneyByPoKey = ['po-money-by-po'] as const

export function poLineMoney(
  status: PoStatus,
  line: Pick<PoItemRow, 'quantity_ordered' | 'quantity_received' | 'item_id'>,
  unitCostCents: number | null,
): PoMoney {
  const ordered = Number(line.quantity_ordered)
  const received = Number(line.quantity_received)
  const cost = unitCostCents === null ? 0 : Number(unitCostCents)
  const receivedQty = ARRIVED.includes(status) ? Math.max(received, ordered) : received
  const orderedCents = Math.round(ordered * cost)
  const receivedCents = Math.round(receivedQty * cost)
  const committedCents = status === 'waiting_po' ? 0 : Math.round(Math.max(ordered - receivedQty, 0) * cost)
  return {
    orderedCents,
    committedCents,
    receivedCents,
    noCostLines: cost === 0 ? 1 : 0,
  }
}

export function sumMoney(list: PoMoney[]): PoMoney {
  let orderedCents = 0
  let committedCents = 0
  let receivedCents = 0
  let noCostLines = 0
  for (const m of list) {
    orderedCents += m.orderedCents
    committedCents += m.committedCents
    receivedCents += m.receivedCents
    noCostLines += m.noCostLines
  }
  return { orderedCents, committedCents, receivedCents, noCostLines }
}

export async function fetchJobPoMoney(
  db: SupabaseClient<Database>,
  jobId: string,
): Promise<{ job: PoMoney; byPo: Record<string, PoMoney>; costs: Record<string, number> }> {
  const [posRes, itemsRes] = await Promise.all([
    db.from('job_purchase_orders').select('id, status').eq('job_id', jobId),
    db.from('job_purchase_order_items').select('id, po_id, item_id, quantity_ordered, quantity_received').eq('job_id', jobId),
  ])
  if (posRes.error) throw posRes.error
  if (itemsRes.error) throw itemsRes.error

  const ids = itemsRes.data.map((i) => i.id)
  const costs: Record<string, number> = {}
  if (ids.length > 0) {
    // Chunk IN lists at 100 to stay well under the URL length limit.
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db
        .from('job_purchase_order_item_costs')
        .select('po_item_id, unit_cost_cents')
        .in('po_item_id', ids.slice(i, i + 100))
      if (error) throw error
      for (const row of data) costs[row.po_item_id] = Number(row.unit_cost_cents)
    }
  }

  const statusByPo = new Map(posRes.data.map((p) => [p.id, p.status as PoStatus]))
  const linesByPo = new Map<string, PoMoney[]>()
  for (const item of itemsRes.data) {
    const status = statusByPo.get(item.po_id) ?? 'waiting_po'
    const cost = item.id in costs ? costs[item.id] : null
    const m = poLineMoney(status, item, cost)
    const list = linesByPo.get(item.po_id)
    if (list) list.push(m)
    else linesByPo.set(item.po_id, [m])
  }

  const byPo: Record<string, PoMoney> = {}
  for (const po of posRes.data) {
    byPo[po.id] = sumMoney(linesByPo.get(po.id) ?? [])
  }
  const job = sumMoney(Object.values(byPo))
  return { job, byPo, costs }
}

async function fetchAllPoMoneyRaw(db: SupabaseClient<Database>) {
  const [pos, items, costRows] = await Promise.all([
    fetchAll((from, to) =>
      db.from('job_purchase_orders').select('id, job_id, status').order('id').range(from, to),
    ),
    fetchAll((from, to) =>
      db.from('job_purchase_order_items').select('id, po_id, job_id, item_id, quantity_ordered, quantity_received').order('id').range(from, to),
    ),
    fetchAll((from, to) =>
      db.from('job_purchase_order_item_costs').select('po_item_id, unit_cost_cents').order('po_item_id').range(from, to),
    ),
  ])
  const costByItem = new Map(costRows.map((c) => [c.po_item_id, Number(c.unit_cost_cents)]))
  const poMeta = new Map(pos.map((p) => [p.id, { jobId: p.job_id, status: p.status as PoStatus }]))
  return { pos, items, costByItem, poMeta }
}

export async function fetchPoMoneyByJob(db: SupabaseClient<Database>): Promise<Record<string, PoMoney>> {
  const { items, costByItem, poMeta } = await fetchAllPoMoneyRaw(db)
  const linesByJob = new Map<string, PoMoney[]>()
  for (const item of items) {
    const meta = poMeta.get(item.po_id)
    if (!meta) continue
    const cost = costByItem.has(item.id) ? costByItem.get(item.id)! : null
    const m = poLineMoney(meta.status, item, cost)
    const list = linesByJob.get(meta.jobId)
    if (list) list.push(m)
    else linesByJob.set(meta.jobId, [m])
  }
  const out: Record<string, PoMoney> = {}
  for (const [jobId, list] of linesByJob) out[jobId] = sumMoney(list)
  return out
}

export async function fetchPoMoneyByPo(db: SupabaseClient<Database>): Promise<Record<string, PoMoney>> {
  const { pos, items, costByItem, poMeta } = await fetchAllPoMoneyRaw(db)
  const linesByPo = new Map<string, PoMoney[]>()
  for (const item of items) {
    const meta = poMeta.get(item.po_id)
    if (!meta) continue
    const cost = costByItem.has(item.id) ? costByItem.get(item.id)! : null
    const m = poLineMoney(meta.status, item, cost)
    const list = linesByPo.get(item.po_id)
    if (list) list.push(m)
    else linesByPo.set(item.po_id, [m])
  }
  const out: Record<string, PoMoney> = {}
  for (const po of pos) out[po.id] = sumMoney(linesByPo.get(po.id) ?? [])
  return out
}

export async function savePoLineCost(
  db: SupabaseClient<Database>,
  poItemId: string,
  unitCostCents: number,
): Promise<void> {
  const { error } = await db
    .from('job_purchase_order_item_costs')
    .upsert({ po_item_id: poItemId, unit_cost_cents: unitCostCents }, { onConflict: 'po_item_id' })
  if (error) throw error
}

export const mailtoLink = (to: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

export function poMailto(input: {
  vendorEmail: string
  poNumber: string
  companyName: string
  jobLabel: string
  shipTo: string
  expectedDate: string | null
}): string {
  const subject = `Purchase order ${input.poNumber} from ${input.companyName}`
  const bodyLines = [
    `Please find purchase order ${input.poNumber} attached.`,
    `Job: ${input.jobLabel}. Ship to: ${input.shipTo}.`,
    ...(input.expectedDate ? [`Needed by ${input.expectedDate}.`] : []),
  ]
  const body = bodyLines.join('\n')
  return mailtoLink(input.vendorEmail, subject, body)
}
