// Office only: job costing rules, profit, and actuals fetchers.
// Never import this module from app/(tech), components/tech, app/(field), components/field, lib/field.ts, or lib/job-common.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchHoursUsed, type HoursUsedRow } from '@/lib/job-hours'
import { fetchAll } from '@/lib/paging'
import { roundCents } from '@/lib/pricing'

export type JobBaselineRow = Database['public']['Tables']['job_baseline']['Row']
export type MaterialActualRow = Database['public']['Functions']['job_material_actuals']['Returns'][number]

export type BudgetState = 'ok' | 'near' | 'over'
export const NEAR_AT = 0.9

export function budgetState(actual: number, budget: number): BudgetState {
  if (budget <= 0) return actual > 0 ? 'over' : 'ok'
  if (actual > budget) return 'over'
  if (actual >= budget * NEAR_AT) return 'near'
  return 'ok'
}

export interface SectionCost {
  sectionId: string | null
  name: string // null sectionId = 'Not on a bid section'
  bidHours: number
  usedHours: number
  hoursState: BudgetState
  bidLabourCents: number
  labourCents: number | null // null = no rate
}

export interface JobCost {
  jobId: string
  hasEstimate: boolean
  sections: SectionCost[]
  valueCents: number
  bid: { hours: number; labourCents: number; materialCents: number; costCents: number; overheadCents: number }
  actual: { hours: number; labourCents: number | null; materialCents: number; costCents: number | null }
  hoursState: BudgetState
  costState: BudgetState | null // null when labour has no rate or job has no estimate
  missingRate: boolean
  uncostedLines: number
  profitIfEndedCents: number | null // valueCents - actual.costCents, null if no estimate or cost unknown
}

export function jobCost(
  baseline: JobBaselineRow[],
  hours: HoursUsedRow[],
  material: MaterialActualRow | null,
  explicitJobId?: string,
): JobCost {
  const jobId = explicitJobId ?? baseline[0]?.job_id ?? hours[0]?.job_id ?? material?.job_id ?? ''
  const hasEstimate = baseline.length > 0
  const sorted = [...baseline].sort((a, b) => a.sort_order - b.sort_order)

  const bidHours = sorted.reduce((sum, b) => sum + Number(b.labour_hours), 0)
  const rawLabourCostCents = sorted.reduce((sum, b) => sum + b.labour_cost_cents, 0)
  const bidLabourCents = sorted.reduce((sum, b) => sum + b.labour_cost_cents + b.labour_material_cost_cents, 0)
  const bidMaterialCents = sorted.reduce((sum, b) => sum + (b.material_cost_cents - b.labour_material_cost_cents), 0)
  const bidCostCents = bidLabourCents + bidMaterialCents
  const valueCents = sorted.reduce((sum, b) => sum + b.sell_cents, 0)
  const bidOverheadCents = sorted.reduce((sum, b) => sum + b.overhead_cents, 0)

  // Owner decision 1: section rate = labour_cost_cents / labour_hours when labour_hours > 0,
  // otherwise job rate = sum(labour_cost_cents) / sum(labour_hours).
  const jobRate = bidHours > 0 ? rawLabourCostCents / bidHours : null

  const knownSections = new Set(sorted.map((b) => b.section_id))
  const hoursByKnown = new Map<string, number>()
  let nullHours = 0
  for (const h of hours) {
    if (h.section_id && knownSections.has(h.section_id)) {
      hoursByKnown.set(h.section_id, (hoursByKnown.get(h.section_id) ?? 0) + Number(h.hours))
    } else {
      nullHours += Number(h.hours)
    }
  }

  const sections: SectionCost[] = sorted.map((b) => {
    const usedHours = hoursByKnown.get(b.section_id) ?? 0
    const secBidHours = Number(b.labour_hours)
    const rate = secBidHours > 0 ? b.labour_cost_cents / secBidHours : jobRate
    const labourCents = rate === null ? null : roundCents(usedHours * rate)
    return {
      sectionId: b.section_id,
      name: b.section_name,
      bidHours: secBidHours,
      usedHours,
      hoursState: hasEstimate ? budgetState(usedHours, secBidHours) : 'ok',
      bidLabourCents: b.labour_cost_cents + b.labour_material_cost_cents,
      labourCents,
    }
  })

  if (nullHours > 0) {
    sections.push({
      sectionId: null,
      name: 'Not on a bid section',
      bidHours: 0,
      usedHours: nullHours,
      hoursState: 'ok',
      bidLabourCents: 0,
      labourCents: jobRate === null ? null : roundCents(nullHours * jobRate),
    })
  }

  const actualHours = sections.reduce((sum, s) => sum + s.usedHours, 0)
  const missingRate = jobRate === null
  const unratedUsedHours = sections.some((s) => s.usedHours > 0 && s.labourCents === null)
  const actualLabourCents = unratedUsedHours ? null : sections.reduce((sum, s) => sum + (s.labourCents ?? 0), 0)
  const actualMaterialCents = material ? Number(material.material_cost_cents) : 0
  const actualCostCents = actualLabourCents === null ? null : actualLabourCents + actualMaterialCents

  const hoursState: BudgetState = hasEstimate ? budgetState(actualHours, bidHours) : 'ok'
  const costState: BudgetState | null = !hasEstimate || actualCostCents === null ? null : budgetState(actualCostCents, bidCostCents)
  const profitIfEndedCents = !hasEstimate || actualCostCents === null ? null : valueCents - actualCostCents

  return {
    jobId,
    hasEstimate,
    sections,
    valueCents,
    bid: { hours: bidHours, labourCents: bidLabourCents, materialCents: bidMaterialCents, costCents: bidCostCents, overheadCents: bidOverheadCents },
    actual: { hours: actualHours, labourCents: actualLabourCents, materialCents: actualMaterialCents, costCents: actualCostCents },
    hoursState,
    costState,
    missingRate,
    uncostedLines: material?.uncosted_lines ?? 0,
    profitIfEndedCents,
  }
}

export interface ProfitRow {
  jobId: string
  hasEstimate: boolean
  valueCents: number | null
  bidCostCents: number | null
  actualCostCents: number | null
  profitCents: number | null
  actualOverheadCents: number | null
  marginBp: number | null // gross: (value − actual cost) ÷ value. Actual cost is labor + material, no overhead.
  netMarginBp: number | null // (value − actual cost − actual overhead) ÷ value
  bidMarginBp: number | null // gross: (value − bid cost) ÷ value
  bidNetMarginBp: number | null // the estimate's own margin: (value − bid cost − bid overhead) ÷ value
  finishedAt: string | null
}

// Actual overhead: actual cost at the estimate's overhead %, read as its bid overhead ÷ bid cost (what its pricing charged).
export const actualOverheadCents = (c: JobCost) =>
  c.actual.costCents === null ? null : c.bid.costCents === 0 ? 0 : roundCents((c.actual.costCents * c.bid.overheadCents) / c.bid.costCents)
const bp = (num: number, valueCents: number) => (valueCents === 0 ? null : Math.round((num * 10000) / valueCents))

export function profitRow(cost: JobCost, finishedAt: string | null): ProfitRow {
  if (!cost.hasEstimate) {
    return {
      jobId: cost.jobId,
      hasEstimate: false,
      valueCents: null,
      bidCostCents: null,
      actualCostCents: cost.actual.costCents,
      profitCents: null,
      actualOverheadCents: null,
      marginBp: null,
      netMarginBp: null,
      bidMarginBp: null,
      bidNetMarginBp: null,
      finishedAt,
    }
  }
  const profitCents = cost.actual.costCents === null ? null : cost.valueCents - cost.actual.costCents
  const overheadCents = actualOverheadCents(cost)
  const marginBp = profitCents === null ? null : bp(profitCents, cost.valueCents)
  const bidMarginBp = bp(cost.valueCents - cost.bid.costCents, cost.valueCents)
  return {
    jobId: cost.jobId,
    hasEstimate: true,
    valueCents: cost.valueCents,
    bidCostCents: cost.bid.costCents,
    actualCostCents: cost.actual.costCents,
    profitCents,
    actualOverheadCents: overheadCents,
    marginBp,
    netMarginBp: profitCents === null || overheadCents === null ? null : bp(profitCents - overheadCents, cost.valueCents),
    bidMarginBp,
    bidNetMarginBp: bp(cost.valueCents - cost.bid.costCents - cost.bid.overheadCents, cost.valueCents),
    finishedAt,
  }
}

export const jobCostsKey = (scope: string | readonly string[]) => ['job-costs', scope] as const

// Costs for exactly the jobs given (none given = every job). Every id given gets a cost, even with nothing recorded.
// A caller that has already read those jobs' baselines passes them in, and they aren't read again.
export async function fetchJobCosts(db: SupabaseClient<Database>, jobIds?: string[], knownBaselines?: JobBaselineRow[]): Promise<Map<string, JobCost>> {
  if (jobIds && !jobIds.length) return new Map()
  const ids = jobIds ? { p_job_ids: jobIds } : {}
  // The ids go in the URL for a table read, so 100 at a time (lib/paging.ts); the functions take them in the body.
  const chunks = jobIds ? Array.from({ length: Math.ceil(jobIds.length / 100) }, (_, i) => jobIds.slice(i * 100, i * 100 + 100)) : [null]
  const [baselines, hours, materials] = await Promise.all([
    knownBaselines ?? Promise.all(chunks.map((chunk) => fetchAll<JobBaselineRow>((from, to) => {
      const q = db.from('job_baseline').select('*')
      return (chunk ? q.in('job_id', chunk) : q).order('job_id').order('sort_order').order('id').range(from, to)
    }))).then((pages) => pages.flat()),
    fetchHoursUsed(db, jobIds),
    fetchAll<MaterialActualRow>((from, to) => db.rpc('job_material_actuals', ids).order('job_id').range(from, to)),
  ])

  const group = <T extends { job_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>()
    for (const r of rows) m.set(r.job_id, [...(m.get(r.job_id) ?? []), r])
    return m
  }
  const baselinesByJob = group(baselines)
  const hoursByJob = group(hours)
  const materialByJob = new Map(materials.map((m) => [m.job_id, m]))
  const all = jobIds ?? [...new Set([...baselinesByJob.keys(), ...hoursByJob.keys(), ...materialByJob.keys()])]
  return new Map(all.map((id) => [id, jobCost(baselinesByJob.get(id) ?? [], hoursByJob.get(id) ?? [], materialByJob.get(id) ?? null, id)]))
}

export const lastCheckoutKey = (jobIds: readonly string[]) => ['job-last-checkout', jobIds] as const

// Each job's finish date: its last check-out, summed in the database. Jobs with none are absent.
export async function fetchLastCheckouts(db: SupabaseClient<Database>, jobIds: string[]): Promise<Map<string, string>> {
  if (!jobIds.length) return new Map()
  const rows = await fetchAll((from, to) => db.rpc('job_last_checkout', { p_job_ids: jobIds }).order('job_id').range(from, to))
  return new Map(rows.map((r) => [r.job_id, r.last_checkout]))
}

// The Profit totals row: only jobs with both a value and a known cost add up, so value − actual cost = gross profit.
// leftOut names the jobs that don't (no estimate, or no labour rate).
export function profitTotals(rows: ProfitRow[]) {
  const known = rows.filter((r) => r.valueCents !== null && r.actualCostCents !== null)
  const add = (f: (r: ProfitRow) => number | null) => known.reduce((a, r) => a + (f(r) ?? 0), 0)
  const valueCents = add((r) => r.valueCents)
  const actualCostCents = add((r) => r.actualCostCents)
  const overheadCents = add((r) => r.actualOverheadCents)
  return {
    valueCents,
    bidCostCents: add((r) => r.bidCostCents),
    actualCostCents,
    actualOverheadCents: overheadCents,
    profitCents: valueCents - actualCostCents,
    marginBp: bp(valueCents - actualCostCents, valueCents),
    netMarginBp: bp(valueCents - actualCostCents - overheadCents, valueCents),
    leftOut: rows.filter((r) => !known.includes(r)).map((r) => r.jobId),
  }
}

export const isOver = (c: JobCost) => c.hasEstimate && (c.hoursState === 'over' || c.costState === 'over')
// The word a job carries on the dashboard: the worse of its hours and cost. No estimate, no word.
export function jobState(c: JobCost): BudgetState | null {
  if (!c.hasEstimate) return null
  if (isOver(c)) return 'over'
  return c.hoursState === 'near' || c.costState === 'near' ? 'near' : 'ok'
}

const DAY_MS = 86_400_000
export const inLastDays = (iso: string | undefined, days: number, now: Date) => !!iso && new Date(iso).getTime() >= now.getTime() - days * DAY_MS

export function costTiles(
  jobs: { id: string; status: Database['public']['Enums']['job_status'] }[],
  costs: Map<string, JobCost>,
  finished: Map<string, string>,
  now: Date,
) {
  let activeValueCents = 0, activeCostCents = 0, costUnknown = 0, overCount = 0
  const recent: ProfitRow[] = []
  for (const j of jobs) {
    const c = costs.get(j.id)
    if (!c) continue
    if (j.status === 'active') {
      activeValueCents += c.valueCents
      if (c.actual.costCents === null) costUnknown++
      else activeCostCents += c.actual.costCents
      if (isOver(c)) overCount++
    } else if (j.status === 'complete' && inLastDays(finished.get(j.id), 90, now)) {
      recent.push(profitRow(c, finished.get(j.id)!))
    }
  }
  const t = profitTotals(recent)
  return { activeValueCents, activeCostCents, costUnknown, overCount, marginBp: t.marginBp, netMarginBp: t.netMarginBp }
}

// Over first, then Near, then by cost to date as a share of bid cost, highest first; unknown shares last.
export function runningOrder(costs: JobCost[]): JobCost[] {
  const rank = (c: JobCost) => ({ over: 0, near: 1, ok: 2 })[jobState(c) ?? 'ok']
  const share = (c: JobCost) => (c.hasEstimate && c.actual.costCents !== null && c.bid.costCents > 0 ? c.actual.costCents / c.bid.costCents : -1)
  return [...costs].sort((a, b) => rank(a) - rank(b) || share(b) - share(a))
}

// "Billed to date", typed by the office when it invoices in Jobber. Office only (job_billed's row-level security).
export type JobBilledRow = Pick<Database['public']['Tables']['job_billed']['Row'], 'job_id' | 'billed_cents' | 'as_of'>
export const jobBilledKey = (scope: string) => ['job-billed', scope] as const

export async function fetchJobBilled(db: SupabaseClient<Database>, jobId?: string): Promise<Map<string, JobBilledRow>> {
  const rows = await fetchAll<JobBilledRow>((from, to) => {
    const q = db.from('job_billed').select('job_id, billed_cents, as_of')
    return (jobId ? q.eq('job_id', jobId) : q).order('job_id').range(from, to)
  })
  return new Map(rows.map((r) => [r.job_id, r]))
}

export async function saveJobBilled(db: SupabaseClient<Database>, row: JobBilledRow): Promise<void> {
  const { error } = await db.from('job_billed').upsert(row, { onConflict: 'job_id' })
  if (error) throw error
}

type TaskStatus = Database['public']['Enums']['task_status']

// Work done from tasks, weighted by each bid section's hours. A task counts whole when done or in review, else its
// progress share (capped at 1) when it tracks one, else 0. Tasks with no section, or one not in the bid, are ignored;
// a bid section with no tasks counts as 0 done. Null when there is no weight (no estimate, or no bid hours).
export function workDonePct(
  tasks: { section_id: string | null; status: TaskStatus; progress_done: number; progress_total: number | null }[],
  baseline: Pick<JobBaselineRow, 'section_id' | 'labour_hours'>[],
): number | null {
  const weight = baseline.reduce((a, b) => a + Number(b.labour_hours), 0)
  if (weight <= 0) return null
  let done = 0
  for (const b of baseline) {
    const fractions = tasks.filter((t) => t.section_id === b.section_id).map((t) =>
      t.status === 'done' || t.status === 'review' ? 1 : t.progress_total ? Math.min(t.progress_done / t.progress_total, 1) : 0)
    if (fractions.length) done += (Number(b.labour_hours) * fractions.reduce((a, f) => a + f, 0)) / fractions.length
  }
  return done / weight
}

export const COST_AHEAD_POINTS = 15

export interface WipRow {
  jobId: string; valueCents: number; bidCostCents: number; costToDateCents: number | null
  costPct: number | null; workPct: number | null; earnedCents: number | null
  billedCents: number | null; overUnderCents: number | null; costAhead: boolean
}

// Earned on cost (owner decision 3): value × cost to date ÷ bid cost, capped at 100 %. Over/under: billed − earned.
export function wipRow(cost: JobCost, workPct: number | null, billed: { billed_cents: number } | null): WipRow {
  const actual = cost.actual.costCents
  const costPct = cost.bid.costCents > 0 && actual !== null ? Math.min(actual / cost.bid.costCents, 1) : null
  const earnedCents = costPct === null ? null : roundCents(cost.valueCents * costPct)
  const billedCents = billed ? Number(billed.billed_cents) : null
  return {
    jobId: cost.jobId, valueCents: cost.valueCents, bidCostCents: cost.bid.costCents, costToDateCents: actual,
    costPct, workPct, earnedCents, billedCents,
    overUnderCents: billedCents === null || earnedCents === null ? null : billedCents - earnedCents,
    // in whole points, so float noise (0.45 − 0.3) never decides the flag
    costAhead: costPct !== null && workPct !== null && Math.round((costPct - workPct) * 1e6) >= COST_AHEAD_POINTS * 1e4,
  }
}

export type WipTask = Parameters<typeof workDonePct>[0][number] & { job_id: string }
export const wipTasksKey = ['wip-tasks'] as const

// Tasks on active jobs, for work done.
export async function fetchWipTasks(db: SupabaseClient<Database>): Promise<WipTask[]> {
  const rows = await fetchAll((from, to) => db.from('tasks')
    .select('job_id, section_id, status, progress_done, progress_total, job:jobs!inner(status)')
    .eq('job.status', 'active').order('id').range(from, to))
  return rows.map(({ job_id, section_id, status, progress_done, progress_total }) => ({ job_id, section_id, status, progress_done, progress_total }))
}

// The bid sections as workDonePct weighs them, from a job's cost (the null row is not a bid section).
export const bidSections = (c: JobCost) =>
  c.sections.filter((s) => s.sectionId !== null).map((s) => ({ section_id: s.sectionId!, labour_hours: s.bidHours }))
