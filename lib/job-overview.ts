// Office only: the job page's Overview rules (systems, progress, labor burn, health, activity) and its one extra read.
// Hours and money: never import this from a crew screen (app/(tech), app/(field), components/tech, components/field).
import type { SupabaseClient } from '@supabase/supabase-js'
import { Boxes, Cable, Cctv, DoorClosed, MonitorSpeaker, Phone, type LucideIcon } from 'lucide-react'
import { addCalendarDays, phoenixDay } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { mondayOfPhoenixWeek, phoenixClock } from '@/lib/home'
import { percentComplete, taskFraction, type HubTask, type JobHub } from '@/lib/hub'
import { jobState, workDonePct, type JobBaselineRow, type JobCost } from '@/lib/job-costing'
import { jobKey } from '@/lib/jobs'
import type { RequestWithPhotos } from '@/lib/material-requests'
import { fetchAll } from '@/lib/paging'
import type { PinTone } from '@/lib/plans'
import type { RfiListRow } from '@/lib/rfi-queries'
import type { RoadblockWithPhotos } from '@/lib/roadblocks'

export type System = 'access' | 'cctv' | 'intercom' | 'cabling' | 'av'
export const SYSTEMS: System[] = ['access', 'cctv', 'intercom', 'cabling', 'av']
export const SYSTEM_LABEL: Record<System, string> = { access: 'Access', cctv: 'CCTV', intercom: 'Intercom', cabling: 'Cabling', av: 'AV' }
export const SYSTEM_ICON: Record<System | 'other', LucideIcon> = {
  access: DoorClosed, cctv: Cctv, intercom: Phone, cabling: Cable, av: MonitorSpeaker, other: Boxes,
}

// A bid section's system, from its name. The first rule that matches wins; nothing matched is no system.
const SYSTEM_RULES: [System, RegExp][] = [
  ['access', /access|door|reader/],
  ['cctv', /camera|cctv|vms/],
  ['intercom', /intercom|\b2n\b|entry/],
  ['cabling', /cable|cabling|fiber|fibre|\bruns?\b/],
  ['av', /\bav\b|audio|display|speaker/],
]
export function systemOf(sectionName: string): System | null {
  const n = sectionName.toLowerCase()
  return SYSTEM_RULES.find(([, re]) => re.test(n))?.[0] ?? null
}

type Task = Pick<HubTask, 'id' | 'title' | 'status' | 'progress_done' | 'progress_total' | 'progress_unit' | 'section_id' | 'sort_order'>
type Baseline = Pick<JobBaselineRow, 'section_id' | 'section_name' | 'change_order_id' | 'sort_order' | 'labour_hours'>

export interface SystemProgress {
  key: string
  sectionId: string | null
  name: string
  system: System | null
  done: number
  total: number
  dots: { done: number; prog: number; todo: number; block: number }
  pct: number // the section's own share done, 0–1
  tracked: { title: string; done: number; total: number; unit: string }[]
  tasks: Task[]
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

function progressOf(key: string, sectionId: string | null, name: string, system: System | null, tasks: Task[], blocked: Set<string>): SystemProgress {
  const own = [...tasks].sort((a, b) => a.sort_order - b.sort_order)
  const dots = { done: 0, prog: 0, todo: 0, block: 0 }
  for (const t of own) {
    if (t.status === 'blocked' || blocked.has(t.id)) dots.block++
    else if (t.status === 'done') dots.done++
    else if (t.status === 'todo') dots.todo++
    else dots.prog++
  }
  return {
    key, sectionId, name, system, dots, tasks: own,
    done: own.filter((t) => t.status === 'done').length, total: own.length,
    pct: mean(own.map(taskFraction)),
    tracked: own.filter((t) => t.progress_total).slice(0, 4)
      .map((t) => ({ title: t.title, done: Number(t.progress_done), total: Number(t.progress_total), unit: t.progress_unit ?? '' })),
  }
}

// One entry per bid section that has tasks (in bid order; a change order's are marked CO), then "Other tasks" for tasks
// on no section or one not on the bid. With no bid at all, one "Tasks" entry holds every task.
export function sectionProgress(tasks: Task[], baseline: Baseline[], blockedTaskIds: Set<string>): SystemProgress[] {
  if (!baseline.length) return tasks.length ? [progressOf('all', null, 'Tasks', null, tasks, blockedTaskIds)] : []
  const sections = new Map<string, Baseline>()
  for (const b of [...baseline].sort((a, b) => a.sort_order - b.sort_order)) if (!sections.has(b.section_id)) sections.set(b.section_id, b)
  const out: SystemProgress[] = []
  for (const b of sections.values()) {
    const own = tasks.filter((t) => t.section_id === b.section_id)
    if (own.length) out.push(progressOf(b.section_id, b.section_id, b.change_order_id ? `${b.section_name} (CO)` : b.section_name, systemOf(b.section_name), own, blockedTaskIds))
  }
  const other = tasks.filter((t) => !t.section_id || !sections.has(t.section_id))
  if (other.length) out.push(progressOf('other', null, 'Other tasks', null, other, blockedTaskIds))
  return out
}

// The one "% complete" (0–1): weighted by bid-section hours when the job has them, else equal weight per task. Null: no tasks.
export function jobPct(
  tasks: Parameters<typeof workDonePct>[0],
  baseline: Parameters<typeof workDonePct>[1],
): number | null {
  if (!tasks.length) return null
  return workDonePct(tasks, baseline) ?? (percentComplete(tasks).percent ?? 0) / 100
}

// The job's planned dates (YYYY-MM-DD, Phoenix): milestone targets first, else its visits. Either side may be null.
export function planSpan(hub: Pick<JobHub, 'milestones' | 'visits'>): { start: string | null; end: string | null } {
  const visits = hub.visits.filter((v) => v.status !== 'cancelled').sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const starts = hub.milestones.map((m) => m.target_start).filter((d): d is string => !!d).sort()
  const ends = hub.milestones.map((m) => m.target_end ?? m.due_date).filter((d): d is string => !!d).sort()
  const lastEnd = [...visits].sort((a, b) => b.ends_at.localeCompare(a.ends_at))[0]?.ends_at
  return {
    start: starts[0] ?? (visits[0] ? phoenixDay(new Date(visits[0].starts_at)) : null),
    end: ends.at(-1) ?? (lastEnd ? phoenixDay(new Date(lastEnd)) : null),
  }
}

const dow = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay()

// Mon–Fri days from today to the end, both counted. 0 when the end has passed.
export function workDaysLeft(todayKey: string, endKey: string): number {
  let n = 0
  for (let d = todayKey; d <= endKey; d = addCalendarDays(d, 1)) if (dow(d) !== 0 && dow(d) !== 6) n++
  return n
}

export interface LaborBurn {
  weeks: { weekStart: string; usedCum: number }[]
  used: number
  earned: number
  variance: number
  forecast: number | null
  planLine: { day: string; hours: number }[] | null
}

const hoursOf = (e: { started_at: string; ended_at: string | null }) =>
  e.ended_at ? Math.max(0, new Date(e.ended_at).getTime() - new Date(e.started_at).getTime()) / 3_600_000 : 0

// Closed hours by Phoenix week (Mondays) from the first entry to this week, against earned (pct × bid) and the plan.
export function laborBurn({ entries, bidHours, pct, plan, today }: {
  entries: { started_at: string; ended_at: string | null }[]; bidHours: number; pct: number
  plan: { start: string | null; end: string | null }; today: Date
}): LaborBurn {
  const byWeek = new Map<string, number>()
  for (const e of entries) {
    const w = mondayOfPhoenixWeek(new Date(e.started_at))
    byWeek.set(w, (byWeek.get(w) ?? 0) + hoursOf(e))
  }
  const weeks: LaborBurn['weeks'] = []
  const first = [...byWeek.keys()].sort()[0]
  const last = mondayOfPhoenixWeek(today)
  let cum = 0
  if (first) for (let w = first; w <= last; w = addCalendarDays(w, 7)) weeks.push({ weekStart: w, usedCum: (cum += byWeek.get(w) ?? 0) })
  const used = entries.reduce((a, e) => a + hoursOf(e), 0)
  const earned = pct * bidHours
  return {
    weeks, used, earned, variance: used - earned,
    forecast: pct >= 0.1 ? used / pct : null,
    planLine: plan.start && plan.end && bidHours > 0 ? [{ day: plan.start, hours: 0 }, { day: plan.end, hours: bidHours }] : null,
  }
}

// Hours by bid section: used and bid from the cost, earned from the section's own share done.
export function hoursBySection(cost: JobCost, progress: SystemProgress[]) {
  return cost.sections.filter((s) => s.sectionId !== null && s.bidHours > 0).map((s) => {
    const pct = progress.find((p) => p.sectionId === s.sectionId)?.pct ?? 0
    return { name: s.name, used: s.usedHours, bid: s.bidHours, earned: pct * s.bidHours }
  })
}

export interface JobHealth { tone: PinTone; label: string; word: string }

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric' })

// One rule for the jobs list and the job: hours used against hours earned. No estimate, no health.
export function jobHealth({ cost, pct, openProblems, nextVisitAt }: {
  cost: JobCost | undefined; pct: number | null; openProblems: number; nextVisitAt: string | null
}): JobHealth | null {
  if (!cost?.hasEstimate) return null
  const p = pct ?? 0
  const over = cost.actual.hours - p * cost.bid.hours
  const overLabel = `+${Math.max(1, Math.round(over))} h over`
  const state = jobState(cost)
  if (state === 'over' || over >= Math.max(4, 0.05 * cost.bid.hours)) return { tone: 'block', word: 'At risk', label: over > 0 ? overLabel : 'Over budget' }
  if (state === 'near' || over > 0 || openProblems > 0) return { tone: 'prog', word: 'Watch', label: over > 0 ? overLabel : 'On plan' }
  if (cost.actual.hours === 0 && p === 0) {
    return { tone: 'scheduled', word: 'Not started', label: nextVisitAt ? `Starts ${shortDate(nextVisitAt)}` : 'Not started' }
  }
  return { tone: 'done', word: 'Healthy', label: 'On budget' }
}

// "Today 7:58 AM", "Yesterday 4:40 PM", else "Thu Dec 3", on the Phoenix clock.
export function whenText(iso: string, now: Date): string {
  const day = phoenixDay(new Date(iso))
  const today = phoenixDay(now)
  if (day === today) return `Today ${phoenixClock(iso)}`
  if (day === addCalendarDays(today, -1)) return `Yesterday ${phoenixClock(iso)}`
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
}

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'

export interface Activity {
  at: string
  who: string
  initials: string
  parts: { t: string; b?: boolean }[] // the sentence; b = bold
  sub: string | null
  href: string | null
  tone: 'block' | null
}

export interface ActivitySource {
  jobId: string
  roadblocks: Pick<RoadblockWithPhotos, 'kind' | 'reason' | 'author_name' | 'created_at' | 'resolved_at' | 'resolved_by_name' | 'photos' | 'task'>[]
  rfis: Pick<RfiListRow, 'id' | 'number' | 'subject' | 'sent_at' | 'answered_at' | 'answered_name'>[]
  requests: Pick<RequestWithPhotos, 'author_name' | 'created_at' | 'quantity' | 'unit' | 'description' | 'status' | 'status_changed_at'>[]
  checkins: { user_name: string; started_at: string }[]
  pos: { po_number: string; vendor_name: string; picked_up_at: string | null; verified_on_site_at: string | null }[]
  reports: { author_name: string; report_date: string; created_at: string }[]
  notes: { author_name: string; created_at: string }[]
}

const STATUS_WORD = { ordered: 'Ordered', delivered: 'Delivered', declined: 'Declined' } as const

// What happened on the job lately, from timestamps the app already stores: the newest 8 from the last 30 days.
export function jobActivity(src: ActivitySource, now: Date): Activity[] {
  const tab = (t: string) => `/jobs/${src.jobId}?tab=${t}`
  const out: Activity[] = []
  const add = (at: string | null, who: string, parts: Activity['parts'], href: string | null, sub: string | null = null, tone: Activity['tone'] = null) => {
    if (at) out.push({ at, who, initials: initials(who), parts, sub, href, tone })
  }
  for (const r of src.roadblocks) {
    const photos = r.photos?.length ? ` with ${r.photos.length} photo${r.photos.length === 1 ? '' : 's'}` : ''
    if (r.kind === 'material') add(r.created_at, r.author_name, [{ t: r.author_name, b: true }, { t: ` asked for material: ${r.reason}` }], tab('roadblocks'))
    else add(r.created_at, r.author_name, [{ t: r.author_name, b: true }, { t: ' reported ' }, { t: r.reason, b: true }, { t: photos }], tab('roadblocks'), r.task?.title ?? null, 'block')
    if (r.resolved_at) add(r.resolved_at, r.resolved_by_name || 'Someone', [{ t: r.resolved_by_name || 'Someone', b: true }, { t: ' resolved ' }, { t: r.reason, b: true }], tab('roadblocks'))
  }
  for (const r of src.rfis) {
    const n = r.number ?? r.subject
    add(r.sent_at, '', [{ t: 'RFI ' }, { t: n, b: true }, { t: ' sent' }], `/rfis/${r.id}`, r.subject)
    if (r.answered_at) add(r.answered_at, r.answered_name ?? 'Customer', [{ t: r.answered_name ?? 'The customer', b: true }, { t: ' answered ' }, { t: n, b: true }], `/rfis/${r.id}`, r.subject)
  }
  for (const r of src.requests) {
    add(r.created_at, r.author_name, [{ t: r.author_name, b: true }, { t: ` asked for ${r.quantity} ${r.unit} ${r.description}`.replace(/\s+/g, ' ') }], tab('materials'))
    if (r.status !== 'requested' && r.status_changed_at) add(r.status_changed_at, '', [{ t: `${r.description} marked ` }, { t: STATUS_WORD[r.status], b: true }], tab('materials'))
  }
  // One check-in per person per day: their latest.
  const seen = new Set<string>()
  for (const c of [...src.checkins].sort((a, b) => b.started_at.localeCompare(a.started_at))) {
    const k = `${c.user_name}\0${phoenixDay(new Date(c.started_at))}`
    if (seen.has(k)) continue
    seen.add(k)
    add(c.started_at, c.user_name, [{ t: c.user_name, b: true }, { t: ' checked in on site' }], null)
  }
  for (const p of src.pos) {
    add(p.picked_up_at, '', [{ t: p.po_number, b: true }, { t: ' picked up' }], tab('materials'), p.vendor_name || null)
    add(p.verified_on_site_at, '', [{ t: p.po_number, b: true }, { t: ' checked on site' }], tab('materials'), p.vendor_name || null)
  }
  for (const r of src.reports) add(r.created_at, r.author_name, [{ t: r.author_name, b: true }, { t: ` filed the daily report for ${r.report_date}` }], tab('field-log'))
  for (const n of src.notes) add(n.created_at, n.author_name, [{ t: n.author_name, b: true }, { t: ' added a note' }], tab('field-log'))
  const from = now.getTime() - 30 * 86_400_000
  return out.filter((a) => { const t = new Date(a.at).getTime(); return t >= from && t <= now.getTime() + 60_000 })
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
}

// Under the job's key, so anything that refreshes the job refreshes this too.
export const jobOverviewKey = (id: string) => [...jobKey(id), 'overview'] as const

export async function fetchJobOverview(db: SupabaseClient<Database>, jobId: string) {
  const [entries, checkins, pos, reports, notes] = await Promise.all([
    fetchAll((from, to) => db.from('time_entries').select('started_at, ended_at').eq('job_id', jobId).not('ended_at', 'is', null)
      .order('id').range(from, to)),
    db.from('time_entries').select('user_name, started_at').eq('job_id', jobId).order('started_at', { ascending: false }).limit(20),
    db.from('job_purchase_orders').select('po_number, vendor_name, picked_up_at, verified_on_site_at').eq('job_id', jobId),
    db.from('daily_reports').select('author_name, report_date, created_at').eq('job_id', jobId).order('created_at', { ascending: false }).limit(5),
    db.from('job_notes').select('author_name, created_at').eq('job_id', jobId).order('created_at', { ascending: false }).limit(5),
  ])
  for (const r of [checkins, pos, reports, notes]) if (r.error) throw new Error(r.error.message, { cause: r.error })
  return { entries, checkins: checkins.data ?? [], pos: pos.data ?? [], reports: reports.data ?? [], notes: notes.data ?? [] }
}
export type JobOverviewData = Awaited<ReturnType<typeof fetchJobOverview>>
