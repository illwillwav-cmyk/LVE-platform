// Office only: the Office detail panel on a field job (components/field/office-detail). Loaded behind the office
// check with a dynamic import, so no supervisor or tech screen reaches it (lib/field-wall.test.ts). Its query keys
// start with 'office-detail', which lib/offline-cache.ts never persists.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchChangeOrders, type ChangeOrderRow } from '@/lib/change-orders'
import type { Database } from '@/lib/database.types'
import { fetchJobCosts, type JobCost } from '@/lib/job-costing'
import { fetchAll } from '@/lib/paging'
import { fetchJobPurchaseOrders } from '@/lib/purchasing'
import { fetchRfiList, type RfiListRow } from '@/lib/rfi-queries'
import { fetchSiteInfo, mergeNotes, type MergedNote } from '@/lib/sites'

type Db = SupabaseClient<Database>
export type OfficeDetailPart = 'budget' | 'materials' | 'site' | 'estimate'
export const officeDetailKey = (jobId: string, part: OfficeDetailPart) => ['office-detail', jobId, part] as const

/** What the panel needs from the job the field page already loaded. */
export type OfficeDetailJob = { id: string; estimate_id: string | null; customer_id: string | null; property_id: string | null }

export async function fetchOfficeBudget(db: Db, jobId: string): Promise<{ cost: JobCost | null; changeOrders: ChangeOrderRow[] }> {
  const [costs, changeOrders] = await Promise.all([fetchJobCosts(db, [jobId]), fetchChangeOrders(db, jobId)])
  return { cost: costs.get(jobId) ?? null, changeOrders }
}

export type OfficePo = { id: string; po_number: string; vendor_name: string; status: string; lines: number; ordered: number; received: number; onSite: boolean }

export async function fetchOfficeMaterials(db: Db, jobId: string): Promise<{ pos: OfficePo[]; requests: Record<string, number> }> {
  const [pos, requests] = await Promise.all([
    fetchJobPurchaseOrders(db, jobId),
    // counts only, so no request photos to sign
    fetchAll((from, to) => db.from('material_requests').select('id, status').eq('job_id', jobId).order('id').range(from, to)),
  ])
  const counts: Record<string, number> = {}
  for (const r of requests) counts[r.status] = (counts[r.status] ?? 0) + 1
  return {
    pos: pos.map((p) => ({
      id: p.id, po_number: p.po_number, vendor_name: p.vendor_name, status: p.status, lines: p.items.length,
      ordered: p.items.reduce((n, i) => n + i.quantity_ordered, 0),
      received: p.items.reduce((n, i) => n + i.quantity_received, 0),
      onSite: p.status === 'on_site' || !!p.verified_on_site_at,
    })),
    requests: counts,
  }
}

export type OfficeCustomer = Pick<Database['public']['Tables']['customers']['Row'], 'id' | 'name' | 'company_name' | 'phone' | 'email'>

export async function fetchOfficeSite(db: Db, job: OfficeDetailJob): Promise<{ customer: OfficeCustomer | null; notes: MergedNote[] }> {
  const [customer, site] = await Promise.all([
    job.customer_id ? db.from('customers').select('id, name, company_name, phone, email').eq('id', job.customer_id).maybeSingle() : null,
    // notes only: no file kinds, so no links to sign
    job.property_id ? fetchSiteInfo(db, job.property_id, [], job.customer_id) : null,
  ])
  if (customer?.error) throw customer.error
  return { customer: customer?.data ?? null, notes: site ? mergeNotes(site.notes, site.jobberNotes) : [] }
}

export type OfficeEstimate = Pick<Database['public']['Tables']['estimates']['Row'], 'id' | 'estimate_number' | 'title' | 'status'>
export type OfficeProposal = Pick<Database['public']['Tables']['proposals']['Row'], 'scope' | 'token' | 'sent_at'>
export type OfficeRfi = RfiListRow & Pick<Database['public']['Tables']['rfis']['Row'], 'answered_at' | 'answered_name'>

export async function fetchOfficeEstimate(db: Db, job: OfficeDetailJob):
  Promise<{ estimate: OfficeEstimate | null; proposal: OfficeProposal | null; rfis: OfficeRfi[] }> {
  const est = job.estimate_id
    ? await db.from('estimates').select('id, estimate_number, title, status, current_version_id').eq('id', job.estimate_id).maybeSingle()
    : null
  if (est?.error) throw est.error
  const versionId = est?.data?.current_version_id
  const [proposal, rfis] = await Promise.all([
    versionId ? db.from('proposals').select('scope, token, sent_at').eq('version_id', versionId).maybeSingle() : null,
    fetchRfiList(db, { jobId: job.id, estimateId: job.estimate_id }),
  ])
  if (proposal?.error) throw proposal.error
  // fetchRfiList keeps to its list columns; the answer's who and when come from one more read of the same rows.
  const answered = rfis.some((r) => r.status === 'answered')
    ? await db.from('rfis').select('id, answered_at, answered_name').in('id', rfis.map((r) => r.id))
    : null
  if (answered?.error) throw answered.error
  const by = new Map((answered?.data ?? []).map((a) => [a.id, a]))
  const estimate = est?.data ? { id: est.data.id, estimate_number: est.data.estimate_number, title: est.data.title, status: est.data.status } : null
  return {
    estimate,
    proposal: proposal?.data ?? null,
    rfis: rfis.map((r) => ({ ...r, answered_at: by.get(r.id)?.answered_at ?? null, answered_name: by.get(r.id)?.answered_name ?? null })),
  }
}
