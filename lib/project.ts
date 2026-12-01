// Office only: a project (main estimate) and its phase estimates. Tech code never imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { EstimateData } from '@/lib/estimate-data'
import type { HubTask } from '@/lib/hub'
import { baselineMoney, type JobStatus } from '@/lib/jobs'
import { countsInValue, type EstimateStatus } from '@/lib/pipeline'
import { sumMoney, type Money } from '@/lib/pricing'
import type { ProposalSnapshot } from '@/lib/proposal'

export interface PhaseRow {
  id: string; phase_no: number; title: string; estimate_number: number | null; status: EstimateStatus; value_cents: number
  job: { id: string; job_number: number; phase_no: number | null; status: JobStatus } | null   // the phase's live job
}
export interface ProjectData {
  project: EstimateData['estimate']; phases: PhaseRow[]
  jobNumber: number | null      // from any job of the project, cancelled included
  sentPhaseNos: number[] | null // the phases in the link of the project's current version; null when it has not been sent
}

export const PROJECT_GONE = 'This project no longer exists'
export const projectKey = (id: string) => ['project', id] as const

export async function fetchProject(db: SupabaseClient<Database>, id: string): Promise<ProjectData> {
  const [project, phases, job] = await Promise.all([
    db.from('estimates').select('*, customer:customers(name, company_name), property:properties(*)').eq('id', id).eq('is_project', true).maybeSingle(),
    // At most 999 phases: under one page.
    db.from('estimates').select('id, phase_no, title, estimate_number, status, value_cents, jobs!jobs_estimate_id_fkey(id, job_number, phase_no, status)')
      .eq('parent_estimate_id', id).order('phase_no'),
    db.from('jobs').select('job_number').eq('project_estimate_id', id).limit(1).maybeSingle(),
  ])
  if (project.error) throw project.error
  if (phases.error) throw phases.error
  if (job.error) throw job.error
  if (!project.data) throw new Error(PROJECT_GONE)
  const sent = await db.from('proposals').select('sent_at, snapshot').eq('version_id', project.data.current_version_id ?? '').maybeSingle()
  if (sent.error) throw sent.error
  const snapshot = sent.data?.sent_at ? (sent.data.snapshot as unknown as ProposalSnapshot | null) : null
  return {
    project: project.data,
    phases: phases.data.map(({ jobs, ...p }) => ({ ...p, phase_no: p.phase_no!, job: jobs.find((j) => j.status !== 'cancelled') ?? null })),
    jobNumber: job.data?.job_number ?? null,
    sentPhaseNos: sent.data?.sent_at ? (snapshot?.phases ?? []).map((p) => p.phaseNo) : null,
  }
}

export const isOpen = (s: EstimateStatus) => s === 'draft' || s === 'sent' || s === 'viewed'

// The phases open now that the customer's link does not show; [] when there is no live link.
export const phasesNotInLink = (sentPhaseNos: number[] | null, phases: Pick<PhaseRow, 'phase_no' | 'status'>[]): number[] =>
  sentPhaseNos ? phases.filter((p) => isOpen(p.status) && !sentPhaseNos.includes(p.phase_no)).map((p) => p.phase_no) : []

// valueCents = wonCents + openCents: the phases where countsInValue; declined and expired phases count in `total` only.
export function projectTotals(phases: Pick<PhaseRow, 'status' | 'value_cents'>[]) {
  const t = { valueCents: 0, wonCents: 0, openCents: 0, accepted: 0, open: 0, total: phases.length }
  for (const p of phases) {
    if (!countsInValue(p.status)) continue
    t.valueCents += p.value_cents
    if (p.status === 'accepted') { t.wonCents += p.value_cents; t.accepted++ } else { t.openCents += p.value_cents; t.open++ }
  }
  return t
}

export const phaseLabel = (p: { phase_no: number; estimate_number: number | null }) => `Phase ${p.phase_no} · E-${p.estimate_number}`

// The project's phase jobs with their frozen budgets (job_baseline: office only).
export interface ProjectJob { id: string; job_number: number; phase_no: number; title: string; status: JobStatus; openTasks: number; money: Money
  progress: Pick<HubTask, 'status' | 'progress_done' | 'progress_total'>[] }   // for percentComplete
export const projectJobsKey = (id: string) => ['project-jobs', id] as const

// Every job of the project, cancelled included, by phase then age. At most a few per phase: under one page.
export async function fetchProjectJobs(db: SupabaseClient<Database>, projectEstimateId: string): Promise<ProjectJob[]> {
  const { data, error } = await db.from('jobs').select('id, job_number, phase_no, title, status, tasks(status, progress_done, progress_total), job_baseline(*)')
    .eq('project_estimate_id', projectEstimateId).order('phase_no').order('created_at')
  if (error) throw error
  return data.map(({ tasks, job_baseline, ...j }) => ({
    ...j, phase_no: j.phase_no!, openTasks: tasks.filter((t) => t.status !== 'done').length, money: sumMoney(job_baseline.map(baselineMoney)), progress: tasks,
  }))
}

// total: the live jobs only; a cancelled job's budget is no longer the project's.
export function projectJobRollup(jobs: ProjectJob[]): { live: ProjectJob[]; cancelled: ProjectJob[]; total: Money } {
  const live = jobs.filter((j) => j.status !== 'cancelled')
  return { live, cancelled: jobs.filter((j) => j.status === 'cancelled'), total: sumMoney(live.map((j) => j.money)) }
}
