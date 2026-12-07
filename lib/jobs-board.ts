// Office only: the Jobs list's progress, next visit, problems, contract and health for every active job.
// Money: never import this from a crew screen.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { bidSections, fetchJobCosts, fetchWipTasks, type JobCost, type WipTask } from '@/lib/job-costing'
import { jobHealth, jobPct, systemOf, type JobHealth, type System } from '@/lib/job-overview'
import { taskFraction } from '@/lib/hub'
import { fetchAll } from '@/lib/paging'

// Under 'jobs', so every invalidate of the jobs list refreshes it.
export const jobsBoardKey = ['jobs', 'board'] as const

type Visit = { job_id: string; starts_at: string; job_schedule_assignees: { user_id: string }[] }
type Milestone = { job_id: string; title: string; reached_on: string | null; sort_order: number; created_at: string }

export interface BoardInput {
  costs: Map<string, JobCost>
  tasks: WipTask[]
  visits: Visit[]
  problems: { job_id: string }[]
  milestones: Milestone[]
}

export async function fetchJobsBoard(db: SupabaseClient<Database>, now: Date): Promise<BoardInput> {
  const { data: active, error } = await db.from('jobs').select('id').eq('status', 'active')
  if (error) throw new Error(error.message, { cause: error })
  const [costs, tasks, visits, problems, milestones] = await Promise.all([
    fetchJobCosts(db, active.map((j) => j.id)),
    fetchWipTasks(db),
    fetchAll((from, to) => db.from('job_schedules').select('job_id, starts_at, job_schedule_assignees(user_id), job:jobs!inner(status)')
      .eq('job.status', 'active').neq('status', 'cancelled').gt('ends_at', now.toISOString()).order('starts_at').order('id').range(from, to)),
    fetchAll((from, to) => db.from('roadblocks').select('job_id, job:jobs!inner(status)').eq('job.status', 'active')
      .eq('kind', 'problem').eq('status', 'open').order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_milestones').select('job_id, title, reached_on, sort_order, created_at, job:jobs!inner(status)')
      .eq('job.status', 'active').order('id').range(from, to)),
  ])
  return { costs, tasks, visits, problems, milestones }
}

export interface BoardRow {
  pct: number | null
  phase: string | null
  nextVisit: { at: string; crew: string[] } | null
  problems: number
  valueCents: number
  usedHours: number
  bidHours: number
  earnedHours: number
  health: JobHealth | null
  systems: Set<System>
  sectionPct: { name: string; pct: number; blocked: boolean }[]
}

// "Ana R." from "Ana Ruiz".
export function shortName(full: string): string {
  const [first, ...rest] = full.trim().split(/\s+/)
  const last = rest.at(-1)
  return last ? `${first} ${last[0].toUpperCase()}.` : first || 'Unnamed'
}

export function boardRows(input: BoardInput, profiles: { id: string; full_name: string }[]): Map<string, BoardRow> {
  const nameOf = new Map(profiles.map((p) => [p.id, shortName(p.full_name)]))
  const out = new Map<string, BoardRow>()
  for (const [jobId, cost] of input.costs) {
    const tasks = input.tasks.filter((t) => t.job_id === jobId)
    const sections = bidSections(cost)
    const pct = jobPct(tasks, sections)
    const phase = input.milestones.filter((m) => m.job_id === jobId && !m.reached_on)
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))[0]?.title ?? null
    const visit = input.visits.filter((v) => v.job_id === jobId).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0]
    const problems = input.problems.filter((p) => p.job_id === jobId).length
    const systems = new Set(cost.sections.filter((s) => s.sectionId !== null).map((s) => systemOf(s.name)).filter((s): s is System => !!s))
    out.set(jobId, {
      pct, phase, problems, systems,
      nextVisit: visit ? { at: visit.starts_at, crew: visit.job_schedule_assignees.map((a) => nameOf.get(a.user_id) ?? '…') } : null,
      valueCents: cost.valueCents, usedHours: cost.actual.hours, bidHours: cost.bid.hours, earnedHours: (pct ?? 0) * cost.bid.hours,
      health: jobHealth({ cost, pct, openProblems: problems, nextVisitAt: visit?.starts_at ?? null }),
      sectionPct: cost.sections.filter((s) => s.sectionId !== null).map((s) => {
        const own = tasks.filter((t) => t.section_id === s.sectionId)
        return { name: s.name, pct: own.length ? own.reduce((a, t) => a + taskFraction(t), 0) / own.length : 0, blocked: own.some((t) => t.status === 'blocked') }
      }),
    })
  }
  return out
}

// At risk on the list: At risk or Watch.
export const atRisk = (r: BoardRow | undefined) => r?.health?.tone === 'block' || r?.health?.tone === 'prog'
