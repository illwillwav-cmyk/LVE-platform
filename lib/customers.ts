// Office only: customers, sites and what was estimated or done at them. Tech code never imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { JobberHistoryItem } from '@/lib/jobber/client'
import { jobLabel } from '@/lib/job-common'
import type { SiteJobberJob } from '@/lib/jobber-jobs'
import { baselineMoney, type JobStatus } from '@/lib/jobs'
import { fetchAll } from '@/lib/paging'
import type { EstimateStatus } from '@/lib/pipeline'
import { sumMoney } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

type Db = SupabaseClient<Database>
export type CustomerRow = Database['public']['Tables']['customers']['Row']
export type SiteRow = Database['public']['Tables']['properties']['Row']
export interface CustomerWithSites extends CustomerRow { properties: SiteRow[] }   // archived sites included; each says so

export interface PlaceRef { customer_id: string | null; property_id: string | null }
export interface PlaceEstimate extends PlaceRef {
  id: string; estimate_number: number | null; title: string; status: EstimateStatus
  value_cents: number; created_at: string; is_template: boolean; is_project: boolean
}
export interface PlaceJob extends PlaceRef {
  id: string; job_number: number; phase_no: number | null; title: string; status: JobStatus; created_at: string
  valueCents: number | null   // sum of its job_baseline sell; null for a job with no estimate
}

export const customerLabel = (c: { name: string; company_name: string }) => c.company_name || c.name
export const siteAddress = (p: { street1: string; street2: string; city: string; province: string; postal_code: string }) =>
  [p.street1, p.street2, p.city, p.province, p.postal_code].filter(Boolean).join(', ')
export const isLocal = (r: { jobber_id: string }) => r.jobber_id.startsWith('local:')

// A project's main estimate holds no work of its own: its phases are counted and listed instead.
const isWork = (e: Pick<PlaceEstimate, 'is_template' | 'is_project'>) => !e.is_template && !e.is_project

export interface Counts { openEstimates: number; activeJobs: number }
const OPEN: EstimateStatus[] = ['draft', 'sent', 'viewed']

// A row with no property counts for its customer only.
export type CountEstimate = Pick<PlaceEstimate, 'status' | 'is_template' | 'is_project' | 'customer_id' | 'property_id'>
export type CountJob = Pick<PlaceJob, 'status' | 'customer_id' | 'property_id'>
export function placeCounts(estimates: CountEstimate[], jobs: CountJob[]): { byCustomer: Map<string, Counts>; bySite: Map<string, Counts> } {
  const byCustomer = new Map<string, Counts>(), bySite = new Map<string, Counts>()
  const add = (r: PlaceRef, k: keyof Counts, n: number) => {
    for (const [map, id] of [[byCustomer, r.customer_id], [bySite, r.property_id]] as const) {
      if (!id) continue
      const c = map.get(id) ?? { openEstimates: 0, activeJobs: 0 }
      c[k] += n
      map.set(id, c)
    }
  }
  for (const e of estimates) if (isWork(e)) add(e, 'openEstimates', OPEN.includes(e.status) ? 1 : 0)
  for (const j of jobs) add(j, 'activeJobs', j.status === 'active' ? 1 : 0)
  return { byCustomer, bySite }
}

export interface TimelineEntry {
  kind: 'estimate' | 'job' | 'jobber'; id: string; label: string; title: string; status: string
  valueCents: number | null; minutes: number | null; date: string; href: string   // valueCents null = a job with no estimate
  hoursPartial?: boolean   // Jobber held more time entries than were imported
}

// Newest first (a Jobber job with no date last); a job before an estimate on the same instant.
export function siteTimeline(
  estimates: PlaceEstimate[],
  jobs: PlaceJob[],
  jobberJobs: SiteJobberJob[] = [],
  jobberMinutes?: Map<string, number>,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...jobs.map((j) => ({ kind: 'job' as const, id: j.id, label: jobLabel(j.job_number, j.phase_no), title: j.title, status: j.status,
      valueCents: j.valueCents, minutes: null, date: j.created_at, href: `/jobs/${j.id}` })),
    ...estimates.filter(isWork).map((e) => ({ kind: 'estimate' as const, id: e.id, label: `E-${e.estimate_number}`, title: e.title,
      status: e.status, valueCents: e.value_cents, minutes: null, date: e.created_at, href: `/estimates/${e.id}` })),
    ...jobberJobs.map((j) => ({ kind: 'jobber' as const, id: `jobber:${j.jobber_id}`, label: `Jobber #${j.job_number}`, title: j.title, status: j.status,
      valueCents: j.total_cents, minutes: jobberMinutes?.get(j.jobber_id) ?? null, hoursPartial: (j.details_partial ?? []).includes('time sheets'),
      date: j.start_at ?? j.completed_at ?? j.jobber_updated_at ?? '', href: `/jobber-jobs/${j.id}` })),
  ]
  // A stable sort keeps the jobs (listed first) ahead of estimates on a tie.
  const t = (e: TimelineEntry) => Date.parse(e.date) || 0
  return entries.sort((a, b) => t(b) - t(a))
}

// Loaders. The site page's jobs come with their baseline, turned into a value here through the pricing module;
// the customer list and a customer's page show counts only, so they load the counted columns only.
const ESTIMATE_COLUMNS = 'id, estimate_number, title, status, value_cents, created_at, is_template, is_project, customer_id, property_id'
const JOB_COLUMNS = 'id, job_number, phase_no, title, status, created_at, customer_id, property_id, estimate_id, job_baseline(*)'

function loadEstimates(db: Db, propertyId: string): Promise<PlaceEstimate[]> {
  return fetchAll((from, to) => db.from('estimates').select(ESTIMATE_COLUMNS).eq('is_template', false).eq('property_id', propertyId)
    .order('created_at', { ascending: false }).order('id').range(from, to))
}
async function loadJobs(db: Db, propertyId: string): Promise<PlaceJob[]> {
  const rows = await fetchAll((from, to) => db.from('jobs').select(JOB_COLUMNS).eq('property_id', propertyId)
    .order('created_at', { ascending: false }).order('id').range(from, to))
  return rows.map(({ job_baseline, estimate_id, ...j }) => ({ ...j, valueCents: estimate_id === null ? null : sumMoney(job_baseline.map(baselineMoney)).sellCents }))
}

function loadCounts(db: Db, column?: 'customer_id', id?: string): Promise<[CountEstimate[], CountJob[]]> {
  return Promise.all([
    fetchAll((from, to) => {
      const q = db.from('estimates').select('id, status, is_template, is_project, customer_id, property_id').eq('is_template', false)
      return (column ? q.eq(column, id!) : q).order('id').range(from, to)
    }),
    fetchAll((from, to) => {
      const q = db.from('jobs').select('id, status, customer_id, property_id')
      return (column ? q.eq(column, id!) : q).order('id').range(from, to)
    }),
  ])
}

export const customersListQuery = {
  queryKey: ['customers-area'] as ['customers-area'],
  queryFn: async (): Promise<{ customers: CustomerWithSites[]; estimates: CountEstimate[]; jobs: CountJob[] }> => {
    const db = createClient()
    const [customers, [estimates, jobs]] = await Promise.all([
      fetchAll((from, to) => db.from('customers').select('*, properties(*)').order('name').order('id').range(from, to)),
      loadCounts(db),
    ])
    return { customers, estimates, jobs }
  },
}

export const CUSTOMER_GONE = 'This customer no longer exists'
export const SITE_GONE = 'This site no longer exists'

export const customerKey = (id: string) => ['customer', id] as const
export async function fetchCustomer(db: Db, id: string): Promise<{ customer: CustomerWithSites; estimates: CountEstimate[]; jobs: CountJob[] }> {
  const [customer, [estimates, jobs]] = await Promise.all([
    db.from('customers').select('*, properties(*)').eq('id', id).maybeSingle(),   // one customer's sites: far under a page
    loadCounts(db, 'customer_id', id),
  ])
  if (customer.error) throw customer.error
  if (!customer.data) throw new Error(CUSTOMER_GONE)
  return { customer: customer.data, estimates, jobs }
}

export const siteKey = (id: string) => ['site', id] as const
export async function fetchSite(db: Db, id: string): Promise<{ site: SiteRow; customer: CustomerRow; estimates: PlaceEstimate[]; jobs: PlaceJob[] }> {
  const [site, estimates, jobs] = await Promise.all([
    db.from('properties').select('*, customer:customers(*)').eq('id', id).maybeSingle(),
    loadEstimates(db, id), loadJobs(db, id),
  ])
  if (site.error) throw site.error
  if (!site.data) throw new Error(SITE_GONE)
  const { customer, ...row } = site.data
  if (!customer) throw new Error(CUSTOMER_GONE)
  return { site: row, customer, estimates, jobs }
}

// A customer or site added here. A retried Create meets its own id when the first try landed but its reply was lost:
// the fields are written again, since they may have been corrected in between. A clash with any other row is an error.
export async function insertLocal(db: Db, table: 'customers' | 'properties', row: { id: string } & Record<string, string>): Promise<void> {
  const { id, ...fields } = row
  const { error } = await db.from(table).insert(row as never)
  if (!error) return
  if (error.code !== '23505') throw new Error(error.message)
  const again = await db.from(table).update(fields as never).eq('id', id).select('id')
  if (again.error) throw new Error(again.error.message)
  if (!again.data.length) throw new Error(error.message)
}

// Read only and live from Jobber (app/api/jobber/history); nothing is stored. Office only: it shows totals.
export const jobberHistoryQuery = (by: { customerId: string } | { propertyId: string }) => ({
  queryKey: ['jobber_history', by],
  staleTime: 5 * 60_000,
  queryFn: async (): Promise<JobberHistoryItem[]> => {
    const q = 'customerId' in by ? `customer=${by.customerId}` : `site=${by.propertyId}`
    const res = await fetch(`/api/jobber/history?${q}`)
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
    return body.items
  },
})
