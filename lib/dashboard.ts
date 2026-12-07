// Office only: the figures behind the office home's widgets. Imports money modules; never import it from a crew screen
// (it is on lib/tech.test.ts's forbidden list). Days are Arizona days (no daylight saving), weeks Monday to Sunday.
import type { SupabaseClient } from '@supabase/supabase-js'
import { azMidnight } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { asProgramming, toPricingInput, type EstimateRow } from '@/lib/estimate-data'
import { addCalendarDays, isOpenBid, mondayOfPhoenixWeek, phoenixClock, phoenixDay, thisWeek, type HomeEstimateRow } from '@/lib/home'
import { jobLabel } from '@/lib/job-common'
import {
  bidSections, COST_AHEAD_POINTS, costTiles, fetchJobBilled, fetchJobCosts, fetchLastCheckouts, fetchWipTasks, inLastDays, jobCost, wipRow, workDonePct,
  type JobBaselineRow, type JobBilledRow, type JobCost, type WipTask,
} from '@/lib/job-costing'
import type { HoursUsedRow } from '@/lib/job-hours'
import { fetchAll } from '@/lib/paging'
import { priceEstimate, sumMoney, type Money } from '@/lib/pricing'
import { isStale } from '@/lib/time'

const HOUR = 3_600_000
// Weekly only (Arizona follows the federal 40-hour week). The office sets it in Settings → Field rules; this is the default.
export const OVERTIME_HOURS = 40

// Arizona is UTC−7 all year, so a day's midnight is one fixed instant.
export { azMidnight }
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
export function hoursByTech(entries: DashEntry[], profiles: DashProfile[], weekStart: string, now: Date, overtimeAfter = OVERTIME_HOURS): TechHours[] {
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
    .map((r) => ({ ...r, overtime: r.thisWeek > overtimeAfter }))
    .sort((a, b) => b.thisWeek - a.thisWeek || b.lastWeek - a.lastWeek || a.name.localeCompare(b.name))
}

// Crew hours per Arizona week, oldest first, the current week last (the Crew hours tile's trend line).
export const TREND_WEEKS = 8
export function weeklyHours(entries: DashEntry[], weekStart: string, now: Date, weeks = TREND_WEEKS): { week: string; hours: number }[] {
  return Array.from({ length: weeks }, (_, i) => {
    const week = addCalendarDays(weekStart, (i - weeks + 1) * 7)
    const from = azMidnight(week), to = azMidnight(addCalendarDays(week, 7))
    return { week, hours: entries.reduce((a, e) => a + hoursWithin(e, from, to, now), 0) }
  })
}

// ── Jobs at risk ────────────────────────────────────────────────────────────────────────────────────────────────
export type RiskState = 'risk' | 'watch' | 'ok'
export interface JobRisk { jobId: string; label: string; donePct: number; hoursPct: number; usedHours: number; bidHours: number; state: RiskState }

// Active jobs with bid hours: work done (as WIP weighs it) against bid hours used. Hours running 15 points ahead of the
// work (WIP's cost-ahead line), or past the bid, is At risk; 5 points ahead is Watch. Worst first.
export function jobsAtRisk(jobs: DashJob[], costs: Map<string, JobCost>, tasks: WipTask[]): JobRisk[] {
  const out: JobRisk[] = []
  for (const j of jobs) {
    const c = costs.get(j.id)
    if (j.status !== 'active' || !c || c.bid.hours <= 0) continue
    const donePct = workDonePct(tasks.filter((t) => t.job_id === j.id), bidSections(c)) ?? 0
    const hoursPct = c.actual.hours / c.bid.hours
    const gap = Math.round((hoursPct - donePct) * 100) // whole points, so float noise never decides the state
    const state: RiskState = gap >= COST_AHEAD_POINTS || hoursPct > 1 ? 'risk' : gap >= 5 ? 'watch' : 'ok'
    out.push({ jobId: j.id, label: label(j), donePct, hoursPct, usedHours: c.actual.hours, bidHours: c.bid.hours, state })
  }
  return out.sort((a, b) => (b.hoursPct - b.donePct) - (a.hoursPct - a.donePct))
}

// ── Backlog by job ──────────────────────────────────────────────────────────────────────────────────────────────
export interface BacklogRow { jobId: string; label: string; cents: number }

// What each active job has left to earn: its value less what it has earned on cost (WIP's Earned). Largest first.
export function backlogByJob(jobs: DashJob[], costs: Map<string, JobCost>): BacklogRow[] {
  const out: BacklogRow[] = []
  for (const j of jobs) {
    const c = costs.get(j.id)
    if (j.status !== 'active' || !c) continue
    const cents = Math.max(0, c.valueCents - (wipRow(c, null, null).earnedCents ?? 0))
    if (cents > 0) out.push({ jobId: j.id, label: label(j), cents })
  }
  return out.sort((a, b) => b.cents - a.cents)
}

// ── Money summary ───────────────────────────────────────────────────────────────────────────────────────────────
export interface MoneySummary { openEstimatesCents: number; wonThisMonthCents: number; wipCents: number; billedCents: number; unbilledCents: number }

// Open estimates as the This week tile counts them; WIP is the /costs WIP tab's Earned total over active jobs;
// unbilled is what each active job has earned beyond what it has billed (no billed figure yet counts as nothing billed).
// Phases and stand-alone estimates count; a project row is only a heading (as lib/pipeline.ts countable).
const wonThisMonth = (e: HomeEstimateRow, now: Date) => !e.is_template && !e.is_project && e.status === 'accepted' && !!e.accepted_at
  && phoenixDay(new Date(e.accepted_at)).slice(0, 7) === phoenixDay(now).slice(0, 7)

export function moneySummary(
  estimates: HomeEstimateRow[], jobs: DashJob[], costs: Map<string, JobCost>, tasks: WipTask[], billed: Map<string, JobBilledRow>, now: Date,
): MoneySummary {
  const wonThisMonthCents = estimates.filter((e) => wonThisMonth(e, now)).reduce((a, e) => a + e.value_cents, 0)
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

// ── Margins ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface MarginGroup { grossBp: number | null; netBp: number | null } // null: nothing to weigh ("—")
export interface Margins { open: MarginGroup; won: MarginGroup; finished: MarginGroup; floorBp: number }

// Sell-weighted, never an average of percentages. Quotes: Money summary's open and won-this-month sets, each priced at its
// current version (sumMoney adds them up, so pricing.ts does the division); an estimate with no version has nothing to price.
// Finished jobs: the /costs 90-day tiles (actual cost; overhead at each estimate's overhead %).
export function margins(
  estimates: HomeEstimateRow[], priced: Map<string, Money>, jobs: DashJob[], costs: Map<string, JobCost>, finished: Map<string, string>,
  now: Date, floorBp: number,
): Margins {
  const group = (rows: HomeEstimateRow[]): MarginGroup => {
    const m = sumMoney(rows.flatMap((e) => priced.get(e.id) ?? []))
    return { grossBp: m.grossMarginBp, netBp: m.marginBp }
  }
  const t = costTiles(jobs, costs, finished, now)
  return {
    open: group(estimates.filter(isOpenBid)),
    won: group(estimates.filter((e) => wonThisMonth(e, now))),
    finished: { grossBp: t.marginBp, netBp: t.netMarginBp },
    floorBp,
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const dashboardKey = ['home', 'dashboard'] as const
export const teamWeekKey = (weekStart: string) => ['home', 'team-week', weekStart] as const

export interface DashboardData {
  labor: LaborSummary; hours: TechHours[]; overtimeAfter: number; money: MoneySummary; margins: Margins
  weekly: { week: string; hours: number }[]; risk: JobRisk[]; backlog: BacklogRow[]
}

const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100))
type DashEstimate = HomeEstimateRow & Pick<EstimateRow, 'accepted_alternate_ids'>

// Each estimate's selected money (base + its accepted alternates) at its current version: the same pricing the estimate shows.
async function fetchEstimateMoney(db: SupabaseClient<Database>, estimates: DashEstimate[]): Promise<Map<string, Money>> {
  const vids = estimates.flatMap((e) => (e.current_version_id ? [e.current_version_id] : []))
  const each = <T>(read: (chunk: string[]) => Promise<T[]>) => Promise.all(chunks(vids).map(read)).then((pages) => pages.flat())
  const [versions, sections, lineRows] = await Promise.all([
    each((chunk) => fetchAll((from, to) => db.from('estimate_versions').select('*, estimate_labour_rates(*)').in('id', chunk).order('id').range(from, to))),
    each((chunk) => fetchAll((from, to) => db.from('estimate_sections').select('*').in('version_id', chunk).order('id').range(from, to))),
    each((chunk) => fetchAll((from, to) => db.from('estimate_lines')
      .select('*, item:items(device_type), estimate_line_components(*, item:items(device_type))').in('version_id', chunk).order('id').range(from, to))),
  ])
  const byId = new Map(versions.map((v) => [v.id, v]))
  // grouped once (not Map.groupBy: older iPad Safari lacks it)
  const byVersion = <T extends { version_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>()
    for (const r of rows) {
      const list = m.get(r.version_id)
      if (list) list.push(r)
      else m.set(r.version_id, [r])
    }
    return m
  }
  const sectionsOf = byVersion(sections)
  const linesOf = byVersion(lineRows)
  const out = new Map<string, Money>()
  for (const e of estimates) {
    const v = byId.get(e.current_version_id ?? '')
    if (!v) continue
    const { estimate_labour_rates: rates, ...version } = v
    const mine = linesOf.get(v.id) ?? []
    const { sections: s, settings } = toPricingInput({
      estimate: e, version, isCurrent: true,
      rates: Object.fromEntries(rates.map((r) => [r.labour_class_id, r.cost_rate_cents])),
      sections: sectionsOf.get(v.id) ?? [],
      lines: mine.map(({ estimate_line_components: _c, ...l }) => (void _c, asProgramming(l))),
      components: mine.flatMap((l) => l.estimate_line_components.map(asProgramming)),
    })
    out.set(e.id, priceEstimate(s, settings).selected)
  }
  return out
}

export async function fetchDashboard(db: SupabaseClient<Database>, now: Date): Promise<DashboardData> {
  const weekStart = weekStartOf(now)
  // the trend's first Monday (last week's for Hours by tech is inside it); an entry lasts at most 16 h, so one starting
  // 16 h before that Monday is the earliest that reaches it
  const since = new Date(azMidnight(addCalendarDays(weekStart, -7 * (TREND_WEEKS - 1))).getTime() - 16 * HOUR).toISOString()
  const [jobs, entries, profiles, estimates, tasks, billed, settings, rules] = await Promise.all([
    fetchAll<DashJob>((from, to) => db.from('jobs').select('id, job_number, phase_no, title, status').order('id').range(from, to)),
    fetchAll<DashEntry>((from, to) => db.from('time_entries').select('job_id, user_id, started_at, ended_at, task:tasks(section_id)')
      .gte('started_at', since).order('started_at').order('id').range(from, to)),
    fetchAll<DashProfile>((from, to) => db.from('profiles').select('id, full_name, role').order('id').range(from, to)),
    fetchAll((from, to) => db.from('estimates')
      .select('id, estimate_number, title, status, is_template, is_project, parent_estimate_id, current_version_id, bid_due_date, value_cents, accepted_at, created_at, accepted_alternate_ids')
      .eq('is_template', false).order('id').range(from, to)),
    fetchWipTasks(db),
    fetchJobBilled(db),
    db.from('company_settings').select('margin_floor_bp').single(),
    db.from('field_rules').select('overtime_after_hours').maybeSingle(),
  ])
  if (settings.error) throw settings.error
  if (rules.error) throw rules.error
  const overtimeAfter = Number(rules.data?.overtime_after_hours ?? OVERTIME_HOURS)   // Settings → Field rules
  const activeIds = jobs.filter((j) => j.status === 'active').map((j) => j.id)
  const [finished, priced] = await Promise.all([
    fetchLastCheckouts(db, jobs.filter((j) => j.status === 'complete').map((j) => j.id)),
    fetchEstimateMoney(db, (estimates as DashEstimate[]).filter((e) => isOpenBid(e) || wonThisMonth(e, now))),
  ])
  // Finished jobs, last 90 days: the set the /costs tiles weigh.
  const recentIds = jobs.filter((j) => j.status === 'complete' && inLastDays(finished.get(j.id), 90, now)).map((j) => j.id)
  // One baseline read serves the job costs, the finished jobs' margins and this week's labour pricing.
  const baselineIds = [...new Set([...activeIds, ...recentIds, ...entries.map((e) => e.job_id)])]
  const baselines = (await Promise.all(chunks(baselineIds).map((chunk) => fetchAll<JobBaselineRow>((from, to) =>
    db.from('job_baseline').select('*').in('job_id', chunk).order('job_id').order('sort_order').order('id').range(from, to))))).flat()
  const costs = await fetchJobCosts(db, [...activeIds, ...recentIds], baselines)
  return {
    labor: laborBidVsActual(jobs, costs, baselines, entries, weekStart, now),
    hours: hoursByTech(entries, profiles, weekStart, now, overtimeAfter),
    overtimeAfter,
    money: moneySummary(estimates as HomeEstimateRow[], jobs, costs, tasks, billed, now),
    margins: margins(estimates as HomeEstimateRow[], priced, jobs, costs, finished, now, settings.data.margin_floor_bp),
    weekly: weeklyHours(entries, weekStart, now),
    risk: jobsAtRisk(jobs, costs, tasks),
    backlog: backlogByJob(jobs, costs),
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

// "$71.1K": the dashboard tiles' short money.
const SHORT_MONEY = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
export const formatCentsShort = (cents: number) => SHORT_MONEY.format(cents / 100)
