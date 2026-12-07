// Project hub rules: percent complete, milestones, visits linked to tasks. Crew-safe: no money, pricing or cost imports.
import type { SupabaseClient } from '@supabase/supabase-js'
import { PHOENIX } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import type { ScheduleRow } from '@/lib/schedule'

type TaskRow = Database['public']['Tables']['tasks']['Row']
export type MilestoneRow = Database['public']['Tables']['job_milestones']['Row']
export type HubTask = Pick<TaskRow, 'id' | 'title' | 'status' | 'progress_done' | 'progress_total' | 'progress_unit' | 'milestone_id' | 'sort_order' | 'section_id'>
export type HubVisit = Pick<ScheduleRow, 'id' | 'starts_at' | 'ends_at' | 'status'>
export type HubLink = { task_id: string; schedule_id: string }

export function taskFraction(t: Pick<HubTask, 'status' | 'progress_done' | 'progress_total'>): number {
  if (t.status === 'done' || t.status === 'review') return 1
  return t.progress_total && t.progress_total > 0 ? Math.min(t.progress_done / t.progress_total, 1) : 0
}

// ponytail: equal weight per task; WIP on /costs weights by bid hours
export function percentComplete(tasks: Pick<HubTask, 'status' | 'progress_done' | 'progress_total'>[]) {
  const done = tasks.filter((t) => t.status === 'done').length
  const review = tasks.filter((t) => t.status === 'review').length
  const sum = tasks.reduce((s, t) => s + taskFraction(t), 0)
  // the epsilon keeps a float like 28.999… from reading one point low; it never lifts 99.6 to 100
  const percent = tasks.length ? Math.floor((100 * sum) / tasks.length + 1e-9) : null
  return { percent, done, review, total: tasks.length }
}

export interface MilestoneView {
  id: string
  title: string
  due_date: string | null
  reached_on: string | null
  sort_order: number
  overdue: boolean
  percent: number | null
  tasks: HubTask[]
}

const byOrder = (a: HubTask, b: HubTask) => a.sort_order - b.sort_order

// `today` is the reader's YYYY-MM-DD (the office and crews are in Phoenix). A task whose milestone is gone sits under `none`.
export function milestoneViews(milestones: MilestoneRow[], tasks: HubTask[], today: string): { milestones: MilestoneView[]; none: HubTask[] } {
  const ordered = [...milestones].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
  const ids = new Set(ordered.map((m) => m.id))
  const views = ordered.map((m): MilestoneView => {
    const own = tasks.filter((t) => t.milestone_id === m.id).sort(byOrder)
    return {
      id: m.id, title: m.title, due_date: m.due_date, reached_on: m.reached_on, sort_order: m.sort_order,
      overdue: !m.reached_on && !!m.due_date && m.due_date < today,
      percent: percentComplete(own).percent, tasks: own,
    }
  })
  return { milestones: views, none: tasks.filter((t) => !t.milestone_id || !ids.has(t.milestone_id)).sort(byOrder) }
}

const upcoming = (v: HubVisit, now: Date) => v.status !== 'cancelled' && new Date(v.ends_at) > now

// Task id → starts_at of its earliest visit that has not ended and is not cancelled.
export function nextVisitByTask(links: HubLink[], visits: HubVisit[], now: Date): Map<string, string> {
  const byId = new Map(visits.filter((v) => upcoming(v, now)).map((v) => [v.id, v.starts_at]))
  const next = new Map<string, string>()
  for (const l of links) {
    const at = byId.get(l.schedule_id)
    if (at && (!next.has(l.task_id) || new Date(at) < new Date(next.get(l.task_id)!))) next.set(l.task_id, at)
  }
  return next
}

export function nextJobVisit(visits: HubVisit[], now: Date): HubVisit | null {
  return visits.filter((v) => upcoming(v, now)).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null
}

export const unscheduled = (tasks: HubTask[], next: Map<string, string>) =>
  tasks.filter((t) => t.status !== 'done' && t.status !== 'review' && !next.has(t.id)).sort(byOrder)

export const nextMilestone = (views: MilestoneView[]) => views.find((v) => !v.reached_on) ?? null

// Under the job's key, so whatever refreshes the job refreshes the hub too.
export const jobHubKey = (jobId: string) => ['job', jobId, 'hub'] as const

export async function fetchJobHub(db: SupabaseClient<Database>, jobId: string) {
  const [tasks, milestones, links, visits] = await Promise.all([
    db.from('tasks').select('id, title, status, progress_done, progress_total, progress_unit, milestone_id, sort_order, section_id').eq('job_id', jobId),
    db.from('job_milestones').select('*').eq('job_id', jobId),
    db.from('job_schedule_tasks').select('task_id, schedule_id').eq('job_id', jobId),
    db.from('job_schedules').select('id, starts_at, ends_at, status').eq('job_id', jobId),
  ])
  for (const r of [tasks, milestones, links, visits]) if (r.error) throw new Error(r.error.message, { cause: r.error })
  return { tasks: tasks.data ?? [], milestones: milestones.data ?? [], links: links.data ?? [], visits: visits.data ?? [] }
}
export type JobHub = Awaited<ReturnType<typeof fetchJobHub>>

// Row-level security turns a write it refuses into zero rows, so an empty answer is an error too.
function checked(res: { data: unknown[] | null; error: { message: string } | null }, refused: string) {
  if (res.error) throw new Error(res.error.message, { cause: res.error })
  if (!res.data?.length) throw new Error(refused)
}

export type MilestoneInput = Pick<MilestoneRow, 'job_id' | 'title'> & Partial<Pick<MilestoneRow, 'id' | 'due_date' | 'reached_on' | 'sort_order'>>

export async function saveMilestone(db: SupabaseClient<Database>, m: MilestoneInput): Promise<void> {
  const { id, ...row } = { ...m, title: m.title.trim() }
  checked(id ? await db.from('job_milestones').update(row).eq('id', id).select('id') : await db.from('job_milestones').insert(row).select('id'),
    'This milestone could not be saved')
}

export async function deleteMilestone(db: SupabaseClient<Database>, id: string): Promise<void> {
  checked(await db.from('job_milestones').delete().eq('id', id).select('id'), 'This milestone could not be deleted')
}

export async function setTaskMilestone(db: SupabaseClient<Database>, taskId: string, milestoneId: string | null): Promise<void> {
  checked(await db.from('tasks').update({ milestone_id: milestoneId }).eq('id', taskId).select('id'), 'This task could not be moved')
}

// "Thu Dec 4" for a YYYY-MM-DD; "Tue Dec 2, 7:00 AM" for a visit's start, on the reader's clock.
export const dayText = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
}
export const visitText = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: PHOENIX, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(',', '')
