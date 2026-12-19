// Office only: tech code never imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { buildJobPayload } from '@/lib/job-baseline'
import type { EstimateStatus } from '@/lib/pipeline'

type Db = SupabaseClient<Database>
type JobPayload = ReturnType<typeof buildJobPayload>

export type CoMethod = 'signed' | 'email' | 'verbal' | 'jobber' | 'online'
export const CO_METHODS: { id: CoMethod; label: string }[] = [
  { id: 'signed', label: 'Signed paper' },
  { id: 'email', label: 'Email' },
  { id: 'verbal', label: 'Verbal' },
  { id: 'jobber', label: 'Approved in Jobber' },
  { id: 'online', label: 'Signed online' },
]
export const coLabel = (no: number) => `CO-${no}`

export interface ChangeOrderRow {
  id: string; change_order_no: number; estimate_number: number; title: string; status: EstimateStatus
  value_cents: number; co_approved_by: string | null; co_approval_method: CoMethod | null; co_approved_at: string | null
}

export const changeOrdersKey = (jobId: string) => ['change-orders', jobId] as const

export async function fetchChangeOrders(db: Db, jobId: string): Promise<ChangeOrderRow[]> {
  const { data, error } = await db.from('estimates')
    .select('id, change_order_no, estimate_number, title, status, value_cents, co_approved_by, co_approval_method, co_approved_at')
    .eq('change_order_job_id', jobId).order('change_order_no')
  if (error) throw new Error(error.message, { cause: error })
  return data as ChangeOrderRow[]
}

const PENDING: EstimateStatus[] = ['draft', 'sent', 'viewed']

// Only approved COs count toward the contract; open ones are pending.
export function contractTotals(originalCents: number, cos: Pick<ChangeOrderRow, 'status' | 'value_cents'>[]) {
  const changeOrdersCents = cos.filter((c) => c.status === 'accepted').reduce((a, c) => a + c.value_cents, 0)
  return { originalCents, changeOrdersCents, contractCents: originalCents + changeOrdersCents,
    pending: cos.filter((c) => PENDING.includes(c.status)).length }
}

// The original bid first, then each CO in order of first appearance.
export function baselineByChangeOrder<T extends { change_order_id: string | null }>(rows: T[]): { changeOrderId: string | null; rows: T[] }[] {
  const groups = new Map<string | null, T[]>(rows.some((r) => r.change_order_id === null) ? [[null, []]] : [])
  for (const r of rows) groups.set(r.change_order_id, [...(groups.get(r.change_order_id) ?? []), r])
  return [...groups].map(([changeOrderId, rows]) => ({ changeOrderId, rows }))
}

// The caller builds `payload` with buildJobPayload(data, alternateIds); nothing is priced here.
export async function approveChangeOrder(db: Db, a: {
  estimateId: string; alternateIds: string[]; payload: JobPayload; approvedBy: string; method: CoMethod; note: string
}): Promise<string> {
  const { data, error } = await db.rpc('approve_change_order', {
    p_estimate_id: a.estimateId, p_alternate_ids: a.alternateIds, p_value_cents: a.payload.valueCents,
    p_baseline: a.payload.baseline, p_materials: a.payload.materials,
    p_approved_by: a.approvedBy, p_method: a.method, p_note: a.note,
  })
  if (error) throw new Error(error.message, { cause: error })
  return data
}
