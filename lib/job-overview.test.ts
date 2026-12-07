import { describe, expect, it } from 'vitest'
import type { JobCost } from '@/lib/job-costing'
import { jobActivity, jobHealth, jobPct, laborBurn, planSpan, sectionProgress, systemOf, whenText, workDaysLeft, type ActivitySource } from '@/lib/job-overview'

const task = (id: string, o: Partial<{ status: string; section_id: string | null; progress_done: number; progress_total: number | null }> = {}) => ({
  id, title: `T ${id}`, status: 'todo', section_id: null, progress_done: 0, progress_total: null, progress_unit: '', sort_order: 0, ...o,
}) as unknown as Parameters<typeof sectionProgress>[0][number]
const base = (section_id: string, section_name: string, labour_hours: number, change_order_id: string | null = null, sort_order = 0) =>
  ({ section_id, section_name, labour_hours, change_order_id, sort_order })

describe('systemOf', () => {
  it('maps bid-section names to systems by keyword, first rule first', () => {
    expect(systemOf('Access Control')).toBe('access')
    expect(systemOf('Door hardware')).toBe('access')
    expect(systemOf('Cameras – exterior')).toBe('cctv')
    expect(systemOf('2N intercom')).toBe('intercom')
    expect(systemOf('Structured cabling')).toBe('cabling')
    expect(systemOf('Fiber backbone')).toBe('cabling')
    expect(systemOf('AV + speakers')).toBe('av')
    expect(systemOf('Head end')).toBeNull()
    expect(systemOf('Travel')).toBeNull() // "av" only as a word
  })
})

describe('sectionProgress', () => {
  it('one entry per bid section with tasks, a CO marked, then Other tasks; a problem blocks its task', () => {
    const tasks = [
      task('a', { section_id: 's1', status: 'done' }), task('b', { section_id: 's1', status: 'in_progress' }),
      task('c', { section_id: 's2' }), task('d', { section_id: 's2', status: 'blocked' }),
      task('e'), task('f', { section_id: 'gone', progress_done: 3, progress_total: 6 }),
    ]
    const out = sectionProgress(tasks, [base('s2', 'Cabling', 10, 'co1', 2), base('s1', 'Cameras', 20, null, 1), base('s3', 'Empty', 5)], new Set(['c']))
    expect(out.map((s) => [s.name, s.system, s.done, s.total])).toEqual([['Cameras', 'cctv', 1, 2], ['Cabling (CO)', 'cabling', 0, 2], ['Other tasks', null, 0, 2]])
    expect(out[0].dots).toEqual({ done: 1, prog: 1, todo: 0, block: 0 })
    expect(out[1].dots).toEqual({ done: 0, prog: 0, todo: 0, block: 2 })
    expect(out[0].pct).toBe(0.5)
    expect(out[2].tracked).toEqual([{ title: 'T f', done: 3, total: 6, unit: '' }])
  })
  it('no bid: one Tasks entry; no tasks: nothing', () => {
    expect(sectionProgress([task('a')], [], new Set()).map((s) => s.name)).toEqual(['Tasks'])
    expect(sectionProgress([], [], new Set())).toEqual([])
  })
})

describe('jobPct', () => {
  it('weights by bid hours when there are some, else equal per task; null with no tasks', () => {
    const tasks = [task('a', { section_id: 's1', status: 'done' }), task('b', { section_id: 's2' })]
    expect(jobPct(tasks, [{ section_id: 's1', labour_hours: 30 }, { section_id: 's2', labour_hours: 10 }])).toBe(0.75)
    expect(jobPct(tasks, [])).toBe(0.5)
    expect(jobPct([], [])).toBeNull()
  })
})

describe('planSpan and workDaysLeft', () => {
  it('milestone targets first, else the visits', () => {
    const v = (starts_at: string, ends_at: string, status = 'scheduled') => ({ id: starts_at, starts_at, ends_at, status }) as never
    const m = (o: object) => ({ target_start: null, target_end: null, due_date: null, ...o }) as never
    expect(planSpan({ milestones: [], visits: [v('2026-11-16T15:00:00Z', '2026-11-16T23:00:00Z'), v('2026-12-01T15:00:00Z', '2026-12-01T23:00:00Z'), v('2026-12-20T15:00:00Z', '2026-12-20T23:00:00Z', 'cancelled')] }))
      .toEqual({ start: '2026-11-16', end: '2026-12-01' })
    expect(planSpan({ milestones: [m({ target_start: '2026-11-10', due_date: '2026-12-23' }), m({ target_end: '2026-12-18' })], visits: [] }))
      .toEqual({ start: '2026-11-10', end: '2026-12-23' })
    expect(planSpan({ milestones: [], visits: [] })).toEqual({ start: null, end: null })
  })
  it('counts Mon–Fri, both ends, across a weekend; 0 once past', () => {
    expect(workDaysLeft('2026-12-04', '2026-12-08')).toBe(3) // Fri, Mon, Tue
    expect(workDaysLeft('2026-12-05', '2026-12-06')).toBe(0)
    expect(workDaysLeft('2026-12-09', '2026-12-08')).toBe(0)
  })
})

describe('laborBurn', () => {
  it('cumulates by Phoenix week across the boundary; forecast only from 10 %', () => {
    // Sun Dec 6 10 PM Phoenix is Mon 05:00 UTC: still the week of Nov 30 in Phoenix.
    const e = (start: string, hours: number) => ({ started_at: start, ended_at: new Date(new Date(start).getTime() + hours * 3_600_000).toISOString() })
    const b = laborBurn({
      entries: [e('2026-11-24T15:00:00Z', 8), e('2026-12-07T05:00:00Z', 1), e('2026-12-08T15:00:00Z', 4)],
      bidHours: 100, pct: 0.05, plan: { start: '2026-11-23', end: null }, today: new Date('2026-12-09T18:00:00Z'),
    })
    expect(b.weeks).toEqual([{ weekStart: '2026-11-23', usedCum: 8 }, { weekStart: '2026-11-30', usedCum: 9 }, { weekStart: '2026-12-07', usedCum: 13 }])
    expect([b.used, b.earned, b.variance, b.forecast, b.planLine]).toEqual([13, 5, 8, null, null])
    expect(laborBurn({ entries: [e('2026-12-08T15:00:00Z', 4)], bidHours: 40, pct: 0.2, plan: { start: '2026-12-01', end: '2026-12-31' }, today: new Date('2026-12-09T18:00:00Z') }))
      .toMatchObject({ forecast: 20, planLine: [{ day: '2026-12-01', hours: 0 }, { day: '2026-12-31', hours: 40 }] })
  })
})

const cost = (o: { bid: number; used: number; hasEstimate?: boolean; hoursState?: 'ok' | 'near' | 'over' }) => ({
  jobId: 'j', hasEstimate: o.hasEstimate ?? true, sections: [], valueCents: 0,
  bid: { hours: o.bid, labourCents: 0, materialCents: 0, costCents: 0, overheadCents: 0 },
  actual: { hours: o.used, labourCents: 0, materialCents: 0, costCents: 0 },
  hoursState: o.hoursState ?? 'ok', costState: 'ok', missingRate: false, uncostedLines: 0, profitIfEndedCents: 0,
}) as JobCost

describe('jobHealth', () => {
  const h = (c: JobCost, pct: number | null, openProblems = 0, nextVisitAt: string | null = null) => jobHealth({ cost: c, pct, openProblems, nextVisitAt })
  it('At risk from 4 h (or 5 %) over earned, or over budget', () => {
    expect(h(cost({ bid: 100, used: 55 }), 0.5)).toEqual({ tone: 'block', word: 'At risk', label: '+5 h over' })
    expect(h(cost({ bid: 100, used: 120, hoursState: 'over' }), 1)).toEqual({ tone: 'block', word: 'At risk', label: '+20 h over' })
    expect(h(cost({ bid: 400, used: 219 }), 0.5)).toMatchObject({ tone: 'prog', label: '+19 h over' }) // 5 % of 400 is 20
  })
  it('Watch when a little over, near budget, or a problem is open', () => {
    expect(h(cost({ bid: 100, used: 52 }), 0.5)).toEqual({ tone: 'prog', word: 'Watch', label: '+2 h over' })
    expect(h(cost({ bid: 100, used: 90, hoursState: 'near' }), 0.95)).toMatchObject({ tone: 'prog', label: 'On plan' })
    expect(h(cost({ bid: 100, used: 40 }), 0.5, 1)).toMatchObject({ tone: 'prog', label: 'On plan' })
  })
  it('not started, healthy, and no estimate', () => {
    expect(h(cost({ bid: 100, used: 0 }), 0, 0, '2026-12-14T15:00:00Z')).toEqual({ tone: 'scheduled', word: 'Not started', label: 'Starts Dec 14' })
    expect(h(cost({ bid: 100, used: 0 }), null)).toMatchObject({ label: 'Not started' })
    expect(h(cost({ bid: 100, used: 40 }), 0.5)).toEqual({ tone: 'done', word: 'Healthy', label: 'On budget' })
    expect(h(cost({ bid: 0, used: 10, hasEstimate: false }), 0.5)).toBeNull()
    expect(jobHealth({ cost: undefined, pct: 0.5, openProblems: 0, nextVisitAt: null })).toBeNull()
  })
})

describe('jobActivity', () => {
  const now = new Date('2026-12-08T20:00:00Z')
  const src = (o: Partial<ActivitySource>): ActivitySource =>
    ({ jobId: 'j1', roadblocks: [], rfis: [], requests: [], checkins: [], pos: [], reports: [], notes: [], ...o })
  it('newest first, one check-in per person per day, 30 days, at most 8', () => {
    const a = jobActivity(src({
      roadblocks: [{ kind: 'problem', reason: 'No power', author_name: 'Devon Tate', created_at: '2026-12-08T14:58:00Z', resolved_at: null, resolved_by_name: '', photos: [{}, {}] as never, task: { id: 't', title: 'Gate' } }],
      checkins: [{ user_name: 'Ana Ruiz', started_at: '2026-12-08T14:02:00Z' }, { user_name: 'Ana Ruiz', started_at: '2026-12-08T19:00:00Z' }, { user_name: 'Ana Ruiz', started_at: '2026-12-07T14:00:00Z' }],
      notes: [{ author_name: 'Old', created_at: '2026-10-01T00:00:00Z' }],
    }), now)
    expect(a.map((x) => x.parts.map((p) => p.t).join(''))).toEqual([
      'Ana Ruiz checked in on site', 'Devon Tate reported No power with 2 photos', 'Ana Ruiz checked in on site',
    ])
    expect(a[1]).toMatchObject({ initials: 'DT', sub: 'Gate', tone: 'block', href: '/jobs/j1?tab=roadblocks' })
    const many = jobActivity(src({ notes: Array.from({ length: 12 }, (_, i) => ({ author_name: 'N', created_at: `2026-12-0${(i % 8) + 1}T12:00:00Z` })) }), now)
    expect(many).toHaveLength(8)
    expect(many[0].at).toBe('2026-12-08T12:00:00Z')
  })
  it('names the day on the Phoenix clock', () => {
    expect(whenText('2026-12-08T14:58:00Z', now)).toBe('Today 7:58 AM')
    expect(whenText('2026-12-07T23:40:00Z', now)).toBe('Yesterday 4:40 PM')
    expect(whenText('2026-12-03T18:00:00Z', now)).toBe('Thu Dec 3')
  })
})
