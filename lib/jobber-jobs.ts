// Office only: Jobber job totals and job details. Never import this from anything reachable from /my (the Tech Wall).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { fetchAll } from './paging'

export type JobberJobRow = Database['public']['Tables']['jobber_jobs']['Row']
export type JobberLineItemRow = Database['public']['Tables']['jobber_line_items']['Row']
export type JobberVisitRow = Database['public']['Tables']['jobber_visits']['Row']
export type JobberTimeEntryRow = Database['public']['Tables']['jobber_time_entries']['Row']
export type JobberExpenseRow = Database['public']['Tables']['jobber_expenses']['Row']
export type JobberNoteRow = Database['public']['Tables']['jobber_notes']['Row']

export type SiteJobberJob = Pick<JobberJobRow,
  'id' | 'jobber_id' | 'job_number' | 'title' | 'status' | 'total_cents' | 'start_at' | 'completed_at' | 'jobber_updated_at' | 'jobber_url' | 'details_partial'>
export const siteJobberJobsKey = (propertyId: string) => ['site-jobber-jobs', propertyId] as const
export const siteJobberHoursKey = (propertyId: string) => ['site-jobber-hours', propertyId] as const
export const jobberJobPageKey = (id: string) => ['jobber-job', id] as const
export const JOBBER_JOB_GONE = 'This Jobber job no longer exists'

export const fetchSiteJobberJobs = (db: SupabaseClient<Database>, propertyId: string): Promise<SiteJobberJob[]> =>
  fetchAll((from, to) => db.from('jobber_jobs').select('id, jobber_id, job_number, title, status, total_cents, start_at, completed_at, jobber_updated_at, jobber_url, details_partial')
    .eq('property_id', propertyId).order('job_number', { ascending: false }).order('jobber_id').range(from, to))

export type UnlinkedJobberJob = Pick<JobberJobRow, 'jobber_id' | 'job_number' | 'title' | 'status' | 'property_id'>

// The customer's imported Jobber jobs that no LVE job links to yet, newest number first. A job keeps its link for
// good (guard_job_update), cancelled included, so a linked one never comes back. A Jobber number an LVE job already
// holds can never be linked either (Jobber's 1..2299 overlap LVE's 1001+; the insert would be refused), so it is left out.
export async function fetchUnlinkedJobberJobs(db: SupabaseClient<Database>, customerId: string): Promise<UnlinkedJobberJob[]> {
  const jobs = await fetchAll<UnlinkedJobberJob>((from, to) => db.from('jobber_jobs').select('jobber_id, job_number, title, status, property_id, jobs(id)')
    .eq('customer_id', customerId).is('jobs', null).order('job_number', { ascending: false }).order('jobber_id').range(from, to))
  const used = new Set<number>()
  // 100 numbers at a time: they all go in the URL
  for (let i = 0; i < jobs.length; i += 100) {
    const { data, error } = await db.from('jobs').select('job_number').in('job_number', jobs.slice(i, i + 100).map((j) => j.job_number))
    if (error) throw error
    data.forEach((r) => used.add(r.job_number))
  }
  return jobs.filter((j) => !used.has(j.job_number))
}

// That site's jobs first, each group newest number first (the order they arrive in).
export const siteJobsFirst = <J extends { property_id: string | null }>(jobs: J[], propertyId: string | null | undefined): J[] =>
  propertyId ? [...jobs.filter((j) => j.property_id === propertyId), ...jobs.filter((j) => j.property_id !== propertyId)] : jobs

export const jobberJobOption = (j: Pick<UnlinkedJobberJob, 'job_number' | 'title' | 'status'>) =>
  `#${j.job_number} ${j.title}${j.status ? ` (${j.status})` : ''}`

// Format a duration in minutes as hours (e.g. 450 -> "7.5 h", 60 -> "1 h").
export function formatHours(minutes: number): string {
  return `${Number((minutes / 60).toFixed(1))} h`
}

export interface TechTimeGroup {
  name: string
  minutes: number
  entries: JobberTimeEntryRow[]
}

// Group time sheet entries by tech name, summed in minutes and sorted by minutes descending.
export function groupTimeByTech(entries: JobberTimeEntryRow[]): TechTimeGroup[] {
  const byName = new Map<string, TechTimeGroup>()
  for (const e of entries) {
    const name = e.user_name.trim() || 'Unknown'
    const g = byName.get(name) ?? { name, minutes: 0, entries: [] }
    g.minutes += e.duration_minutes ?? 0
    g.entries.push(e)
    byName.set(name, g)
  }
  return [...byName.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name))
}

// Total tracked minutes per Jobber job (by jobber_id). Jobs with no timed entries are omitted from the map.
export async function jobHoursByJob(db: SupabaseClient<Database>, jobberIds: string[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>()
  const unique = [...new Set(jobberIds.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const rows = await fetchAll((from, to) =>
      db.from('jobber_time_entries')
        .select('id, jobber_job_id, duration_minutes')
        .in('jobber_job_id', chunk)
        .order('id')
        .range(from, to),
    )
    for (const r of rows) {
      if (r.duration_minutes === null) continue
      totals.set(r.jobber_job_id, (totals.get(r.jobber_job_id) ?? 0) + r.duration_minutes)
    }
  }
  return totals
}

export interface JobberJobPageData {
  job: JobberJobRow
  customer: { id: string; name: string; company_name: string }
  site: { id: string; street1: string; street2: string; city: string; province: string; postal_code: string; name: string } | null
  lineItems: JobberLineItemRow[]
  visits: JobberVisitRow[]
  timeEntries: JobberTimeEntryRow[]
  expenses: JobberExpenseRow[]
  notes: JobberNoteRow[]
}

export async function fetchJobberJobPage(db: SupabaseClient<Database>, jobberJobRowId: string): Promise<JobberJobPageData> {
  const head = await db
    .from('jobber_jobs')
    .select('*, customer:customers(id, name, company_name), property:properties(id, street1, street2, city, province, postal_code, name)')
    .eq('id', jobberJobRowId)
    .maybeSingle()
  if (head.error) throw head.error
  if (!head.data) throw new Error(JOBBER_JOB_GONE)
  const { customer, property, ...job } = head.data
  if (!customer) throw new Error(JOBBER_JOB_GONE)

  const [lineItems, visits, timeEntries, expenses, notes] = await Promise.all([
    fetchAll<JobberLineItemRow>((from, to) =>
      db.from('jobber_line_items').select('*').eq('jobber_job_id', job.jobber_id).order('sort_order').order('id').range(from, to)),
    fetchAll<JobberVisitRow>((from, to) =>
      db.from('jobber_visits').select('*').eq('jobber_job_id', job.jobber_id).order('start_at', { ascending: false, nullsFirst: false }).order('id').range(from, to)),
    fetchAll<JobberTimeEntryRow>((from, to) =>
      db.from('jobber_time_entries').select('*').eq('jobber_job_id', job.jobber_id).order('start_at', { ascending: false, nullsFirst: false }).order('id').range(from, to)),
    fetchAll<JobberExpenseRow>((from, to) =>
      db.from('jobber_expenses').select('*').eq('jobber_job_id', job.jobber_id).order('expense_date', { ascending: false, nullsFirst: false }).order('id').range(from, to)),
    fetchAll<JobberNoteRow>((from, to) =>
      db.from('jobber_notes').select('*').eq('jobber_job_id', job.jobber_id).order('created_at', { ascending: false }).order('id').range(from, to)),
  ])

  return { job, customer, site: property ?? null, lineItems, visits, timeEntries, expenses, notes }
}
