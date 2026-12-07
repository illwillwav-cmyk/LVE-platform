// Query keys and fetchers for the office RFI screens. Every key starts with 'rfis', so one invalidate refreshes them all.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

type Db = SupabaseClient<Database>
export type RfiRow = Database['public']['Tables']['rfis']['Row']

const LIST_COLS = 'id, number, subject, status, sent_at, response_needed_by, first_viewed_at, estimate_id, job_id, answered_at, answered_name'
export type RfiListRow = Pick<RfiRow, 'id' | 'number' | 'subject' | 'status' | 'sent_at' | 'response_needed_by' | 'first_viewed_at' | 'estimate_id' | 'job_id' | 'answered_at' | 'answered_name'>

export const rfiStatusLabel = (r: Pick<RfiListRow, 'status' | 'first_viewed_at'>) =>
  r.status === 'draft' ? 'Draft' : r.status === 'answered' ? 'Answered' : r.first_viewed_at ? 'Viewed' : 'Sent'

export const rfiListKey = (estimateId?: string | null, jobId?: string | null) => ['rfis', 'list', estimateId ?? null, jobId ?? null]

// A job's list also holds the RFIs of the estimate it came from.
export async function fetchRfiList(db: Db, p: { estimateId?: string | null; jobId?: string | null }): Promise<RfiListRow[]> {
  let q = db.from('rfis').select(LIST_COLS)
  if (p.jobId) q = p.estimateId ? q.or(`job_id.eq.${p.jobId},estimate_id.eq.${p.estimateId}`) : q.eq('job_id', p.jobId)
  else q = q.eq('estimate_id', p.estimateId!)
  const r = await q.order('created_at', { ascending: false })
  if (r.error) throw r.error
  return r.data
}

export type RfiCustomer = { id: string; name: string; company_name: string; rfi_code: string | null }
export type RfiWithCustomer = RfiRow & { customer: RfiCustomer }

export const rfiKey = (id: string) => ['rfis', 'one', id]

export async function fetchRfi(db: Db, id: string): Promise<RfiWithCustomer | null> {
  const r = await db.from('rfis').select('*, customer:customers(id, name, company_name, rfi_code)').eq('id', id).maybeSingle()
  if (r.error) throw r.error
  return r.data as RfiWithCustomer | null
}
