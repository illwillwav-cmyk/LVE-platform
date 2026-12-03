// Smart Gantt (spec 2026-12-01 §2): planned, actual and projected bars per milestone, derived from visits, tasks,
// task progress and time entries. Pure and crew-safe: hours only, no money. Every day is an Arizona day (YYYY-MM-DD).
import type { SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, phoenixDay } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { percentComplete, taskFraction, type HubLink, type HubTask, type HubVisit, type MilestoneRow } from '@/lib/hub'
import { fetchAll } from '@/lib/paging'

export type GanttTask = HubTask & { section_id: string | null }
export type GanttMilestone = Pick<MilestoneRow, 'id' | 'title' | 'sort_order' | 'created_at' | 'due_date' | 'reached_on' | 'target_start' | 'target_end'>
export type GanttEntry = { task_id: string | null; started_at: string; ended_at: string | null }
export type SectionHours = { section_id: string | null; labour_hours: number }

export interface GanttInput {
  today: string
  milestones: GanttMilestone[]
  tasks: GanttTask[]
  sectionHours: SectionHours[]   // job_budget rows: bid hours per section
  links: HubLink[]
  visits: HubVisit[]
  entries: GanttEntry[]          // the job's time entries; open ones are ignored
}

// none: no check-out yet. stalled: check-outs, but none in the last 5 working days. done: nothing left.
export type Projection =
  | { kind: 'none' } | { kind: 'stalled' } | { kind: 'done' } | { kind: 'no-hours' }
  | { kind: 'projected'; end: string; lateDays: number }

export interface GanttTaskRow { id: string; title: string; percent: number; plannedStart: string | null; plannedEnd: string | null; actualDays: string[] }
export interface GanttBar {
  id: string; title: string
  plannedStart: string; plannedEnd: string; target: string
  actualDays: string[]; percent: number | null
  bidHours: number; remainingHours: number
  projection: Projection
  tasks: GanttTaskRow[]
}
export interface GanttJob {
  plannedStart: string; plannedEnd: string; target: string
  actualStart: string | null; actualEnd: string | null; percent: number | null
  bidHours: number; remainingHours: number; dailyHours: number | null
  projection: Projection
}

export const RATE_DAYS = 5
const HOURS_PER_DAY = 8

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
export const isWeekend = (day: string) => weekday(day) === 0 || weekday(day) === 6
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const nextWorkday = (day: string) => { let d = addCalendarDays(day, 1); while (isWeekend(d)) d = addCalendarDays(d, 1); return d }
const prevWorkday = (day: string) => { let d = addCalendarDays(day, -1); while (isWeekend(d)) d = addCalendarDays(d, -1); return d }
const firstWorkday = (day: string) => (isWeekend(day) ? nextWorkday(day) : day)
// The nth working day counting `start` (a working day) as the first.
const nthWorkday = (start: string, n: number) => { let d = start; for (let i = 1; i < n; i++) d = nextWorkday(d); return d }
const minDay = (days: (string | null | undefined)[]) => days.filter((d): d is string => !!d).sort()[0] ?? null
const maxDay = (days: (string | null | undefined)[]) => days.filter((d): d is string => !!d).sort().at(-1) ?? null

function hoursByDay(entries: GanttEntry[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of entries) {
    if (!e.ended_at) continue
    const day = phoenixDay(new Date(e.started_at))
    out.set(day, (out.get(day) ?? 0) + Math.max(0, Date.parse(e.ended_at) - Date.parse(e.started_at)) / 3_600_000)
  }
  return out
}

// The crew's hours per working day on this job over the last 5 working Arizona days (today counts once it has hours),
// never reaching back before the first check-out, so two days of history are averaged over two days.
// Weekend hours count; weekend days don't. null = no check-out yet.
export function dailyHours(entries: GanttEntry[], today: string): number | null {
  const byDay = hoursByDay(entries)
  const first = minDay([...byDay.keys()])
  if (!first) return null
  const end = !isWeekend(today) && byDay.has(today) ? today : prevWorkday(today)
  let start = end
  let days = 1
  while (days < RATE_DAYS && prevWorkday(start) >= first) { start = prevWorkday(start); days++ }
  if (start < first) start = first   // the first check-out was on a weekend after `end`'s week began
  let hours = 0
  for (const [day, h] of byDay) if (day >= start && day <= today) hours += h
  return hours / days
}

// Bid hours per task: a section's hours split evenly over its tasks; hours of sections with no task go to the tasks
// that have no section, else stay on the job (`loose`).
export function taskHours(tasks: GanttTask[], sectionHours: SectionHours[]): { perTask: Map<string, number>; loose: number } {
  const bySection = new Map<string, number>()
  for (const r of sectionHours) if (r.section_id) bySection.set(r.section_id, (bySection.get(r.section_id) ?? 0) + Number(r.labour_hours))
  const perTask = new Map<string, number>(tasks.map((t) => [t.id, 0]))
  let loose = 0
  for (const [section, hours] of bySection) {
    const own = tasks.filter((t) => t.section_id === section)
    if (own.length) for (const t of own) perTask.set(t.id, hours / own.length)
    else loose += hours
  }
  const noSection = tasks.filter((t) => !t.section_id)
  if (loose && noSection.length) { for (const t of noSection) perTask.set(t.id, loose / noSection.length); loose = 0 }
  return { perTask, loose }
}

// Where the remaining work starts: today if it's a working day with no hours yet, else the next working day.
function workStart(today: string, entries: GanttEntry[]) {
  return isWeekend(today) || hoursByDay(entries).has(today) ? nextWorkday(today) : today
}

function project(remaining: number, rate: number | null, start: string, target: string, hasHistory: boolean): Projection {
  if (remaining <= 1e-9) return { kind: 'done' }
  if (!hasHistory) return { kind: 'none' }
  if (!rate) return { kind: 'stalled' }
  const end = nthWorkday(start, Math.max(1, Math.ceil(remaining / rate - 1e-9)))
  return { kind: 'projected', end, lateDays: Math.max(0, daysBetween(target, end)) }
}

export function buildGantt(input: GanttInput): { bars: GanttBar[]; job: GanttJob } {
  const { today, tasks, links, entries } = input
  const milestones = [...input.milestones].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
  const { perTask, loose } = taskHours(tasks, input.sectionHours)
  const visits = new Map(input.visits.filter((v) => v.status !== 'cancelled').map((v) => [v.id, v]))
  const visitsOf = (taskIds: Set<string>) =>
    [...new Set(links.filter((l) => taskIds.has(l.task_id)).map((l) => l.schedule_id))].map((id) => visits.get(id)).filter((v) => !!v)
  const daysOf = (taskIds: Set<string>) =>
    [...new Set(entries.filter((e) => e.ended_at && e.task_id && taskIds.has(e.task_id)).map((e) => phoenixDay(new Date(e.started_at))))].sort()
  const visitWindow = (vs: HubVisit[]) => ({
    start: minDay(vs.map((v) => phoenixDay(new Date(v.starts_at)))), end: maxDay(vs.map((v) => phoenixDay(new Date(v.ends_at)))),
  })
  const hoursOf = (ts: GanttTask[]) => ts.reduce((s, t) => s + (perTask.get(t.id) ?? 0), 0)
  const remainingOf = (ts: GanttTask[]) => ts.reduce((s, t) => s + (perTask.get(t.id) ?? 0) * (1 - taskFraction(t)), 0)
  const bidHours = hoursOf(tasks) + loose

  // The job's window: its first visit or check-out to its last visit or milestone date; with none, the bid hours
  // at one tech's day. shortcut: 8 h a day for one tech when nothing says otherwise; upgrade if crews size jobs.
  const allVisits = visitWindow([...visits.values()])
  const workedDays = [...hoursByDay(entries).keys()].sort()
  const jobStart = firstWorkday(minDay([allVisits.start, workedDays[0], ...milestones.map((m) => m.target_start)]) ?? today)
  const byHours = nthWorkday(jobStart, Math.max(1, Math.ceil(bidHours / HOURS_PER_DAY)))
  const jobEnd = maxDay([allVisits.end, byHours, ...milestones.flatMap((m) => [m.target_end, m.due_date])])!

  // Milestones without visits share the job's working days in order, in proportion to their bid hours (equal if none).
  const span: string[] = []
  for (let d = jobStart; d <= jobEnd; d = nextWorkday(d)) span.push(d)
  const groups = milestones.map((m) => tasks.filter((t) => t.milestone_id === m.id))
  const weights = groups.map((g) => hoursOf(g))
  const weightSum = weights.reduce((a, b) => a + b, 0)
  const share = (i: number) => (weightSum ? weights[i] / weightSum : 1 / milestones.length)
  let used = 0

  const rate = dailyHours(entries, today)
  const hasHistory = rate !== null
  const start = workStart(today, entries)
  let cumulative = 0

  const bars = milestones.map((m, i): GanttBar => {
    const own = groups[i]
    const ids = new Set(own.map((t) => t.id))
    const from = Math.min(span.length - 1, Math.round(used * span.length))
    used += share(i)
    const to = Math.max(from, Math.min(span.length - 1, Math.round(used * span.length) - 1))
    const vw = visitWindow(visitsOf(ids))
    const plannedStart = m.target_start ?? vw.start ?? span[from]
    const plannedEnd = maxDay([plannedStart, m.target_end ?? vw.end ?? span[to]])!
    const target = m.target_end ?? m.due_date ?? plannedEnd
    const remaining = m.reached_on ? 0 : remainingOf(own)
    cumulative += remaining   // milestones run one after another at the crew's pace
    return {
      id: m.id, title: m.title, plannedStart, plannedEnd, target,
      actualDays: daysOf(ids), percent: percentComplete(own).percent,
      bidHours: hoursOf(own), remainingHours: remaining,
      projection: remaining <= 1e-9 ? { kind: 'done' } : project(cumulative, rate, start, target, hasHistory),
      tasks: own.sort((a, b) => a.sort_order - b.sort_order).map((t) => {
        const w = visitWindow(visitsOf(new Set([t.id])))
        return { id: t.id, title: t.title, percent: Math.floor(100 * taskFraction(t) + 1e-9), plannedStart: w.start, plannedEnd: w.end, actualDays: daysOf(new Set([t.id])) }
      }),
    }
  })

  const ids = new Set(milestones.map((m) => m.id))
  const remainingHours = bars.reduce((s, b) => s + b.remainingHours, 0) + remainingOf(tasks.filter((t) => !t.milestone_id || !ids.has(t.milestone_id))) + loose
  const target = maxDay(bars.map((b) => b.target)) ?? jobEnd
  const job: GanttJob = {
    plannedStart: minDay([jobStart, ...bars.map((b) => b.plannedStart)])!, plannedEnd: maxDay([jobEnd, ...bars.map((b) => b.plannedEnd)])!, target,
    actualStart: workedDays[0] ?? null, actualEnd: workedDays.at(-1) ?? null, percent: percentComplete(tasks).percent,
    bidHours, remainingHours, dailyHours: rate,
    projection: !bidHours ? { kind: 'no-hours' } : project(remainingHours, rate, start, target, hasHistory),
  }
  return { bars, job }
}

// Latest first: most days late, then the furthest projected finish; jobs with no projection after those.
export function lateness(p: Projection): number {
  return p.kind === 'projected' ? p.lateDays : p.kind === 'stalled' ? -0.5 : -1
}
export const byLateness = <T extends { job: GanttJob }>(a: T, b: T) =>
  lateness(b.job.projection) - lateness(a.job.projection) ||
  (b.job.projection.kind === 'projected' && a.job.projection.kind === 'projected' ? b.job.projection.end.localeCompare(a.job.projection.end) : 0)

export function projectionText(p: Projection): string {
  switch (p.kind) {
    case 'none': return 'Projected after the first check-out'
    case 'stalled': return 'No check-outs in the last 5 working days'
    case 'done': return 'Done'
    case 'no-hours': return 'No bid hours to project from'
    case 'projected': return p.lateDays ? `${p.lateDays} ${p.lateDays === 1 ? 'day' : 'days'} late` : 'On track'
  }
}

// ---- reads (office and supervisors; RLS keeps techs out of milestones, links and job_budget) ----

type Db = SupabaseClient<Database>
const ok = <T>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message, { cause: r.error })
  return r.data as T
}

export const jobGanttKey = (jobId: string) => ['job', jobId, 'gantt'] as const
export const allJobsGanttKey = ['schedule', 'gantt'] as const

export async function fetchJobGantt(db: Db, jobId: string): Promise<Omit<GanttInput, 'today'>> {
  const [tasks, milestones, links, visits, budget, entries] = await Promise.all([
    fetchAll((from, to) => db.from('tasks').select('id, job_id, title, status, progress_done, progress_total, progress_unit, milestone_id, sort_order, section_id').eq('job_id', jobId).order('id').range(from, to)),
    db.from('job_milestones').select('id, job_id, title, sort_order, created_at, due_date, reached_on, target_start, target_end').eq('job_id', jobId).then(ok),
    fetchAll((from, to) => db.from('job_schedule_tasks').select('task_id, schedule_id').eq('job_id', jobId).order('schedule_id').order('task_id').range(from, to)),
    fetchAll((from, to) => db.from('job_schedules').select('id, starts_at, ends_at, status').eq('job_id', jobId).order('id').range(from, to)),
    db.rpc('job_budget', { p_job_id: jobId }).then(ok),
    fetchAll((from, to) => db.from('time_entries').select('task_id, started_at, ended_at').eq('job_id', jobId).not('ended_at', 'is', null).order('id').range(from, to)),
  ])
  return { tasks, milestones: milestones ?? [], links, visits, sectionHours: budget ?? [], entries }
}

export interface JobGanttRow { id: string; job_number: number; phase_no: number | null; title: string; customer_name: string; job: GanttJob }

// One row per active job. shortcut: reads every task, visit and check-out of the active jobs into the browser;
// move to a database function if active jobs reach the thousands.
export async function fetchAllJobsGantt(db: Db, today: string): Promise<JobGanttRow[]> {
  const [jobs, tasks, milestones, visits, budget, entries] = await Promise.all([
    db.from('jobs').select('id, job_number, phase_no, title, customer_name').eq('status', 'active').then(ok),
    fetchAll((from, to) => db.from('tasks').select('id, job_id, title, status, progress_done, progress_total, progress_unit, milestone_id, sort_order, section_id, j:jobs!inner(status)').eq('j.status', 'active').order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_milestones').select('id, job_id, title, sort_order, created_at, due_date, reached_on, target_start, target_end, j:jobs!inner(status)').eq('j.status', 'active').order('id').range(from, to)),
    // visits carry their task links (job_schedule_tasks has no key straight to jobs to filter on)
    fetchAll((from, to) => db.from('job_schedules').select('id, job_id, starts_at, ends_at, status, job_schedule_tasks(task_id), j:jobs!inner(status)').eq('j.status', 'active').order('id').range(from, to)),
    fetchAll((from, to) => db.rpc('job_budget').order('job_id').order('section_id').range(from, to)),
    fetchAll((from, to) => db.from('time_entries').select('job_id, task_id, started_at, ended_at, j:jobs!inner(status)').eq('j.status', 'active').not('ended_at', 'is', null).order('id').range(from, to)),
  ])
  const of = <T extends { job_id: string }>(rows: T[], id: string) => rows.filter((r) => r.job_id === id)
  const links = visits.flatMap((v) => v.job_schedule_tasks.map((l) => ({ job_id: v.job_id, task_id: l.task_id, schedule_id: v.id })))
  return (jobs ?? []).map((j) => ({
    ...j,
    job: buildGantt({
      today, tasks: of(tasks, j.id), milestones: of(milestones, j.id), links: of(links, j.id), visits: of(visits, j.id),
      sectionHours: of(budget, j.id), entries: of(entries, j.id),
    }).job,
  })).sort(byLateness)
}

// The office drags a planned bar's end: both targets are saved, so the bar stays where it was dropped.
export async function setMilestoneTargets(db: Db, id: string, target_start: string, target_end: string): Promise<void> {
  const r = await db.from('job_milestones').update({ target_start, target_end }).eq('id', id).select('id')
  if (r.error) throw new Error(r.error.message, { cause: r.error })
  if (!r.data?.length) throw new Error('These dates could not be saved')
}
