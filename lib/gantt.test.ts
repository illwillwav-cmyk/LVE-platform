import { describe, expect, it } from 'vitest'
import { buildGantt, byLateness, dailyHours, isWeekend, projectionText, taskHours, type GanttEntry, type GanttInput, type GanttTask } from '@/lib/gantt'

// Arizona is UTC-7: 08:00 there is 15:00Z.
const entry = (day: string, hours: number, task_id: string | null = null): GanttEntry => ({
  task_id, started_at: `${day}T15:00:00Z`, ended_at: new Date(Date.parse(`${day}T15:00:00Z`) + hours * 3_600_000).toISOString(),
})
const task = (id: string, extra: Partial<GanttTask> = {}): GanttTask => ({
  id, title: id, status: 'todo', progress_done: 0, progress_total: null, progress_unit: '', milestone_id: 'm1', sort_order: 0, section_id: 's1', ...extra,
})
const milestone = (id: string, sort_order: number, extra = {}) => ({
  id, title: id, sort_order, created_at: '2026-11-01T00:00:00Z', due_date: null, reached_on: null, target_start: null, target_end: null, ...extra,
})
// Wed Dec 2 2026.
const base = (over: Partial<GanttInput> = {}): GanttInput => ({
  today: '2026-12-02',
  milestones: [milestone('m1', 0)],
  tasks: [task('t1'), task('t2')],
  sectionHours: [{ section_id: 's1', labour_hours: 40 }],
  links: [{ task_id: 't1', schedule_id: 'v1' }, { task_id: 't2', schedule_id: 'v2' }],
  visits: [
    { id: 'v1', starts_at: '2026-11-30T15:00:00Z', ends_at: '2026-11-30T23:00:00Z', status: 'scheduled' },
    { id: 'v2', starts_at: '2026-12-04T15:00:00Z', ends_at: '2026-12-04T23:00:00Z', status: 'scheduled' },
  ],
  entries: [],
  ...over,
})

describe('dailyHours', () => {
  it('is null with no history', () => expect(dailyHours([], '2026-12-02')).toBeNull())
  it('ignores open entries', () => expect(dailyHours([{ task_id: null, started_at: '2026-12-01T15:00:00Z', ended_at: null }], '2026-12-02')).toBeNull())
  it('averages partial history over the days since the first check-out, not 5', () => {
    // Mon and Tue, 8 h each; today Wed has none yet
    expect(dailyHours([entry('2026-11-30', 8), entry('2026-12-01', 8)], '2026-12-02')).toBe(8)
  })
  it('uses the last 5 working days, skipping the weekend days', () => {
    // Wed Nov 25 .. Tue Dec 1 are 5 working days (Sat/Sun skipped); Tue Nov 24 is outside
    const es = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01'].map((d) => entry(d, 10))
    expect(dailyHours(es, '2026-12-02')).toBe(10)
  })
  it('counts weekend hours but not weekend days', () => {
    const es = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01'].map((d) => entry(d, 8))
    expect(dailyHours([...es, entry('2026-11-28', 10)], '2026-12-02')).toBe(10)
  })
  it('counts today once it has hours', () => expect(dailyHours([entry('2026-12-01', 4), entry('2026-12-02', 8)], '2026-12-02')).toBe(6))
  it('puts a check-out on its Arizona day, not its UTC day', () => {
    // 6 pm Mon Nov 30 in Phoenix is 01:00Z Tue Dec 1
    const late = { task_id: null, started_at: '2026-12-01T01:00:00Z', ended_at: '2026-12-01T05:00:00Z' }
    expect(dailyHours([late], '2026-12-01')).toBe(4)   // Mon's hours, averaged over Mon alone even though Tue is today
  })
  it('is 0 when the crew has been away more than 5 working days', () => expect(dailyHours([entry('2026-11-16', 8)], '2026-12-02')).toBe(0))
})

describe('taskHours', () => {
  it('splits a section over its tasks and gives taskless sections to tasks with none', () => {
    const { perTask, loose } = taskHours([task('a'), task('b'), task('c', { section_id: null })],
      [{ section_id: 's1', labour_hours: 10 }, { section_id: 's2', labour_hours: 6 }])
    expect([perTask.get('a'), perTask.get('b'), perTask.get('c'), loose]).toEqual([5, 5, 6, 0])
  })
  it('keeps hours with no task on the job', () => expect(taskHours([], [{ section_id: 's1', labour_hours: 7 }]).loose).toBe(7))
})

describe('buildGantt', () => {
  it('plans from the linked visits and says when it will project with no history', () => {
    const { bars, job } = buildGantt(base())
    expect(bars[0]).toMatchObject({ plannedStart: '2026-11-30', plannedEnd: '2026-12-04', target: '2026-12-04', bidHours: 40, percent: 0 })
    expect(projectionText(bars[0].projection)).toBe('Projected after the first check-out')
    expect(job.projection.kind).toBe('none')
  })

  it('is on track when the crew pace finishes by the target', () => {
    // 2 days at 16 h/day; half done → 20 h left → 2 working days from today (Wed, no hours yet) → Thu Dec 3
    const { bars } = buildGantt(base({
      tasks: [task('t1', { status: 'done' }), task('t2')],
      entries: [entry('2026-11-30', 16, 't1'), entry('2026-12-01', 16, 't1')],
    }))
    expect(bars[0].actualDays).toEqual(['2026-11-30', '2026-12-01'])
    expect(bars[0].percent).toBe(50)
    expect(bars[0].projection).toEqual({ kind: 'projected', end: '2026-12-03', lateDays: 0 })
    expect(projectionText(bars[0].projection)).toBe('On track')
    expect(bars[0].tasks.map((t) => t.percent)).toEqual([100, 0])
  })

  it('is late when the pace runs past the target, skipping the weekend', () => {
    // 4 h/day, 40 h left → 10 working days from Wed Dec 2 → Tue Dec 15; target Fri Dec 4 → 11 days late
    const { bars, job } = buildGantt(base({ entries: [entry('2026-11-30', 4), entry('2026-12-01', 4)] }))
    expect(bars[0].projection).toEqual({ kind: 'projected', end: '2026-12-15', lateDays: 11 })
    expect(projectionText(bars[0].projection)).toBe('11 days late')
    expect(job.dailyHours).toBe(4)
  })

  it('starts the remaining work tomorrow once today has hours', () => {
    const { bars } = buildGantt(base({ entries: [entry('2026-12-02', 8)], milestones: [milestone('m1', 0, { target_end: '2026-12-31' })] }))
    // progress, not hours, says what is left: 40 h at 8 h/day: Thu, Fri, Mon, Tue, Wed
    expect(bars[0].projection).toMatchObject({ kind: 'projected', end: '2026-12-09', lateDays: 0 })
  })

  it('runs milestones one after another and uses the office target dates', () => {
    const { bars } = buildGantt(base({
      milestones: [milestone('m2', 1, { target_start: '2026-12-07', target_end: '2026-12-09' }), milestone('m1', 0)],
      tasks: [task('t1'), task('t2', { milestone_id: 'm2' })],
      links: [], visits: [],
      entries: [entry('2026-12-01', 10)],
    }))
    expect(bars.map((b) => b.id)).toEqual(['m1', 'm2'])
    expect(bars[1]).toMatchObject({ plannedStart: '2026-12-07', plannedEnd: '2026-12-09', target: '2026-12-09' })
    // 20 h each at 10 h/day: m1 ends Thu Dec 3, m2 Mon Dec 7
    expect(bars[0].projection).toMatchObject({ end: '2026-12-03' })
    expect(bars[1].projection).toMatchObject({ end: '2026-12-07', lateDays: 0 })
  })

  it('splits the job window by bid hours for milestones with no visits', () => {
    const { bars } = buildGantt(base({
      milestones: [milestone('m1', 0), milestone('m2', 1)],
      tasks: [task('t1', { section_id: 's1' }), task('t2', { milestone_id: 'm2', section_id: 's2' })],
      sectionHours: [{ section_id: 's1', labour_hours: 24 }, { section_id: 's2', labour_hours: 8 }],
      links: [], visits: [],
    }))
    // 32 h at 8 h/day from Wed Dec 2: Wed–Mon Dec 7; m1 takes 3 of 4 days
    expect(bars.map((b) => [b.plannedStart, b.plannedEnd])).toEqual([['2026-12-02', '2026-12-04'], ['2026-12-07', '2026-12-07']])
  })

  it('reports a reached milestone as done and a stalled crew', () => {
    const { bars, job } = buildGantt(base({ milestones: [milestone('m1', 0, { reached_on: '2026-11-20' })], entries: [entry('2026-11-16', 8)] }))
    expect(bars[0].projection.kind).toBe('done')
    expect(job.projection.kind).toBe('done')   // every task's hours sit under the reached milestone
    const stalled = buildGantt(base({ entries: [entry('2026-11-16', 8)] }))
    expect(projectionText(stalled.job.projection)).toBe('No check-outs in the last 5 working days')
  })

  it('has no projection without bid hours', () => expect(buildGantt(base({ sectionHours: [] })).job.projection.kind).toBe('no-hours'))
})

describe('byLateness', () => {
  it('sorts the latest first, then the furthest finish, then jobs with no projection', () => {
    const j = (name: string, projection: ReturnType<typeof buildGantt>['job']['projection']) => ({ name, job: { projection } as ReturnType<typeof buildGantt>['job'] })
    const rows = [j('none', { kind: 'none' }), j('ok-soon', { kind: 'projected', end: '2026-12-03', lateDays: 0 }),
      j('late', { kind: 'projected', end: '2026-12-20', lateDays: 5 }), j('ok-later', { kind: 'projected', end: '2026-12-10', lateDays: 0 })]
    expect(rows.sort(byLateness).map((r) => r.name)).toEqual(['late', 'ok-later', 'ok-soon', 'none'])
  })
  it('knows weekends', () => expect(['2026-12-05', '2026-12-06', '2026-12-07'].map(isWeekend)).toEqual([true, true, false]))
})
