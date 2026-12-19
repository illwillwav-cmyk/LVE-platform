import type { SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, phoenixDay } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { jobLabel } from '@/lib/job-common'
import { fetchJobCosts, type JobCost } from '@/lib/job-costing'
import { setupProgress } from '@/lib/job-setup'
import { formatCents, formatHoursShort } from '@/lib/money'
import { fetchAll } from '@/lib/paging'
import { BILLING_LABELS, missedLabel, missedVisit, serviceVisits, visitedLabel, type CallVisit, type ServiceBilling } from '@/lib/service-calls'
import { elapsedLabel, isStale } from '@/lib/time'

export type HomeRowKind = 'signed' | 'request' | 'problem' | 'material' | 'review' | 'checkout' | 'setup' | 'order_material' | 'service_call' | 'visited' | 'bid_due' | 'follow_up' | 'catalog' | 'over_budget' | 'to_invoice'

export interface HomeRow {
  kind: HomeRowKind
  id: string
  urgent: boolean
  label: string
  detail: string
  at: string | null
  href: string
  action: 'Accept' | 'Open' | 'Mark ordered' | 'Review' | 'Fix time' | 'Finish setup' | 'Open estimate' | 'Review items' | 'Open costs' | 'Schedule visit' | 'Mark invoiced' | 'Complete call' | 'Order material'
}

// A service call that is open (for Call to schedule) or complete and still To invoice.
export interface HomeServiceJobRow extends HomeJobRef {
  created_at: string
  completed_at: string | null
  customer_name: string
  service_billing: string | null
  visitStatuses: string[]
  visits?: CallVisit[]   // with times: a call whose visits are all over is Visited
}

export interface HomeJobRef {
  id: string
  job_number: number
  phase_no: number | null
  title: string
  status: Database['public']['Enums']['job_status']
}

export interface HomeProblemRow {
  id: string
  job_id: string
  kind: Database['public']['Tables']['roadblocks']['Row']['kind']
  status: Database['public']['Tables']['roadblocks']['Row']['status']
  reason: string
  created_at: string
  task_id?: string | null // set: the problem holds up that task ("blocks work")
  job: HomeJobRef | null
}

export interface HomeMaterialRow {
  id: string
  job_id: string
  status: Database['public']['Tables']['material_requests']['Row']['status']
  description: string
  quantity: number
  unit: string
  needed_by: string | null
  created_at: string
  job: HomeJobRef | null
}

export interface HomeReviewTaskRow {
  id: string
  job_id: string
  title: string
  status: Database['public']['Enums']['task_status']
  created_at: string
  assigneeIds: string[]
  job: HomeJobRef | null
}

export interface HomeOpenEntryRow {
  id: string
  job_id: string
  user_id: string
  started_at: string
  ended_at: string | null
  task?: { status: Database['public']['Enums']['task_status'] } | null
  job: HomeJobRef | null
}

export interface HomeEstimateRow {
  id: string
  estimate_number: number | null
  title: string
  status: Database['public']['Enums']['estimate_status']
  is_template: boolean
  is_project?: boolean
  parent_estimate_id: string | null
  current_version_id: string | null
  bid_due_date: string | null
  value_cents: number
  accepted_at: string | null
  created_at: string
  follow_up_on?: string | null   // Followed up: no Follow up row before this day
  follow_up_note?: string
  follow_up_at?: string | null   // when Followed up was last saved: a snooze from before the current send is stale
}

export interface HomeProposalRow {
  version_id: string
  sent_at: string | null
}

// A proposal signed on its link: Signed, ready to accept while its estimate is still open on that version.
export interface HomeSignatureRow {
  version_id: string
  signer_name: string
  signed_at: string
}

export interface HomeProfileRow {
  id: string
  full_name: string
  role: string | null
}

export interface HomeSetupJobRow extends HomeJobRef {
  created_at: string
  site_address: string
  site_contact: string
  scope_of_work: string
  setup_hidden: string[]
  tasks: { title: string; status: Database['public']['Enums']['task_status']; assigneeCount: number }[]
  printCount: number
  unordered: number
  hasVisit: boolean
  hasCheckin?: boolean
  nextVisit?: string | null   // start of the earliest live visit not yet over
}

export interface HomeCatalogLineRow {
  item_id: string | null
  version_id: string
  created_at: string
}

export interface OfficeHomeInput {
  problems: HomeProblemRow[]
  requests: HomeMaterialRow[]
  reviewTasks: HomeReviewTaskRow[]
  openEntries: HomeOpenEntryRow[]
  estimates: HomeEstimateRow[]
  proposals: HomeProposalRow[]
  profiles: HomeProfileRow[]
  setupJobs: HomeSetupJobRow[]
  catalogLines: HomeCatalogLineRow[]
  costJobs: HomeJobRef[] // active jobs, for the Over budget row
  costs: Map<string, JobCost>
  serviceJobs?: HomeServiceJobRow[]
  signatures?: HomeSignatureRow[]
  newRequests?: HomeRequestRow[]
}

// A customer request still New: someone called and nobody has picked it up yet.
export interface HomeRequestRow {
  id: string
  request_number: number
  who: string
  what_for: string
  created_at: string
}

export const HOME_CAP = 10
export const officeHomeKey = ['home', 'office'] as const

const KIND_ORDER: HomeRowKind[] = ['signed', 'request', 'problem', 'material', 'review', 'checkout', 'setup', 'order_material', 'service_call', 'visited', 'bid_due', 'follow_up', 'catalog', 'over_budget', 'to_invoice']
const PHOENIX_TZ = 'America/Phoenix'
const DAY_MS = 86_400_000
export { addCalendarDays, phoenixDay }

const phoenixClockFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: PHOENIX_TZ,
  hour: 'numeric',
  minute: '2-digit',
})

const shortWeekdayFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: PHOENIX_TZ,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

export function phoenixClock(iso: string): string {
  return phoenixClockFmt.format(new Date(iso))
}

export function mondayOfPhoenixWeek(now: Date): string {
  const today = phoenixDay(now)
  const [y, m, day] = today.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, day))
  const dow = utc.getUTCDay() // 0 = Sun, 1 = Mon, ...
  const offset = dow === 0 ? -6 : 1 - dow
  return addCalendarDays(today, offset)
}

export function formatDayShort(yyyyMmDd: string): string {
  const [y, m, day] = yyyyMmDd.split('-').map(Number)
  return shortWeekdayFmt.format(new Date(Date.UTC(y, m - 1, day, 12)))
}

function formatQty(qty: number, unit: string): string {
  const n = Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 100) / 100)
  return unit ? `${n} ${unit}` : n
}

function jobRowLabel(job: Pick<HomeJobRef, 'job_number' | 'phase_no' | 'title'>): string {
  const code = jobLabel(job.job_number, job.phase_no)
  return job.title ? `${code} ${job.title}` : code
}

function estRowLabel(est: Pick<HomeEstimateRow, 'estimate_number' | 'title'>): string {
  const num = est.estimate_number !== null ? `E-${est.estimate_number}` : 'Estimate'
  return est.title ? `${num} ${est.title}` : num
}

// The day a Followed up snooze ends: today in Arizona plus `days`.
export const snoozeDay = (now: Date, days: number) => addCalendarDays(phoenixDay(now), days)

export function agoLabel(iso: string | null, now: Date): string {
  if (!iso) return ''
  const diffMs = Math.max(0, now.getTime() - new Date(iso).getTime())
  const days = Math.floor(diffMs / DAY_MS)
  if (days >= 1) return `${days} d ago`
  const hours = Math.floor(diffMs / 3_600_000)
  if (hours >= 1) return `${hours} h ago`
  return `${elapsedLabel(iso, now)} ago`
}

export function officeHomeRows(input: OfficeHomeInput, now: Date): HomeRow[] {
  const rows: HomeRow[] = []
  const names = new Map(input.profiles.map((p) => [p.id, p.full_name]))
  const today = phoenixDay(now)
  const weekAhead = addCalendarDays(today, 7)
  const threeDaysAgoMs = now.getTime() - 3 * DAY_MS
  const proposalsByVersion = new Map(input.proposals.map((p) => [p.version_id, p]))

  // 1. Open problems on active jobs
  for (const p of input.problems) {
    if (p.kind !== 'problem' || p.status !== 'open' || !p.job || p.job.status !== 'active') continue
    rows.push({
      kind: 'problem',
      id: p.id,
      urgent: true,
      label: jobRowLabel(p.job),
      detail: p.reason,
      at: p.created_at,
      href: `/roadblocks?kind=problem&job=${p.job_id}`,
      action: 'Open',
    })
  }

  // 2. Material requests in Requested on active jobs
  for (const r of input.requests) {
    if (r.status !== 'requested' || !r.job || r.job.status !== 'active') continue
    const qty = formatQty(r.quantity, r.unit)
    const parts = [`${qty} ${r.description}`.trim()]
    if (r.needed_by) parts.push(`needed ${formatDayShort(r.needed_by)}`)
    rows.push({
      kind: 'material',
      id: r.id,
      urgent: true,
      label: jobRowLabel(r.job),
      detail: parts.join(' · '),
      at: r.created_at,
      href: `/roadblocks?kind=material&job=${r.job_id}`,
      action: 'Mark ordered',
    })
  }

  // 3. Tasks in Ready for review on active jobs
  for (const t of input.reviewTasks) {
    if (t.status !== 'review' || !t.job || t.job.status !== 'active') continue
    const who = t.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(', ')
    rows.push({
      kind: 'review',
      id: t.id,
      urgent: false,
      label: jobRowLabel(t.job),
      detail: who ? `${t.title} — ${who}` : t.title,
      at: t.created_at,
      href: `/jobs/${t.job.id}?tab=tasks`,
      action: 'Review',
    })
  }

  // 4. Forgot to check out (stale open time entries)
  for (const e of input.openEntries) {
    if (e.ended_at !== null || !isStale(e, now)) continue
    const who = names.get(e.user_id) ?? 'Crew member'
    const day = phoenixDay(new Date(e.started_at))
    rows.push({
      kind: 'checkout',
      id: e.id,
      urgent: true,
      label: e.job ? jobRowLabel(e.job) : who,
      detail: `${who} checked in ${formatDayShort(day)} at ${phoenixClock(e.started_at)}`,
      at: e.started_at,
      href: `/time?day=${day}`,
      action: 'Fix time',
    })
  }

  // 5. Active jobs that still need setup. Once a visit is booked or work has started, material not ordered is its own
  // row (with when the crew goes), so the setup row leaves Material out.
  for (const job of input.setupJobs) {
    if (job.status !== 'active') continue
    const orderRow = (job.hasVisit || !!job.hasCheckin) && job.unordered > 0 && !job.setup_hidden.includes('material')
    if (orderRow) {
      const items = `${job.unordered} ${job.unordered === 1 ? 'item' : 'items'} not ordered`
      const when = job.nextVisit ? ` · ${job.hasCheckin ? 'next' : 'first'} visit ${formatDayShort(phoenixDay(new Date(job.nextVisit)))}` : ''
      rows.push({ kind: 'order_material', id: job.id, urgent: false, label: jobRowLabel(job), detail: items + when,
        at: job.created_at, href: `/jobs/${job.id}?tab=materials`, action: 'Order material' })
    }
    const p = setupProgress({
      job: {
        site_address: job.site_address,
        site_contact: job.site_contact,
        scope_of_work: job.scope_of_work,
        setup_hidden: orderRow ? [...job.setup_hidden, 'material'] : job.setup_hidden,
      },
      tasks: job.tasks,
      printCount: job.printCount,
      unordered: job.unordered,
      hasVisit: job.hasVisit,
      hasCheckin: job.hasCheckin,
    })
    if (p.complete) continue
    rows.push({
      kind: 'setup',
      id: job.id,
      urgent: false,
      label: jobRowLabel(job),
      detail: `Ready ${p.ready} of ${p.total}`,
      at: job.created_at,
      href: `/jobs/${job.id}`,
      action: 'Finish setup',
    })
  }

  // 6 & 7. Bid due and Follow up (non-template, non-phase estimates). A project stays Sent after its phases are
  // accepted (accept_project_to_jobs never moves it), so a project with any decided phase has had its answer.
  const decidedProjects = new Set(input.estimates
    .filter((e) => e.parent_estimate_id && ['accepted', 'declined', 'expired'].includes(e.status))
    .map((e) => e.parent_estimate_id!))
  const signedByVersion = new Map((input.signatures ?? []).map((s) => [s.version_id, s]))
  for (const est of input.estimates) {
    if (est.is_template || est.parent_estimate_id !== null) continue

    // Signed on its link and not yet accepted: one click opens the Accept dialog with the customer's choices ticked.
    const signed = (est.status === 'sent' || est.status === 'viewed') && est.current_version_id ? signedByVersion.get(est.current_version_id) : undefined
    if (signed) {
      rows.push({
        kind: 'signed', id: est.id, urgent: false, label: estRowLabel(est), detail: `signed by ${signed.signer_name}`,
        at: signed.signed_at, href: `/estimates/${est.id}?accept=1`, action: 'Accept',
      })
      continue   // never also Follow up
    }

    if (est.status === 'draft' && est.bid_due_date && est.bid_due_date <= weekAhead) {
      const overdue = est.bid_due_date < today
      rows.push({
        kind: 'bid_due',
        id: est.id,
        urgent: overdue,
        label: estRowLabel(est),
        detail: overdue
          ? `overdue (due ${formatDayShort(est.bid_due_date)})`
          : est.bid_due_date === today
            ? 'due today'
            : `due ${formatDayShort(est.bid_due_date)}`,
        at: `${est.bid_due_date}T12:00:00Z`,
        href: `/estimates/${est.id}`,
        action: 'Open estimate',
      })
    }

    const prop = est.current_version_id ? proposalsByVersion.get(est.current_version_id) : undefined
    const snoozed = !!est.follow_up_on && est.follow_up_on > today && !(est.follow_up_at && prop?.sent_at && Date.parse(est.follow_up_at) < Date.parse(prop.sent_at))
    if ((est.status === 'sent' || est.status === 'viewed') && est.current_version_id && !decidedProjects.has(est.id) && !snoozed) {
      if (prop?.sent_at && new Date(prop.sent_at).getTime() <= threeDaysAgoMs) {
        rows.push({
          kind: 'follow_up',
          id: est.id,
          urgent: false,
          label: estRowLabel(est),
          detail: [`sent ${agoLabel(prop.sent_at, now)} with no decision`, est.follow_up_note?.trim()].filter(Boolean).join(' · '),
          at: prop.sent_at,
          href: `/estimates/${est.id}`,
          action: 'Open estimate',
        })
      }
    }
  }

  // 8. Catalog: distinct unconfirmed items on an open estimate's current version or on a line <= 90 days old
  const openVersionIds = new Set(
    input.estimates
      .filter((e) => !e.is_template && (e.status === 'draft' || e.status === 'sent' || e.status === 'viewed') && e.current_version_id)
      .map((e) => e.current_version_id!),
  )
  const ninetyDaysAgoMs = now.getTime() - 90 * DAY_MS
  const unconfirmedItemIds = new Set<string>()
  for (const line of input.catalogLines) {
    if (!line.item_id) continue
    if (openVersionIds.has(line.version_id) || new Date(line.created_at).getTime() >= ninetyDaysAgoMs) {
      unconfirmedItemIds.add(line.item_id)
    }
  }
  if (unconfirmedItemIds.size > 0) {
    const n = unconfirmedItemIds.size
    rows.push({
      kind: 'catalog',
      id: 'catalog',
      urgent: false,
      label: 'Catalog',
      detail: n === 1
        ? '1 item on recent estimates needs a device type'
        : `${n} items on recent estimates need a device type`,
      at: null,
      href: '/library/items?filter=unconfirmed',
      action: 'Review items',
    })
  }

  // 9. Over budget: an active job past its own bid hours or bid cost. A job with no estimate has no budget, so never.
  for (const job of input.costJobs) {
    const c = input.costs.get(job.id)
    if (job.status !== 'active' || !c?.hasEstimate) continue
    const parts: string[] = []
    if (c.hoursState === 'over') parts.push(`Hours ${formatHoursShort(c.actual.hours)} of ${formatHoursShort(c.bid.hours)}`)
    if (c.costState === 'over') parts.push(`Cost ${formatCents(c.actual.costCents! - c.bid.costCents)} over`)
    if (!parts.length) continue
    rows.push({
      kind: 'over_budget',
      id: job.id,
      urgent: false,
      label: jobRowLabel(job),
      detail: parts.join(' · '),
      at: null,
      href: `/jobs/${job.id}?tab=costs`,
      action: 'Open costs',
    })
  }

  // 10 & 11. Service calls: one with no live visit is Call to schedule; one whose visits are all over is Visited,
  // complete the call (with the billing it will get); a complete one still To invoice is To invoice.
  // Warranty, No charge and Invoiced calls never show once complete.
  for (const j of input.serviceJobs ?? []) {
    const label = j.customer_name ? `${jobLabel(j.job_number, j.phase_no)} ${j.customer_name}` : jobLabel(j.job_number, j.phase_no)
    const seen = j.status === 'active' && j.visits ? serviceVisits(j.visits, now) : null
    const missed = seen && !seen.nextVisit && !seen.lastVisit ? missedVisit(j.visits ?? [], now) : null
    if (missed) {
      const billing = BILLING_LABELS[j.service_billing as ServiceBilling] ?? j.service_billing
      rows.push({ kind: 'visited', id: j.id, urgent: false, label,
        detail: [j.title, missedLabel(missed), billing && `bills as ${billing}`].filter(Boolean).join(' · '),
        at: missed, href: `/jobs/${j.id}`, action: 'Complete call' })
    } else if (j.status === 'active' && (!j.visitStatuses.some((v) => v !== 'cancelled') || (seen && !seen.nextVisit && !seen.lastVisit))) {
      rows.push({ kind: 'service_call', id: j.id, urgent: false, label, detail: j.title, at: j.created_at,
        href: `/jobs/${j.id}?tab=plan&visit=new`, action: 'Schedule visit' })
    } else if (seen?.lastVisit && !seen.nextVisit) {
      const billing = BILLING_LABELS[j.service_billing as ServiceBilling] ?? j.service_billing
      rows.push({ kind: 'visited', id: j.id, urgent: false, label,
        detail: [j.title, visitedLabel(seen.lastVisit), billing && `bills as ${billing}`].filter(Boolean).join(' · '),
        at: seen.lastVisit, href: `/jobs/${j.id}`, action: 'Complete call' })
    } else if (j.status === 'complete' && j.service_billing === 'to_invoice') {
      rows.push({ kind: 'to_invoice', id: j.id, urgent: false, label, detail: j.title, at: j.completed_at,
        href: `/jobs/${j.id}`, action: 'Mark invoiced' })
    }
  }

  for (const r of input.newRequests ?? []) {
    rows.push({ kind: 'request', id: r.id, urgent: false, label: `R-${r.request_number} ${r.who}`, detail: r.what_for,
      at: r.created_at, href: `/requests?open=${r.id}`, action: 'Open' })
  }

  return rows.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1
    const ka = KIND_ORDER.indexOf(a.kind)
    const kb = KIND_ORDER.indexOf(b.kind)
    if (ka !== kb) return ka - kb
    if (a.at && b.at) return a.at.localeCompare(b.at)
    if (a.at) return -1
    if (b.at) return 1
    return a.id.localeCompare(b.id)
  })
}

export interface OnSite { userId: string; name: string; initials: string; jobId: string; job: string; since: string; blocked: boolean }

const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'

// Who is checked in now, earliest first; blocked when the task they checked in on is Blocked.
export function onSiteNow(openEntries: HomeOpenEntryRow[], profiles: HomeProfileRow[], now: Date): OnSite[] {
  const names = new Map(profiles.map((p) => [p.id, p.full_name]))
  return openEntries
    .filter((e) => e.ended_at === null && !isStale(e, now))
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .map((e) => {
      const name = names.get(e.user_id) || 'Crew member'
      return {
        userId: e.user_id,
        name,
        initials: initialsOf(name),
        jobId: e.job_id,
        job: e.job ? (e.job.title || jobLabel(e.job.job_number, e.job.phase_no)) : 'Unknown job',
        since: phoenixClock(e.started_at),
        blocked: e.task?.status === 'blocked',
      }
    })
}

export interface OpenProblem { id: string; jobId: string; label: string; reason: string; at: string; href: string; blocksWork: boolean }

// Today's problems: open problems on active jobs (the same set as To do's Problem rows), newest first.
export const openProblems = (problems: HomeProblemRow[]): OpenProblem[] =>
  problems
    .filter((p) => p.kind === 'problem' && p.status === 'open' && p.job?.status === 'active')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((p) => ({
      id: p.id, jobId: p.job_id, label: jobRowLabel(p.job!), reason: p.reason, at: p.created_at,
      href: `/roadblocks?kind=problem&job=${p.job_id}`, blocksWork: !!p.task_id,
    }))

// Proposals first sent in each of the last `weeks` Arizona weeks, oldest first (the Proposals out tile's trend line).
export function sentByWeek(proposals: HomeProposalRow[], now: Date, weeks = 8): { week: string; count: number }[] {
  const monday = mondayOfPhoenixWeek(now)
  const out = Array.from({ length: weeks }, (_, i) => ({ week: addCalendarDays(monday, (i - weeks + 1) * 7), count: 0 }))
  const first = Date.parse(`${out[0].week}T00:00:00Z`)
  for (const p of proposals) {
    if (!p.sent_at) continue
    const i = Math.floor((Date.parse(`${phoenixDay(new Date(p.sent_at))}T00:00:00Z`) - first) / (7 * DAY_MS))
    if (i >= 0 && i < weeks) out[i].count++
  }
  return out
}

// Sent, not yet accepted: what Open estimates adds up. A project row is only a heading.
export const isOpenBid = (e: Pick<HomeEstimateRow, 'is_template' | 'is_project' | 'status'>) =>
  !e.is_template && !e.is_project && (e.status === 'sent' || e.status === 'viewed')

export function thisWeek(
  estimates: HomeEstimateRow[],
  now: Date,
): { openBidsCents: number; wonThisWeekCents: number } {
  const monday = mondayOfPhoenixWeek(now)
  let openBidsCents = 0
  let wonThisWeekCents = 0

  for (const est of estimates) {
    // Like the Estimates tiles: phases and stand-alone estimates count; a project row is only a heading (value 0).
    if (isOpenBid(est)) {
      openBidsCents += est.value_cents
    } else if (!est.is_template && !est.is_project && est.status === 'accepted' && est.accepted_at && phoenixDay(new Date(est.accepted_at)) >= monday) {
      wonThisWeekCents += est.value_cents
    }
  }

  return { openBidsCents, wonThisWeekCents }
}

export async function fetchOfficeHome(db: SupabaseClient<Database>): Promise<OfficeHomeInput> {
  const [problems, requests, rawReviewTasks, openEntries, estimates, proposals, profiles, rawSetupJobs, rawCatalogLines, [costJobs, costs], rawServiceJobs, rawSignatures, flowCounts, newRequests] = await Promise.all([
    fetchAll((from, to) =>
      db
        .from('roadblocks')
        .select('id, job_id, kind, status, reason, created_at, task_id, job:jobs(id, job_number, phase_no, title, status)')
        .eq('kind', 'problem')
        .eq('status', 'open')
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('material_requests')
        .select('id, job_id, status, description, quantity, unit, needed_by, created_at, job:jobs(id, job_number, phase_no, title, status)')
        .eq('status', 'requested')
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('tasks')
        .select('id, job_id, title, status, created_at, task_assignees(user_id), job:jobs(id, job_number, phase_no, title, status)')
        .eq('status', 'review')
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('time_entries')
        .select('id, job_id, user_id, started_at, ended_at, task:tasks(status), job:jobs(id, job_number, phase_no, title, status)')
        .is('ended_at', null)
        .order('started_at')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('estimates')
        .select('id, estimate_number, title, status, is_template, is_project, parent_estimate_id, current_version_id, bid_due_date, value_cents, accepted_at, created_at, follow_up:estimate_follow_ups(follow_up_on, note, updated_at)')
        .eq('is_template', false)
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('proposals')
        .select('version_id, sent_at')
        .not('sent_at', 'is', null)
        .order('version_id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('profiles')
        .select('id, full_name, role')
        .order('full_name')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      db
        .from('jobs')
        .select(`id, job_number, phase_no, title, status, created_at, site_address, site_contact, scope_of_work, setup_hidden,
          tasks(title, status, task_assignees(user_id)), job_files(kind), job_schedules(starts_at, ends_at, status)`)
        .eq('status', 'active')
        .eq('kind', 'install')   // a service call has no setup list
        .not('setup_hidden', 'cs', '{all}')   // jobs from before slice 10 never show the list
        .eq('job_files.kind', 'print')
        .order('id')
        .range(from, to),
    ),
    // ponytail: this reads every line holding an unconfirmed item. It shrinks as the office confirms items; it moves to a count query if it gets slow.
    fetchAll((from, to) =>
      db
        .from('estimate_lines')
        .select('item_id, version_id, created_at, item:items!inner(device_type_confirmed)')
        .eq('item.device_type_confirmed', false)
        .not('item_id', 'is', null)
        .order('id')
        .range(from, to),
    ),
    // Active jobs and their costs only: a finished job never makes an Over budget row.
    fetchAll((from, to) =>
      db.from('jobs').select('id, job_number, phase_no, title, status').eq('status', 'active').order('id').range(from, to),
    ).then(async (jobs) => [jobs, await fetchJobCosts(db, jobs.map((j) => j.id))] as const),
    fetchAll((from, to) =>
      db.from('jobs').select('id, job_number, phase_no, title, status, created_at, completed_at, customer_name, service_billing, job_schedules(status, starts_at, ends_at)')
        .eq('kind', 'service').or('status.eq.active,service_billing.eq.to_invoice').order('id').range(from, to),
    ),
    fetchAll((from, to) =>
      // Only proposals sent in the last 180 days whose estimate is still waiting for its answer: the list never grows.
      db.from('proposal_signatures')
        .select('id, signer_name, signed_at, proposal:proposals!inner(version_id, sent_at, version:estimate_versions!inner(estimate:estimates!estimate_versions_estimate_id_fkey!inner(status)))')
        .gte('proposal.sent_at', new Date(Date.now() - 180 * DAY_MS).toISOString())
        .in('proposal.version.estimate.status', ['sent', 'viewed'])
        .order('id').range(from, to),
    ),
    // Per active job: material lines not covered, a visit, a check-in. Counted in the database, not line by line here.
    fetchAll((from, to) => db.rpc('job_flow_counts').order('job_id').range(from, to)),
    fetchAll((from, to) =>
      db.from('customer_requests').select('id, request_number, contact_name, what_for, created_at, customer:customers(name, company_name)')
        .eq('status', 'new').order('created_at').order('id').range(from, to),
    ),
  ])

  const reviewTasks: HomeReviewTaskRow[] = rawReviewTasks.map(({ task_assignees, ...rest }) => ({
    ...rest,
    assigneeIds: task_assignees.map((a) => a.user_id),
  }))

  const countsByJob = new Map(flowCounts.map((c) => [c.job_id, c]))
  const now = new Date()
  const setupJobs: HomeSetupJobRow[] = rawSetupJobs.map(({ tasks, job_files, job_schedules, ...rest }) => ({
    ...rest,
    nextVisit: serviceVisits(job_schedules, now).nextVisit,
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, assigneeCount: t.task_assignees.length })),
    printCount: job_files.length,
    unordered: countsByJob.get(rest.id)?.unordered_count ?? 0,
    hasVisit: countsByJob.get(rest.id)?.has_visit ?? false,
    hasCheckin: countsByJob.get(rest.id)?.has_checkin ?? false,
  }))

  const catalogLines: HomeCatalogLineRow[] = rawCatalogLines.map(({ item_id, version_id, created_at }) => ({
    item_id,
    version_id,
    created_at,
  }))

  return {
    problems: problems as HomeProblemRow[],
    requests: requests as HomeMaterialRow[],
    reviewTasks,
    openEntries: openEntries as HomeOpenEntryRow[],
    estimates: estimates.map(({ follow_up, ...e }) => ({ ...e, follow_up_on: follow_up?.follow_up_on ?? null, follow_up_note: follow_up?.note ?? '', follow_up_at: follow_up?.updated_at ?? null })),
    proposals: proposals as HomeProposalRow[],
    profiles: profiles as HomeProfileRow[],
    setupJobs,
    catalogLines,
    costJobs,
    costs,
    signatures: rawSignatures.map((r) => ({ version_id: r.proposal.version_id, signer_name: r.signer_name, signed_at: r.signed_at })),
    newRequests: newRequests.map((r) => ({ id: r.id, request_number: r.request_number, what_for: r.what_for, created_at: r.created_at,
      who: r.customer?.company_name || r.customer?.name || r.contact_name || 'Unknown caller' })),
    serviceJobs: rawServiceJobs.map(({ job_schedules, ...j }) => ({ ...j, visitStatuses: job_schedules.map((v) => v.status), visits: job_schedules })),
  }
}

// Home's Follow up buttons. Followed up: { follow_up_on, note }. Lost: { status: 'declined', lost_reason }. Undo writes
// back what was there before. The snooze and the reason live in estimate_follow_ups; the status on the estimate.
export type FollowUpPatch = Partial<Pick<Database['public']['Tables']['estimate_follow_ups']['Insert'], 'follow_up_on' | 'note' | 'lost_reason'>>
  & { status?: Database['public']['Enums']['estimate_status'] }
export async function saveFollowUp(db: SupabaseClient<Database>, estimateId: string, { status, ...patch }: FollowUpPatch): Promise<void> {
  if (Object.keys(patch).length) {
    const { error } = await db.from('estimate_follow_ups')
      .upsert({ estimate_id: estimateId, ...patch, updated_at: new Date().toISOString(), updated_by: (await db.auth.getSession()).data.session?.user.id },
        { onConflict: 'estimate_id' })
    if (error) throw error
  }
  if (status) {
    const { data, error } = await db.from('estimates').update({ status }).eq('id', estimateId).select('id')
    if (error) throw error
    if (!data.length) throw new Error('This estimate no longer exists')
  }
}
