import { describe, expect, it } from 'vitest'
import {
  backlogByJob, formatCentsShort, hoursByTech, hoursWithin, jobsAtRisk, laborBidVsActual, weeklyHours, laborFigure, margins, moneySummary, teamWeek, weekStartOf,
  type DashEntry, type DashJob, type DashProfile, type DashVisit,
} from '@/lib/dashboard'
import type { HomeEstimateRow } from '@/lib/home'
import { jobCost, type JobBaselineRow } from '@/lib/job-costing'
import { sumMoney, type Money } from '@/lib/pricing'

const NOW = new Date('2026-12-02T17:00:00Z') // Wed Dec 2, 2026 10:00 AM Arizona; the week starts Mon Nov 30
const WEEK = '2026-11-30'

const base = (over: Partial<JobBaselineRow> = {}): JobBaselineRow => ({
  id: 'b1', change_order_id: null, job_id: 'j1', section_id: 's1', section_name: 'Cameras', sort_order: 1, is_alternate: false,
  material_cost_cents: 5000, labour_material_cost_cents: 0, labour_material_sell_cents: 0, labour_cost_cents: 40000, labour_hours: 10,
  overhead_cents: 0, material_sell_cents: 6500, labour_sell_cents: 5500, sell_cents: 120000, created_at: '2026-11-28T00:00:00Z', ...over,
})
const job = (id: string, n: number, status: DashJob['status'] = 'active'): DashJob => ({ id, job_number: n, phase_no: null, title: `Job ${n}`, status })
const entry = (user: string, start: string, end: string | null, jobId = 'j1', section: string | null = 's1'): DashEntry =>
  ({ job_id: jobId, user_id: user, started_at: start, ended_at: end, task: section ? { section_id: section } : null })
const profiles: DashProfile[] = [
  { id: 'u1', full_name: 'Dev Tech', role: 'tech' },
  { id: 'u2', full_name: 'Ann Lead', role: 'supervisor' },
  { id: 'o1', full_name: 'Office', role: 'office' },
]

it('the week starts on the Arizona Monday', () => {
  expect(weekStartOf(NOW)).toBe(WEEK)
  expect(weekStartOf(new Date('2026-12-07T06:30:00Z'))).toBe(WEEK) // Sun Dec 6, 11:30 PM Arizona
})

describe('laborBidVsActual', () => {
  const jobs = [job('j1', 1001), job('j2', 1002), job('j3', 1003), job('j4', 1004, 'complete')]
  // j1 over (12 of 10 h), j2 under (2 of 8 h), j3 no estimate (5 h), j4 complete (left out)
  const b1 = [base()], b2 = [base({ id: 'b2', job_id: 'j2', labour_hours: 8, labour_cost_cents: 40000 })]
  const costs = new Map([
    ['j1', jobCost(b1, [{ job_id: 'j1', section_id: 's1', hours: 12 }], null, 'j1')],
    ['j2', jobCost(b2, [{ job_id: 'j2', section_id: 's1', hours: 2 }], null, 'j2')],
    ['j3', jobCost([], [{ job_id: 'j3', section_id: null, hours: 5 }], null, 'j3')],
    ['j4', jobCost(b1, [{ job_id: 'j4', section_id: 's1', hours: 50 }], null, 'j4')],
  ])

  it('uses the same jobCost as /costs, worst first, and a job with no estimate shows hours only', () => {
    const { rows } = laborBidVsActual(jobs, costs, [], [], WEEK, NOW)
    expect(rows.map((r) => [r.label, r.bidHours, r.usedHours, r.share, r.over, r.hasEstimate])).toEqual([
      ['J-1001 Job 1001', 10, 12, 1.2, true, true],
      ['J-1002 Job 1002', 8, 2, 0.25, false, true],
      ['J-1003 Job 1003', 0, 5, null, false, false],
    ])
    expect(rows[0].usedHours).toBe(costs.get('j1')!.actual.hours)
  })

  it('says No bid hours for an estimate without labour hours, No estimate only when there is none', () => {
    const noBid = new Map([['j1', jobCost([base({ labour_hours: 0, labour_cost_cents: 0 })], [{ job_id: 'j1', section_id: 's1', hours: 3 }], null, 'j1')], ['j3', costs.get('j3')!]])
    const hrs = (h: number) => `${h} h`
    expect(laborBidVsActual([job('j1', 1001), job('j3', 1003)], noBid, [], [], WEEK, NOW).rows.map((r) => laborFigure(r, hrs)))
      .toEqual(['5 h · No estimate', '3 h · No bid hours'])
    expect(laborFigure(laborBidVsActual(jobs, costs, [], [], WEEK, NOW).rows[0], hrs)).toBe('12 h of 10 h (120%)')
  })

  it('totals this week\'s hours and prices them at the bid rate, flagging hours with no rate', () => {
    const entries = [
      entry('u1', '2026-11-30T15:00:00Z', '2026-11-30T19:00:00Z'), // 4 h on j1 at $40/h
      entry('u1', '2026-11-29T15:00:00Z', '2026-11-29T19:00:00Z'), // last week: not counted
      entry('u2', '2026-12-01T15:00:00Z', '2026-12-01T17:00:00Z', 'j3', null), // 2 h on j3, no rate
    ]
    const s = laborBidVsActual(jobs, costs, [...b1, ...b2], entries, WEEK, NOW)
    expect(s.weekHours).toBe(6)
    expect(s.weekLabourCents).toBe(16000)
    expect(s.weekUnrated).toBe(true)
  })
})

describe('teamWeek', () => {
  const visit = (id: string, startsAt: string, users: string[], over: Partial<DashVisit> = {}): DashVisit => ({
    id, job_id: 'j1', starts_at: startsAt, ends_at: new Date(new Date(startsAt).getTime() + 30 * 60_000).toISOString(), all_day: false, status: 'scheduled',
    job: { job_number: 1001, phase_no: 2, title: 'Lobby' }, job_schedule_assignees: users.map((user_id) => ({ user_id })), ...over,
  })

  it('puts techs and supervisors down the side and each visit on its Arizona day, 11:30 pm included', () => {
    const { days, rows } = teamWeek([
      visit('v1', '2026-12-01T06:30:00Z', ['u1']), // Mon Nov 30, 11:30 PM Arizona (Tuesday in UTC)
      visit('v2', '2026-12-02T15:00:00Z', ['u1', 'u2']), // Wed 8:00 AM
      visit('v3', '2026-12-03T15:00:00Z', ['u2'], { status: 'cancelled' }),
      visit('v4', '2026-12-05T07:00:00Z', ['u2'], { all_day: true }), // Sat
    ], profiles, WEEK)
    expect(days).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(rows.map((r) => r.name)).toEqual(['Ann Lead', 'Dev Tech'])
    const dev = rows[1].cells
    expect(dev[0].visits).toEqual([{ jobId: 'j1', label: 'J-1001-2', time: '11:30 PM' }])
    expect(dev[1]).toMatchObject({ visits: [], free: true })
    expect(dev[2].visits[0].time).toBe('8:00 AM')
    const ann = rows[0].cells
    expect(ann[3]).toMatchObject({ visits: [], free: true }) // the cancelled visit leaves the day free
    expect(ann[5]).toMatchObject({ visits: [{ time: 'All day' }], free: false })
    expect(ann[6]).toMatchObject({ visits: [], free: false }) // Sunday is never shaded Free
  })

  it('marks every Arizona day a visit covers busy, from a Sunday before the week to Tuesday', () => {
    const v = visit('v5', '2026-11-29T15:00:00Z', ['u1'], { ends_at: '2026-12-02T00:00:00Z' }) // Sun Nov 29 8 AM – Tue Dec 1 5 PM
    const dev = teamWeek([v], profiles, WEEK).rows[1].cells
    expect(dev.slice(0, 3).map((c) => [c.free, c.visits.map((x) => x.time)])).toEqual([[false, ['cont.']], [false, ['cont.']], [true, []]])
    // a visit ending at midnight leaves the next day free
    const late = visit('v6', '2026-12-02T03:00:00Z', ['u1'], { ends_at: '2026-12-02T07:00:00Z' }) // Tue 8 PM – Wed 12 AM
    expect(teamWeek([late], profiles, WEEK).rows[1].cells.slice(1, 3).map((c) => c.free)).toEqual([false, true])
  })
})

describe('hoursByTech', () => {
  it('flags overtime past the Field rules line when it is not 40', () => {
    const week = [entry('u1', '2026-11-30T13:00:00Z', '2026-12-01T05:00:00Z'), entry('u1', '2026-12-01T13:00:00Z', '2026-12-02T05:00:00Z')]   // 32 h
    expect(hoursByTech(week, profiles, WEEK, NOW)[0].overtime).toBe(false)
    expect(hoursByTech(week, profiles, WEEK, NOW, 30)[0].overtime).toBe(true)
  })

  it('counts an open entry up to now and a forgotten one not at all', () => {
    expect(hoursWithin(entry('u1', '2026-12-02T15:00:00Z', null), new Date('2026-11-30T07:00:00Z'), new Date('2026-12-07T07:00:00Z'), NOW)).toBe(2)
    expect(hoursWithin(entry('u1', '2026-12-01T15:00:00Z', null), new Date('2026-11-30T07:00:00Z'), new Date('2026-12-07T07:00:00Z'), NOW)).toBe(0)
  })

  it('splits an entry across midnight Sunday into both weeks, and flags overtime past 40', () => {
    const entries = [
      entry('u1', '2026-11-30T04:00:00Z', '2026-11-30T09:00:00Z'), // Sun 9 PM – Mon 2 AM Arizona: 3 h last week, 2 h this
      entry('u1', '2026-11-30T13:00:00Z', '2026-12-01T05:00:00Z'), // two 16 h days this week
      entry('u1', '2026-12-01T13:00:00Z', '2026-12-02T05:00:00Z'),
      entry('u1', '2026-12-02T13:00:00Z', null), // running since 6 AM: 4 h
      entry('u2', '2026-11-24T15:00:00Z', '2026-11-24T23:00:00Z'), // last week only
      entry('o9', '2026-11-10T15:00:00Z', '2026-11-10T23:00:00Z'), // neither week
    ]
    expect(hoursByTech(entries, profiles, WEEK, NOW)).toEqual([
      { userId: 'u1', name: 'Dev Tech', thisWeek: 38, lastWeek: 3, overtime: false },
      { userId: 'u2', name: 'Ann Lead', thisWeek: 0, lastWeek: 8, overtime: false },
    ])
    const later = new Date('2026-12-02T21:00:00Z') // 2 PM: the running entry is at 8 h, 42 in all
    expect(hoursByTech(entries, profiles, WEEK, later)[0]).toMatchObject({ thisWeek: 42, overtime: true })
  })
})

describe('moneySummary', () => {
  const est = (over: Partial<HomeEstimateRow>): HomeEstimateRow => ({
    id: 'e', estimate_number: 1, title: '', status: 'sent', is_template: false, parent_estimate_id: null, current_version_id: null,
    bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z', ...over,
  })
  it('adds open estimates, won this month, WIP earned and billed vs unbilled', () => {
    const estimates = [
      est({ status: 'sent', value_cents: 100000 }), est({ status: 'viewed', value_cents: 50000 }), est({ status: 'draft', value_cents: 999 }),
      est({ status: 'accepted', value_cents: 200000, accepted_at: '2026-12-01T07:00:00Z' }), // Dec 1 Arizona
      est({ status: 'accepted', value_cents: 300000, accepted_at: '2026-12-01T06:00:00Z' }), // Nov 30, 11 PM Arizona: last month
    ]
    // j1: value 120,000, bid cost 45,000, cost to date 6 h × $40 = 24,000 → earned 64,000; billed 50,000 → 14,000 unbilled
    const j1 = jobCost([base()], [{ job_id: 'j1', section_id: 's1', hours: 6 }], null, 'j1')
    // j2: no estimate: earns nothing; j3 complete: left out
    const jobs = [job('j1', 1001), job('j2', 1002), job('j3', 1003, 'complete')]
    const costs = new Map([['j1', j1], ['j3', j1]])
    const billed = new Map([['j1', { job_id: 'j1', billed_cents: 50000, as_of: '2026-12-01' }], ['j3', { job_id: 'j3', billed_cents: 1, as_of: '2026-12-01' }]])
    expect(moneySummary(estimates, jobs, costs, [], billed, NOW)).toEqual({
      openEstimatesCents: 150000, wonThisMonthCents: 200000, wipCents: 64000, billedCents: 50000, unbilledCents: 14000,
    })
  })

  it('counts a phased project\'s phases, never the project row itself', () => {
    const estimates = [
      est({ id: 'p', is_project: true, status: 'accepted', value_cents: 700000, accepted_at: '2026-12-01T17:00:00Z' }),
      est({ id: 'p1', parent_estimate_id: 'p', status: 'accepted', value_cents: 400000, accepted_at: '2026-12-01T17:00:00Z' }),
      est({ id: 'p2', parent_estimate_id: 'p', status: 'sent', value_cents: 300000 }),
    ]
    expect(moneySummary(estimates, [], new Map(), [], new Map(), NOW)).toMatchObject({ openEstimatesCents: 300000, wonThisMonthCents: 400000 })
  })
})

describe('margins', () => {
  const est = (over: Partial<HomeEstimateRow>): HomeEstimateRow => ({
    id: 'e', estimate_number: 1, title: '', status: 'sent', is_template: false, parent_estimate_id: null, current_version_id: 'v',
    bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z', ...over,
  })
  // A priced estimate: sell, cost (material + labor) and overhead; sumMoney fills the margins as pricing.ts does.
  const money = (sellCents: number, costCents: number, overheadCents: number): Money =>
    sumMoney([{ ...sumMoney([]), materialCostCents: costCents, costCents, overheadCents, materialSellCents: sellCents, sellCents }])

  it('weighs each group by sell, gross before overhead and net after it', () => {
    const estimates = [
      est({ id: 'a', status: 'sent' }), est({ id: 'b', status: 'viewed' }), est({ id: 'd', status: 'draft' }),
      est({ id: 'w', status: 'accepted', accepted_at: '2026-12-01T17:00:00Z' }),
      est({ id: 'old', status: 'accepted', accepted_at: '2026-11-20T17:00:00Z' }), // last month: left out
      est({ id: 'none', status: 'sent', current_version_id: null }), // no version, nothing priced
    ]
    const priced = new Map([
      ['a', money(100000, 50000, 5000)], // 50% / 45%
      ['b', money(10000, 9000, 900)], // 10% / 1%
      ['d', money(1, 1000, 0)],
      ['w', money(200000, 150000, 15000)],
      ['old', money(1, 1000, 0)],
    ])
    // j9 finished 10 days ago: value 120,000, cost 45,000, overhead 4,500 (10%); 10 h used × $40 + 5,000 material = 45,000
    const j9 = jobCost([base({ job_id: 'j9', overhead_cents: 4500 })], [{ job_id: 'j9', section_id: 's1', hours: 10 }],
      { job_id: 'j9', material_cost_cents: 5000, uncosted_lines: 0 }, 'j9')
    const out = margins(estimates, priced, [job('j9', 1009, 'complete')], new Map([['j9', j9]]),
      new Map([['j9', '2026-11-22T17:00:00Z']]), NOW, 2000)
    // Σ(sell − cost) ÷ Σ sell = 51,000 ÷ 110,000, not the average (30%) of 50% and 10%
    expect(out.open).toEqual({ grossBp: 4636, netBp: 4100 }) // net: (110,000 − 59,000 − 5,900) ÷ 110,000
    expect(out.won).toEqual({ grossBp: 2500, netBp: 1750 })
    expect(out.finished).toEqual({ grossBp: 6250, netBp: 5875 }) // (120,000 − 45,000 − 4,500) ÷ 120,000
    expect(out.floorBp).toBe(2000)
  })

  it('shows nothing for an empty group', () => {
    const out = margins([], new Map(), [], new Map(), new Map(), NOW, 2000)
    expect(out).toEqual({ open: { grossBp: null, netBp: null }, won: { grossBp: null, netBp: null }, finished: { grossBp: null, netBp: null }, floorBp: 2000 })
  })
})

describe('weeklyHours', () => {
  it('buckets hours into Arizona weeks, oldest first, this week (to now) last, splitting at midnight Sunday', () => {
    const entries = [
      entry('u1', '2026-11-30T04:00:00Z', '2026-11-30T09:00:00Z'), // Sun 9 PM – Mon 2 AM Arizona: 3 h last week, 2 h this
      entry('u1', '2026-12-02T13:00:00Z', null), // running since 6 AM: 4 h
      entry('u2', '2026-11-17T15:00:00Z', '2026-11-17T23:00:00Z'), // 8 h, three weeks back
      entry('u2', '2026-09-01T15:00:00Z', '2026-09-01T23:00:00Z'), // before the trend
    ]
    const weeks = weeklyHours(entries, WEEK, NOW, 4)
    expect(weeks).toEqual([
      { week: '2026-11-09', hours: 0 }, { week: '2026-11-16', hours: 8 }, { week: '2026-11-23', hours: 3 }, { week: WEEK, hours: 6 },
    ])
    expect(weeklyHours([], WEEK, NOW)).toHaveLength(8)
  })
})

describe('jobsAtRisk and backlogByJob', () => {
  // each job: 10 bid hours, 6 used (60 %); work done differs
  const used6 = (id: string) => jobCost([base({ id: `b-${id}`, job_id: id })], [{ job_id: id, section_id: 's1', hours: 6 }], null, id)
  const task = (job_id: string, status: 'done' | 'in_progress', progress_done = 0) => ({ job_id, section_id: 's1', status, progress_done, progress_total: 10 })
  const jobs = [job('j1', 1001), job('j2', 1002), job('j3', 1003), job('j4', 1004), job('j5', 1005, 'complete')]
  const costs = new Map([['j1', used6('j1')], ['j2', used6('j2')], ['j3', used6('j3')],
    ['j4', jobCost([], [{ job_id: 'j4', section_id: null, hours: 3 }], null, 'j4')], ['j5', used6('j5')]])
  const tasks = [task('j1', 'done'), task('j2', 'in_progress', 2), task('j3', 'in_progress', 5)]

  it('puts hours 15 points ahead of the work at risk, 5 points ahead on watch, worst first; no bid hours, no row', () => {
    expect(jobsAtRisk(jobs, costs, tasks).map((r) => [r.label, r.state, Math.round(r.donePct * 100), Math.round(r.hoursPct * 100)])).toEqual([
      ['J-1002 Job 1002', 'risk', 20, 60], ['J-1003 Job 1003', 'watch', 50, 60], ['J-1001 Job 1001', 'ok', 100, 60],
    ])
  })

  it('calls a job past its bid hours at risk even with the work done', () => {
    const over = new Map([['j1', jobCost([base()], [{ job_id: 'j1', section_id: 's1', hours: 11 }], null, 'j1')]])
    expect(jobsAtRisk([job('j1', 1001)], over, [task('j1', 'done')])[0].state).toBe('risk')
  })

  it('leaves each active job its value less what it has earned, largest first', () => {
    // value 120,000; cost to date 6 h × $40 = 24,000 of a 45,000 bid cost → earned 64,000
    expect(backlogByJob(jobs, costs)).toEqual([
      { jobId: 'j1', label: 'J-1001 Job 1001', cents: 56000 }, { jobId: 'j2', label: 'J-1002 Job 1002', cents: 56000 },
      { jobId: 'j3', label: 'J-1003 Job 1003', cents: 56000 },
    ])
  })

  it('writes short money for the tiles', () => {
    expect(formatCentsShort(7_110_000)).toBe('$71.1K')
    expect(formatCentsShort(95_000)).toBe('$950')
  })
})
