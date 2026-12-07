// Office only: tech code never imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { FieldJobData } from '@/lib/job-common'
import { fetchHoursUsed } from '@/lib/job-hours'
import { fetchAll } from '@/lib/paging'
import type { PinTone } from '@/lib/plans'
import { marginBp, type Money } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

export type JobRow = Database['public']['Tables']['jobs']['Row']
export type JobStatus = Database['public']['Enums']['job_status']
export const JOB_STATUSES: { id: JobStatus; label: string }[] = [
  { id: 'active', label: 'Active' }, { id: 'complete', label: 'Complete' }, { id: 'cancelled', label: 'Cancelled' },
]
const JOB_TONE: Record<JobStatus, PinTone> = { active: 'prog', complete: 'done', cancelled: 'todo' }
export const jobStatusTone = (s: JobStatus): PinTone => JOB_TONE[s] ?? 'todo'

export interface JobListRow extends JobRow { pm: { full_name: string } | null; openTasks: number } // tasks with status <> 'done'

// Newest first.
export const jobsQuery = {
  queryKey: ['jobs'] as ['jobs'],
  queryFn: async (): Promise<JobListRow[]> => {
    const db = createClient()
    const rows = await fetchAll((from, to) =>
      // The database counts each job's open tasks; reading every task row only to count them was the slow part.
      db.from('jobs').select('*, pm:profiles!jobs_pm_id_fkey(full_name), open_tasks:tasks(count)').neq('tasks.status', 'done')
        .order('created_at', { ascending: false }).order('id').range(from, to))
    return rows.map(({ open_tasks, ...job }) => ({ ...job, openTasks: open_tasks[0]?.count ?? 0 }))
  },
}

export const estimateJobKey = (estimateId: string) => ['estimate-job', estimateId] as const

// The estimate's live job (at most one: jobs_one_live_per_estimate), or null.
export async function fetchEstimateJob(db: SupabaseClient<Database>, estimateId: string): Promise<Pick<JobRow, 'id' | 'job_number' | 'phase_no' | 'status'> | null> {
  const { data, error } = await db.from('jobs').select('id, job_number, phase_no, status').eq('estimate_id', estimateId).neq('status', 'cancelled').maybeSingle()
  if (error) throw error
  return data
}

export const jobKey = (id: string) => ['job', id] as const
export const JOB_GONE = 'This job no longer exists'

export interface JobData {
  // estimate and baselineVersionNo: null for a job made from a site with no estimate. project: a phase job's.
  job: JobRow & { estimate: { id: string; estimate_number: number | null } | null; project: { title: string } | null; baselineVersionNo: number | null }
  baseline: Database['public']['Tables']['job_baseline']['Row'][]     // sort_order ascending
  materials: Database['public']['Tables']['job_materials']['Row'][]   // sort_order ascending
}

// Throws JOB_GONE when there is no such job.
export async function fetchJob(db: SupabaseClient<Database>, id: string): Promise<JobData> {
  const [job, baseline, materials] = await Promise.all([
    db.from('jobs').select('*, estimate:estimates!jobs_estimate_id_fkey(id, estimate_number), project:estimates!jobs_project_estimate_id_fkey(title), version:estimate_versions(version_no)').eq('id', id).maybeSingle(),
    db.from('job_baseline').select('*').eq('job_id', id).order('sort_order'), // one row per accepted section: far under a page
    fetchAll((from, to) => db.from('job_materials').select('*').eq('job_id', id).order('sort_order').order('id').range(from, to)),
  ])
  if (job.error) throw job.error
  if (baseline.error) throw baseline.error
  if (!job.data) throw new Error(JOB_GONE)
  const { version, ...row } = job.data
  return { job: { ...row, baselineVersionNo: version?.version_no ?? null }, baseline: baseline.data, materials }
}

// The supervisor's field job page: job_budget in place of job_baseline and the estimate joins, which a supervisor
// cannot read. Its own cache key, so it never shares an entry with fetchJob's shape. Throws JOB_GONE when there is
// no such job, or job_budget gives it no row (the job is no longer active).
export const fieldJobKey = (id: string) => ['field-job', id] as const

export async function fetchFieldJob(db: SupabaseClient<Database>, id: string): Promise<FieldJobData> {
  const [job, budget, materials, hours] = await Promise.all([
    db.from('jobs').select('*').eq('id', id).maybeSingle(),
    db.rpc('job_budget', { p_job_id: id }), // one row per accepted section: far under a page
    fetchAll((from, to) => db.from('job_materials').select('*').eq('job_id', id).order('sort_order').order('id').range(from, to)),
    fetchHoursUsed(db, [id]), // closed time only, hours only: no money
  ])
  if (job.error) throw job.error
  if (budget.error) throw budget.error
  const first = budget.data[0]
  if (!job.data || !first) throw new Error(JOB_GONE)
  return {
    job: {
      ...job.data, estimate: job.data.estimate_id ? { id: job.data.estimate_id, estimate_number: first.estimate_number } : null,
      project: first.project_title ? { title: first.project_title } : null, baselineVersionNo: first.version_no,
    },
    // a job with no baseline rows (or no estimate) comes back as one row with the section columns null
    budget: budget.data.filter((b) => b.section_id !== null),
    materials,
    hoursUsed: hours.map(({ section_id, hours }) => ({ section_id, hours })),
  }
}

export type JobEdit = { type: 'job.update'; patch: Partial<Pick<JobRow,
  'title' | 'status' | 'customer_name' | 'site_address' | 'site_contact' | 'details' | 'scope_of_work' | 'pm_id' | 'property_id' | 'setup_hidden' | 'service_billing'
  | 'gc_daily_logs'>> }

export function applyJobEdit(d: JobData, e: JobEdit): JobData {
  return { ...d, job: { ...d.job, ...e.patch } }
}

// A database refusal is thrown in its own words, with the original error as `cause`.
export async function saveJobEdit(db: SupabaseClient<Database>, jobId: string, e: JobEdit): Promise<void> {
  const { data, error } = await db.from('jobs').update(e.patch).eq('id', jobId).select('id')
  if (error) throw new Error(error.message, { cause: error })
  if (!data.length) throw new Error(JOB_GONE)
}

// Field mapping only: the margin comes from the pricing module.
export function baselineMoney(row: JobData['baseline'][number]): Money {
  const costCents = row.material_cost_cents + row.labour_cost_cents
  return {
    materialCostCents: row.material_cost_cents, labourCostCents: row.labour_cost_cents, labourHours: row.labour_hours,
    overheadCents: row.overhead_cents, materialSellCents: row.material_sell_cents, labourSellCents: row.labour_sell_cents,
    costCents, sellCents: row.sell_cents, marginBp: marginBp(row.sell_cents, costCents + row.overhead_cents),
    grossMarginBp: marginBp(row.sell_cents, costCents),
  }
}
