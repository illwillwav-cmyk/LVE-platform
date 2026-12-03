import { describe, expect, it } from 'vitest'
import type { Database } from './database.types'
import { bidSections, budgetState, COST_AHEAD_POINTS, costTiles, fetchJobCosts, jobCost, NEAR_AT, profitRow, profitTotals, runningOrder, wipRow, workDonePct } from './job-costing'

type BaselineRow = Database['public']['Tables']['job_baseline']['Row']

const baseRow = (over: Partial<BaselineRow> = {}): BaselineRow => ({
  id: 'b1',
  change_order_id: null,
  job_id: 'j1',
  section_id: 's1',
  section_name: 'Cameras',
  sort_order: 1,
  is_alternate: false,
  material_cost_cents: 5000,
  labour_material_cost_cents: 0,
  labour_material_sell_cents: 0,
  labour_cost_cents: 4000,
  labour_hours: 4,
  overhead_cents: 0,
  material_sell_cents: 6500,
  labour_sell_cents: 5500,
  sell_cents: 12000,
  created_at: '2026-11-28T00:00:00Z',
  ...over,
})

describe('budgetState', () => {
  it('classifies ok, near (90%), and over (>100%)', () => {
    expect(NEAR_AT).toBe(0.9)
    expect(budgetState(89, 100)).toBe('ok')
    expect(budgetState(90, 100)).toBe('near')
    expect(budgetState(100, 100)).toBe('near')
    expect(budgetState(101, 100)).toBe('over')
  })

  it('handles 0 budget without NaN or Infinity', () => {
    expect(budgetState(0, 0)).toBe('ok')
    expect(budgetState(2, 0)).toBe('over')
  })
})

describe('jobCost', () => {
  it('an approved change order\'s rows add to the job value and bid hours', () => {
    const cost = jobCost([
      baseRow({ section_id: 's1', labour_hours: 10, sell_cents: 100000 }),
      baseRow({ id: 'b2', section_id: 's9', sort_order: 2, labour_hours: 3, sell_cents: 50000, change_order_id: 'co1' }),
    ], [], null)
    expect(cost.valueCents).toBe(150000)
    expect(cost.bid.hours).toBe(13)
  })
  it('uses each section rate, falls back to job rate for 0-hour sections and null row', () => {
    const baseline = [
      baseRow({ section_id: 's2', section_name: 'Access', sort_order: 2, labour_hours: 0, labour_cost_cents: 0, material_cost_cents: 1000, sell_cents: 2000 }),
      baseRow({ section_id: 's1', section_name: 'Cameras', sort_order: 1, labour_hours: 10, labour_cost_cents: 60000, material_cost_cents: 20000, sell_cents: 100000 }),
    ]
    const hours = [
      { job_id: 'j1', section_id: 's1', hours: 9 },
      { job_id: 'j1', section_id: 's2', hours: 1 },
      { job_id: 'j1', section_id: null, hours: 1.5 },
      { job_id: 'j1', section_id: 'unaccepted-alt', hours: 0.5 },
    ]
    const cost = jobCost(baseline, hours, { job_id: 'j1', material_cost_cents: 18000, uncosted_lines: 1 })

    expect(cost.hasEstimate).toBe(true)
    // Sorted by sort_order, null row last
    expect(cost.sections.map((s) => s.sectionId)).toEqual(['s1', 's2', null])
    // s1 rate = 60000 / 10 = 6000 cents/h -> 9h = 54000, 9/10 = near
    expect(cost.sections[0]).toMatchObject({ usedHours: 9, labourCents: 54000, hoursState: 'near' })
    // s2 has 0 bid hours -> uses job rate (6000 cents/h) -> 1h = 6000, hoursState = over
    expect(cost.sections[1]).toMatchObject({ usedHours: 1, labourCents: 6000, hoursState: 'over' })
    // null + unknown section both land in "Not on a bid section" -> 2h * 6000 = 12000
    expect(cost.sections[2]).toMatchObject({ name: 'Not on a bid section', usedHours: 2, labourCents: 12000 })
    expect(cost.bid).toEqual({ hours: 10, labourCents: 60000, materialCents: 21000, costCents: 81000, overheadCents: 0 })
    expect(cost.actual).toEqual({ hours: 12, labourCents: 72000, materialCents: 18000, costCents: 90000 })
    expect(cost.hoursState).toBe('over')
    expect(cost.costState).toBe('over')
    expect(cost.missingRate).toBe(false)
    expect(cost.uncostedLines).toBe(1)
    expect(cost.profitIfEndedCents).toBe(102000 - 90000)
  })

  it('sets missingRate and costState=null when bid has 0 labour hours and time is logged', () => {
    const baseline = [baseRow({ labour_hours: 0, labour_cost_cents: 0, material_cost_cents: 10000, sell_cents: 15000 })]
    const cost = jobCost(baseline, [{ job_id: 'j1', section_id: 's1', hours: 2 }], { job_id: 'j1', material_cost_cents: 5000, uncosted_lines: 0 })
    expect(cost.missingRate).toBe(true)
    expect(cost.actual.labourCents).toBeNull()
    expect(cost.actual.costCents).toBeNull()
    expect(cost.costState).toBeNull()
    expect(cost.hoursState).toBe('over')
    expect(cost.profitIfEndedCents).toBeNull()
  })

  it('subtracts labour_material_cost_cents from bid material and adds it to bid labour', () => {
    const baseline = [baseRow({ material_cost_cents: 10000, labour_material_cost_cents: 1500, labour_cost_cents: 4000, labour_hours: 4 })]
    const cost = jobCost(baseline, [], null)
    expect(cost.bid.materialCents).toBe(8500)
    expect(cost.bid.labourCents).toBe(5500)
    expect(cost.bid.costCents).toBe(14000)
    expect(cost.sections[0].bidLabourCents).toBe(5500)
  })

  it('handles a no-estimate job (empty baseline) with actuals and no over-budget state', () => {
    const withHours = jobCost([], [{ job_id: 'j3', section_id: null, hours: 3 }], { job_id: 'j3', material_cost_cents: 4500, uncosted_lines: 0 }, 'j3')
    expect(withHours.hasEstimate).toBe(false)
    expect(withHours.jobId).toBe('j3')
    expect(withHours.actual.hours).toBe(3)
    expect(withHours.actual.materialCents).toBe(4500)
    expect(withHours.actual.labourCents).toBeNull()
    expect(withHours.actual.costCents).toBeNull()
    expect(withHours.hoursState).toBe('ok')
    expect(withHours.costState).toBeNull()
    expect(withHours.profitIfEndedCents).toBeNull()
    expect(withHours.sections).toHaveLength(1)
    expect(withHours.sections[0].hoursState).toBe('ok')

    const materialOnly = jobCost([], [], { job_id: 'j3', material_cost_cents: 4500, uncosted_lines: 0 }, 'j3')
    expect(materialOnly.hasEstimate).toBe(false)
    expect(materialOnly.actual.costCents).toBe(4500)
    expect(materialOnly.hoursState).toBe('ok')
    expect(materialOnly.costState).toBeNull()
  })
})

describe('profitRow', () => {
  it('computes gross profit and margins in basis points', () => {
    const cost = jobCost(
      [baseRow({ sell_cents: 100000, material_cost_cents: 30000, labour_cost_cents: 30000, labour_hours: 10, overhead_cents: 6000 })],
      [{ job_id: 'j1', section_id: 's1', hours: 8 }],
      { job_id: 'j1', material_cost_cents: 26000, uncosted_lines: 0 },
    )
    // actual labour = 8 * 3000 = 24000, actual cost = 50000, profit = 50000 (5000 bp), bid profit = 40000 (4000 bp).
    // Overhead 6000 on a 60000 bid cost = 10%, so actual overhead 5000: net 4500 bp; bid net (100000 − 60000 − 6000) = 3400 bp.
    expect(profitRow(cost, '2026-11-28T17:00:00Z')).toEqual({
      jobId: 'j1',
      hasEstimate: true,
      valueCents: 100000,
      bidCostCents: 60000,
      actualCostCents: 50000,
      profitCents: 50000,
      actualOverheadCents: 5000,
      marginBp: 5000,
      netMarginBp: 4500,
      bidMarginBp: 4000,
      bidNetMarginBp: 3400,
      finishedAt: '2026-11-28T17:00:00Z',
    })
  })

  it('returns null margins when value is 0 or job has no estimate', () => {
    const zeroVal = jobCost([baseRow({ sell_cents: 0 })], [], null)
    const pz = profitRow(zeroVal, null)
    expect(pz.marginBp).toBeNull()
    expect(pz.bidMarginBp).toBeNull()
    expect(pz.netMarginBp).toBeNull()
    expect(pz.bidNetMarginBp).toBeNull()

    const noEst = jobCost([], [], { job_id: 'j3', material_cost_cents: 2000, uncosted_lines: 0 }, 'j3')
    expect(profitRow(noEst, '2026-11-28T17:00:00Z')).toEqual({
      jobId: 'j3',
      hasEstimate: false,
      valueCents: null,
      bidCostCents: null,
      actualCostCents: 2000,
      profitCents: null,
      actualOverheadCents: null,
      marginBp: null,
      netMarginBp: null,
      bidMarginBp: null,
      bidNetMarginBp: null,
      finishedAt: '2026-11-28T17:00:00Z',
    })
  })
})

describe('profitTotals and costTiles', () => {
  const NOW = new Date('2026-11-29T12:00:00Z')
  const DAY = 86_400_000
  const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString()
  // 10 h bid at $60/h + $200 material, sells $1,000. 8 h used = $480 + material.
  const cost = (id: string, used: number, materialCents: number, rated = true) => jobCost(
    [baseRow({ job_id: id, section_id: `s-${id}`, labour_hours: rated ? 10 : 0, labour_cost_cents: rated ? 60000 : 0, material_cost_cents: 20000, sell_cents: 100000 })],
    used ? [{ job_id: id, section_id: `s-${id}`, hours: used }] : [],
    { job_id: id, material_cost_cents: materialCents, uncosted_lines: 0 }, id)

  it('totals profit rows and leaves unknown costs out of the margin', () => {
    const a = profitRow(cost('a', 8, 20000), null) // cost 68000, profit 32000
    const b = profitRow(cost('b', 2, 0, false), null) // no rate: cost unknown
    const c = profitRow(jobCost([], [], { job_id: 'c', material_cost_cents: 5000, uncosted_lines: 0 }, 'c'), null) // no estimate
    // Only jobs with a value and a known cost add up, so value − actual cost = gross profit on the totals row.
    expect(profitTotals([a, b, c])).toEqual({
      valueCents: 100000, bidCostCents: 80000, actualCostCents: 68000, actualOverheadCents: 0, profitCents: 32000,
      marginBp: 3200, netMarginBp: 3200, leftOut: ['b', 'c'],
    })
    expect(profitTotals([]).marginBp).toBeNull()
    expect(profitTotals([]).netMarginBp).toBeNull()
  })

  it('takes actual overhead at the estimate\'s overhead % for the net margin, value-weighted', () => {
    const withOverhead = (id: string, overhead: number) => jobCost(
      [baseRow({ job_id: id, section_id: `s-${id}`, labour_hours: 10, labour_cost_cents: 60000, material_cost_cents: 20000, overhead_cents: overhead, sell_cents: 100000 })],
      [{ job_id: id, section_id: `s-${id}`, hours: 10 }], { job_id: id, material_cost_cents: 20000, uncosted_lines: 0 }, id)
    const a = profitRow(withOverhead('a', 8000), null) // 10%: actual cost 80000, overhead 8000
    const b = profitRow(withOverhead('b', 0), null) // no overhead: net = gross
    expect(b.netMarginBp).toBe(b.marginBp)
    expect(profitTotals([a, b])).toMatchObject({ actualOverheadCents: 8000, marginBp: 2000, netMarginBp: 1600 }) // (200000 − 160000 − 8000) ÷ 200000
  })

  it('tiles: active value and cost to date, over count, and the 90-day margin', () => {
    const costs = new Map([
      ['run1', cost('run1', 11, 0)], // hours over
      ['run2', cost('run2', 2, 0, false)], // no rate: cost to date part unknown
      ['run3', cost('run3', 1, 1000)],
      ['noest', jobCost([], [{ job_id: 'noest', section_id: null, hours: 3 }], null, 'noest')],
      ['fin89', cost('fin89', 8, 20000)], // profit 32000 of 100000
      ['fin90', cost('fin90', 10, 20000)], // exactly 90 days: in. profit 20000
      ['fin91', cost('fin91', 1, 0)], // outside the window
      ['finNoRate', cost('finNoRate', 1, 0, false)], // no rate: left out of the margin
    ])
    const jobs = [
      { id: 'run1', status: 'active' as const }, { id: 'run2', status: 'active' as const }, { id: 'run3', status: 'active' as const },
      { id: 'noest', status: 'active' as const }, { id: 'fin89', status: 'complete' as const }, { id: 'fin90', status: 'complete' as const },
      { id: 'fin91', status: 'complete' as const }, { id: 'finNoRate', status: 'complete' as const }, { id: 'gone', status: 'cancelled' as const },
    ]
    const finished = new Map([['fin89', ago(89)], ['fin90', ago(90)], ['fin91', ago(91)], ['finNoRate', ago(1)]])
    expect(costTiles(jobs, costs, finished, NOW)).toEqual({
      activeValueCents: 300000,
      activeCostCents: 66000 + 7000, // run1 11h × $60, run3 1h × $60 + $10; run2 and noest unknown
      costUnknown: 2,
      overCount: 2, // run1 over its hours; run2 has 0 bid hours and 2 used
      marginBp: 2600, // (32000 + 20000) ÷ 200000
      netMarginBp: 2600, // no overhead on these bids
    })
  })

  it('orders running jobs Over, then Near, then by cost to date share of bid', () => {
    const costs = [cost('low', 1, 0), cost('over', 11, 0), cost('high', 7, 0), cost('near', 9, 0),
      jobCost([], [], null, 'noest'), cost('norate', 0, 0, false)]
    expect(runningOrder(costs).map((c) => c.jobId)).toEqual(['over', 'near', 'high', 'low', 'norate', 'noest'])
  })
})

describe('WIP', () => {
  type T = Parameters<typeof workDonePct>[0][number]
  const task = (section_id: string | null, status: T['status'], progress_done = 0, progress_total: number | null = null): T =>
    ({ section_id, status, progress_done, progress_total })

  it('work done: done and review count whole, progress counts its share, untracked to-do counts 0, weighted by bid hours', () => {
    const baseline = [baseRow({ section_id: 's1', labour_hours: 30 }), baseRow({ section_id: 's2', labour_hours: 10 })]
    const tasks = [
      task('s1', 'done'), task('s1', 'in_progress', 6, 15), task('s1', 'todo'), // s1: (1 + 0.4 + 0) ÷ 3
      task('s2', 'review'), task('s2', 'in_progress', 20, 15), // s2: (1 + 1 capped) ÷ 2
      task(null, 'done'), task('not-in-bid', 'done'), // no section, or a section not in the bid: ignored
    ]
    // (30 × 1.4/3 + 10 × 1) ÷ 40 = (14 + 10) ÷ 40
    expect(workDonePct(tasks, baseline)).toBeCloseTo(0.6, 10)
    // the WIP tab weighs the same sections from the job's cost, with time off the bid left out
    const cost = jobCost(baseline.map((b, i) => ({ ...b, id: `b${i}` })), [{ job_id: 'j1', section_id: null, hours: 3 }], null)
    expect(workDonePct(tasks, bidSections(cost))).toBeCloseTo(0.6, 10)
  })

  it('work done is null with no weight: no estimate, or every section bid at 0 hours', () => {
    expect(workDonePct([task(null, 'done')], [])).toBeNull()
    expect(workDonePct([task('s1', 'done')], [baseRow({ labour_hours: 0 })])).toBeNull()
  })

  // Bid cost $800 (10 h at $60 + $200 material), value $1,000.
  const c = (hours: number, materialCents = 0) => jobCost(
    [baseRow({ labour_hours: 10, labour_cost_cents: 60000, material_cost_cents: 20000, sell_cents: 100000 })],
    [{ job_id: 'j1', section_id: 's1', hours }], { job_id: 'j1', material_cost_cents: materialCents, uncosted_lines: 0 })

  it('cost percent is capped at 100% and earns on value; over/under is billed less earned', () => {
    // 6 h = $360 of $800 = 45%: earned $450
    expect(wipRow(c(6), 0.3, { billed_cents: 50000 })).toEqual({
      jobId: 'j1', valueCents: 100000, bidCostCents: 80000, costToDateCents: 36000, costPct: 0.45, workPct: 0.3,
      earnedCents: 45000, billedCents: 50000, overUnderCents: 5000, costAhead: true,
    })
    expect(wipRow(c(6), 0.3, { billed_cents: 40000 }).overUnderCents).toBe(-5000) // billed behind
    const over = wipRow(c(20), 1, null) // $1,200 of $800
    expect(over).toMatchObject({ costPct: 1, earnedCents: 100000, billedCents: null, overUnderCents: null, costAhead: false })
  })

  it('cost ahead of work at 15 points, not at 14', () => {
    expect(wipRow(c(6), 0.31, null).costAhead).toBe(false) // 14 points
    expect(wipRow(c(6), 0.3, null).costAhead).toBe(true) // 15 points
    expect(wipRow(c(6), null, null).costAhead).toBe(false)
    expect(COST_AHEAD_POINTS).toBe(15)
  })

  it('a job with no estimate or no labour rate has no cost percent, nothing earned', () => {
    const noEst = wipRow(jobCost([], [{ job_id: 'j3', section_id: null, hours: 2 }], null, 'j3'), null, { billed_cents: 1000 })
    expect(noEst).toMatchObject({ costPct: null, workPct: null, earnedCents: null, billedCents: 1000, overUnderCents: null, costAhead: false })
  })
})

describe('fetchJobCosts', () => {
  // A fake db that records what each read was asked for.
  const calls: { what: string; ids: unknown }[] = []
  const chain = (what: string, ids: unknown, rows: unknown[]) => {
    const c: Record<string, unknown> = {}
    c.select = () => c
    c.order = () => c
    c.in = (_col: string, v: string[]) => { calls.push({ what, ids: v }); return c }
    c.range = async () => ({ data: rows, error: null })
    if (ids !== undefined) calls.push({ what, ids })
    return c
  }
  const db = {
    from: (t: string) => chain(t, undefined, []),
    rpc: (fn: string, args: { p_job_ids?: string[] }) => chain(fn, args.p_job_ids, []),
  } as unknown as Parameters<typeof fetchJobCosts>[0]

  it('asks the database for only the jobs it is given, baseline 100 ids at a time', async () => {
    calls.length = 0
    const ids = Array.from({ length: 150 }, (_, i) => `j${i}`)
    const got = await fetchJobCosts(db, ids)
    expect(calls.filter((c) => c.what === 'job_hours_used').map((c) => c.ids)).toEqual([ids])
    expect(calls.filter((c) => c.what === 'job_material_actuals').map((c) => c.ids)).toEqual([ids])
    expect(calls.filter((c) => c.what === 'job_baseline').map((c) => (c.ids as string[]).length)).toEqual([100, 50])
    expect(got.size).toBe(150) // every job asked for has a cost, even with nothing recorded
  })

  it('asks nothing for no jobs', async () => {
    calls.length = 0
    expect((await fetchJobCosts(db, [])).size).toBe(0)
    expect(calls).toEqual([])
  })
})
