// Office only: the figures behind the office home's widgets. Imports money modules; never import it from a crew screen
// (it is on lib/tech.test.ts's forbidden list). Days are Arizona days (no daylight saving), weeks Monday to Sunday.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { addCalendarDays, mondayOfPhoenixWeek, phoenixClock, phoenixDay, thisWeek, type HomeEstimateRow } from '@/lib/home'
import { jobLabel } from '@/lib/job-common'
import {
  bidSections, fetchJobBilled, fetchJobCosts, fetchWipTasks, jobCost, wipRow, workDonePct,
  type JobBaselineRow, type JobBilledRow, type JobCost, type WipTask,
} from '@/lib/job-costing'
import type { HoursUsedRow } from '@/lib/job-hours'
import { fetchAll } from '@/lib/paging'
import { isStale } from '@/lib/time'

const HOUR = 3_600_000
export const OVERTIME_HOURS = 40

// Arizona is UTC−7 all year, so a day's midnight is one fixed instant.
export const azMidnight = (day: string) => new Date(`${day}T00:00:00-07:00`)
export const weekDays = (weekStart: string) => Array.from({ length: 7 }, (_, i) => addCalendarDays(weekStart, i))
export const weekStartOf = mondayOfPhoenixWeek

export interface DashJob { id: string; job_number: number; phase_no: number | null; title: string; status: Database['public']['Enums']['job_status'] }
export interface DashEntry { job_id: string; user_id: string; started_at: string; ended_at: string | null; task: { section_id: string | null } | null }
export interface DashProfile { id: string; full_name: string; role: Database['public']['Enums']['user_role'] }

const label = (j: Pick<DashJob, 'job_number' | 'phase_no' | 'title'>) => `${jobLabel(j.job_number, j.phase_no)}${j.title ? ` ${j.title}` : ''}`

// Hours of an entry inside [from, to). An open entry runs to now; a forgotten one (open past 16 h) counts nothing,
// as on the time screens (lib/time.ts: no hours are ever invented).
export function hoursWithin(e: Pick<DashEntry, 'started_at' | 'ended_at'>, from: Date, to: Date, now: Date): number {
  if (isStale(e, now)) return 0
  const start = Math.max(new Date(e.started_at).getTime(), from.getTime())
  const end = Math.min(e.ended_at ? new Date(e.ended_at).getTime() : now.getTime(), to.getTime())
  return Math.max(0, end - start) / HOUR
}

// ── Labor: bid vs actual ────────────────────────────────────────────────────────────────────────────────────────
export interface LaborRow { jobId: string; label: string; hasEstimate: boolean; bidHours: number; usedHours: number; share: number | null; over: boolean }
export interface LaborSummary { rows: LaborRow[]; weekHours: number; weekLabourCents: number; weekUnrated: boolean }

// Bars from the same jobCost /costs shows. This week's labour cost prices each entry's hours at its section's bid rate,
// through jobCost again; hours with no rate (no estimate, no bid labour) are left out of the cost and flagged.
export function laborBidVsActual(
  jobs: DashJob[], costs: Map<string, JobCost>, baselines: JobBaselineRow[], entries: DashEntry[], weekStart: string, now: Date,
): LaborSummary {
  const rows: LaborRow[] = []
  for (const j of jobs) {
    if (j.status !== 'active') continue
    const c = costs.get(j.id)
    if (!c || (c.bid.hours <= 0 && c.actual.hours <= 0)) continue
    const share = c.hasEstimate && c.bid.hours > 0 ? c.actual.hours / c.bid.hours : null
    rows.push({ jobId: j.id, label: label(j), hasEstimate: c.hasEstimate, bidHours: c.bid.hours, usedHours: c.actual.hours, share, over: share !== null && share > 1 })
  }
  // worst first; jobs with hours only (no estimate) after, most hours first
  rows.sort((a, b) => (b.share ?? -1) - (a.share ?? -1) || b.usedHours - a.usedHours)

  const from = azMidnight(weekStart), to = azMidnight(addCalendarDays(weekStart, 7))
  const weekByJob = new Map<string, HoursUsedRow[]>()
  let weekHours = 0
  for (const e of entries) {
    const hours = hoursWithin(e, from, to, now)
    if (hours <= 0) continue
    weekHours += hours
    weekByJob.set(e.job_id, [...(weekByJob.get(e.job_id) ?? []), { job_id: e.job_id, section_id: e.task?.section_id ?? null, hours }])
  }
  let weekLabourCents = 0, weekUnrated = false
  for (const [jobId, hours] of weekByJob) {
    const c = jobCost(baselines.filter((b) => b.job_id === jobId), hours, null, jobId)
    if (c.actual.labourCents === null) weekUnrated = true
    else weekLabourCents += c.actual.labourCents
  }
  return { rows, weekHours, weekLabourCents, weekUnrated }
}

// The figure beside a job's bar: hours against bid, or why there is no bar.
export const laborFigure = (r: LaborRow, hrs: (h: number) => string) =>
  r.share !== null ? `${hrs(r.usedHours)} of ${hrs(r.bidHours)} (${Math.round(r.share * 100)}%)`
    : `${hrs(r.usedHours)} · ${r.hasEstimate ? 'No bid hours' : 'No estimate'}`

// ── Team schedule ───────────────────────────────────────────────────────────────────────────────────────────────
export interface DashVisit {
  id: string; job_id: string; starts_at: string; ends_at: string; all_day: boolean; status: string
  job: Pick<DashJob, 'job_number' | 'phase_no' | 'title'> | null
  job_schedule_assignees: { user_id: string }[]
}
export interface TeamCell { day: string; visits: { jobId: string; label: string; time: string }[]; free: boolean }
export interface TeamRow { userId: string; name: string; cells: TeamCell[] }

// Techs and supervisors down the side, Monday to Sunday across. A visit sits on every Arizona day it covers
// (its end is exclusive); later days say "cont." instead of a start time.
const covers = (v: Pick<DashVisit, 'starts_at' | 'ends_at'>, day: string) => {
  const first = phoenixDay(new Date(v.starts_at))
  const last = phoenixDay(new Date(Math.max(new Date(v.starts_at).getTime(), new Date(v.ends_at).getTime() - 1)))
  return first <= day && day <= last
}

export function teamWeek(visits: DashVisit[], profiles: DashProfile[], weekStart: string): { days: string[]; rows: TeamRow[] } {
  const days = weekDays(weekStart)
  const crew = profiles.filter((p) => p.role === 'tech' || p.role === 'supervisor')
    .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id.localeCompare(b.id))
  const sorted = [...visits].filter((v) => v.status !== 'cancelled').sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const rows = crew.map((p) => ({
    userId: p.id,
    name: p.full_name || 'Crew member',
    cells: days.map((day, i) => {
      const mine = sorted.filter((v) => covers(v, day) && v.job_schedule_assignees.some((a) => a.user_id === p.id))
      return {
        day,
        visits: mine.map((v) => ({
          jobId: v.job_id, label: v.job ? jobLabel(v.job.job_number, v.job.phase_no) : 'Job',
          time: phoenixDay(new Date(v.starts_at)) < day ? 'cont.' : v.all_day ? 'All day' : phoenixClock(v.starts_at),
        })),
        free: mine.length === 0 && i < 5,
      }
    }),
  }))
  return { days, rows }
}

// ── Hours by tech ───────────────────────────────────────────────────────────────────────────────────────────────
export interface TechHours { userId: string; name: string; thisWeek: number; lastWeek: number; overtime: boolean }

// Each person with time in either week; an entry crossing midnight Sunday is split between the weeks.
export function hoursByTech(entries: DashEntry[], profiles: DashProfile[], weekStart: string, now: Date): TechHours[] {
  const names = new Map(profiles.map((p) => [p.id, p.full_name]))
  const lastStart = azMidnight(addCalendarDays(weekStart, -7)), thisStart = azMidnight(weekStart), end = azMidnight(addCalendarDays(weekStart, 7))
  const by = new Map<string, TechHours>()
  for (const e of entries) {
    const last = hoursWithin(e, lastStart, thisStart, now), cur = hoursWithin(e, thisStart, end, now)
    if (last <= 0 && cur <= 0) continue
    const row = by.get(e.user_id) ?? { userId: e.user_id, name: names.get(e.user_id) || 'Crew member', thisWeek: 0, lastWeek: 0, overtime: false }
    row.lastWeek += last
    row.thisWeek += cur
    by.set(e.user_id, row)
  }
  return [...by.values()]
    .map((r) => ({ ...r, overtime: r.thisWeek > OVERTIME_HOURS }))
    .sort((a, b) => b.thisWeek - a.thisWeek || b.lastWeek - a.lastWeek || a.name.localeCompare(b.name))
}

// ── Money summary ───────────────────────────────────────────────────────────────────────────────────────────────
export interface MoneySummary { openEstimatesCents: number; wonThisMonthCents: number; wipCents: number; billedCents: number; unbilledCents: number }

// Open estimates as the This week tile counts them; WIP is the /costs WIP tab's Earned total over active jobs;
// unbilled is what each active job has earned beyond what it has billed (no billed figure yet counts as nothing billed).
export function moneySummary(
  estimates: HomeEstimateRow[], jobs: DashJob[], costs: Map<string, JobCost>, tasks: WipTask[], billed: Map<string, JobBilledRow>, now: Date,
): MoneySummary {
  const month = phoenixDay(now).slice(0, 7)
  // Phases and stand-alone estimates count; a project row is only a heading (as lib/pipeline.ts countable).
  const wonThisMonthCents = estimates
    .filter((e) => !e.is_template && !e.is_project && e.status === 'accepted' && e.accepted_at && phoenixDay(new Date(e.accepted_at)).slice(0, 7) === month)
    .reduce((a, e) => a + e.value_cents, 0)
  let wipCents = 0, billedCents = 0, unbilledCents = 0
  for (const j of jobs) {
    if (j.status !== 'active') continue
    const cost = costs.get(j.id) ?? jobCost([], [], null, j.id)
    const row = wipRow(cost, workDonePct(tasks.filter((t) => t.job_id === j.id), bidSections(cost)), billed.get(j.id) ?? null)
    wipCents += row.earnedCents ?? 0
    billedCents += row.billedCents ?? 0
    unbilledCents += Math.max(0, (row.earnedCents ?? 0) - (row.billedCents ?? 0))
  }
  return { openEstimatesCents: thisWeek(estimates, now).openBidsCents, wonThisMonthCents, wipCents, billedCents, unbilledCents }
}

// ── Reads ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const dashboardKey = ['home', 'dashboard'] as const
export const teamWeekKey = (weekStart: string) => ['home', 'team-week', weekStart] as const

export interface DashboardData { labor: LaborSummary; hours: TechHours[]; money: MoneySummary }

const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100))

export async function fetchDashboard(db: SupabaseClient<Database>, now: Date): Promise<DashboardData> {
  const weekStart = weekStartOf(now)
  // an entry lasts at most 16 h, so one starting 16 h before last Monday is the earliest that reaches it
  const since = new Date(azMidnight(addCalendarDays(weekStart, -7)).getTime() - 16 * HOUR).toISOString()
  const [jobs, entries, profiles, estimates, tasks, billed] = await Promise.all([
    fetchAll<DashJob>((from, to) => db.from('jobs').select('id, job_number, phase_no, title, status').order('id').range(from, to)),
    fetchAll<DashEntry>((from, to) => db.from('time_entries').select('job_id, user_id, started_at, ended_at, task:tasks(section_id)')
      .gte('started_at', since).order('started_at').order('id').range(from, to)),
    fetchAll<DashProfile>((from, to) => db.from('profiles').select('id, full_name, role').order('id').range(from, to)),
    fetchAll((from, to) => db.from('estimates')
      .select('id, estimate_number, title, status, is_template, is_project, parent_estimate_id, current_version_id, bid_due_date, value_cents, accepted_at, created_at')
      .eq('is_template', false).order('id').range(from, to)),
    fetchWipTasks(db),
    fetchJobBilled(db),
  ])
  const activeIds = jobs.filter((j) => j.status === 'active').map((j) => j.id)
  // One baseline read serves both the job costs and this week's labour pricing.
  const baselineIds = [...new Set([...activeIds, ...entries.map((e) => e.job_id)])]
  const baselines = (await Promise.all(chunks(baselineIds).map((chunk) => fetchAll<JobBaselineRow>((from, to) =>
    db.from('job_baseline').select('*').in('job_id', chunk).order('job_id').order('sort_order').order('id').range(from, to))))).flat()
  const costs = await fetchJobCosts(db, activeIds, baselines)
  return {
    labor: laborBidVsActual(jobs, costs, baselines, entries, weekStart, now),
    hours: hoursByTech(entries, profiles, weekStart, now),
    money: moneySummary(estimates as HomeEstimateRow[], jobs, costs, tasks, billed, now),
  }
}

export async function fetchTeamWeek(db: SupabaseClient<Database>, weekStart: string) {
  const [visits, profiles] = await Promise.all([
    fetchAll<DashVisit>((from, to) => db.from('job_schedules')
      .select('id, job_id, starts_at, ends_at, all_day, status, job:jobs(job_number, phase_no, title), job_schedule_assignees(user_id)')
      // every visit overlapping the week, as lib/schedule.ts reads them
      .lt('starts_at', azMidnight(addCalendarDays(weekStart, 7)).toISOString()).gt('ends_at', azMidnight(weekStart).toISOString())
      .order('starts_at').order('id').range(from, to)),
    fetchAll<DashProfile>((from, to) => db.from('profiles').select('id, full_name, role').order('id').range(from, to)),
  ])
  return teamWeek(visits, profiles, weekStart)
}
