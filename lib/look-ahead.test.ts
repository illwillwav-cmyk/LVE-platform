import { describe, expect, it } from 'vitest'
import { aheadDays, barsFor, conflicts, JOB_COLORS, jobColor, planDrag, planDrop, taskReassign, visitSpan, weeklyLoad, type AheadVisit } from './look-ahead'

// Arizona is UTC-7 all year: 08:00 there is 15:00Z.
const az = (day: string, hh: number) => new Date(Date.parse(`${day}T00:00:00Z`) + (hh + 7) * 3_600_000).toISOString()
const v = (id: string, from: string, fromH: number, to: string, toH: number, assigneeIds: string[] = ['a'], extra: Partial<AheadVisit> = {}): AheadVisit =>
  ({ id, starts_at: az(from, fromH), ends_at: az(to, toH), all_day: false, status: 'scheduled', assigneeIds, ...extra })
const people = [{ id: 'a' }, { id: 'b' }]

describe('aheadDays', () => {
  // 2026-12-09 is a Wednesday; its week starts Monday Dec 7.
  it('2 and 3 weeks start on the Monday of the anchor week', () => {
    expect(aheadDays('2026-12-09', '2', true)).toHaveLength(14)
    expect(aheadDays('2026-12-09', '3', true)[0]).toBe('2026-12-07')
    expect(aheadDays('2026-12-09', '3', true).at(-1)).toBe('2026-12-27')
  })
  it('weekends off keeps only weekdays', () => {
    const days = aheadDays('2026-12-09', '2', false)
    expect(days).toHaveLength(10)
    expect(days).not.toContain('2026-12-12')
    expect(days.slice(4, 6)).toEqual(['2026-12-11', '2026-12-14'])
  })
  it('month covers whole weeks from the week of the 1st to the week of the last day', () => {
    const days = aheadDays('2026-12-20', 'month', true)
    expect(days[0]).toBe('2026-11-30')
    expect(days.at(-1)).toBe('2027-01-03')
    expect(days.length % 7).toBe(0)
  })
})

describe('barsFor', () => {
  const days = aheadDays('2026-12-09', '2', false) // Dec 7–11, 14–18
  it('one bar per visit per person, with its column span', () => {
    const bars = barsFor([v('v1', '2026-12-08', 7, '2026-12-09', 15, ['a', 'b'])], people, days)
    expect(bars.map((b) => [b.userId, b.row, b.col, b.span])).toEqual([['a', 0, 1, 2], ['b', 1, 1, 2]])
  })
  it('a visit spanning a hidden weekend spans Friday to Monday', () => {
    const [bar] = barsFor([v('v1', '2026-12-11', 7, '2026-12-14', 15)], people, days)
    expect([bar.col, bar.span]).toEqual([4, 2])
  })
  it('a visit only on a hidden weekend has no bar', () => {
    expect(barsFor([v('v1', '2026-12-12', 7, '2026-12-12', 15)], people, days)).toEqual([])
  })
  it('a visit that starts before the range is clipped at its left edge', () => {
    const [bar] = barsFor([v('v1', '2026-12-03', 7, '2026-12-08', 15)], people, days)
    expect([bar.col, bar.span, bar.clippedStart, bar.clippedEnd]).toEqual([0, 2, true, false])
  })
  it('a visit ending at midnight does not reach the next day', () => {
    const [bar] = barsFor([v('v1', '2026-12-08', 8, '2026-12-09', 0)], people, days)
    expect(bar.span).toBe(1)
  })
  it('overlapping bars in one row stack in lanes; people not on the board have none', () => {
    const bars = barsFor([v('v1', '2026-12-07', 7, '2026-12-08', 15), v('v2', '2026-12-08', 7, '2026-12-08', 15), v('v3', '2026-12-09', 7, '2026-12-09', 15, ['zz'])], people, days)
    expect(bars.map((b) => [b.visit.id, b.lane])).toEqual([['v1', 0], ['v2', 1]])
  })
})

describe('jobColor', () => {
  it('is stable and from the palette', () => {
    expect(jobColor(1007)).toBe(jobColor(1007))
    expect(JOB_COLORS).toContain(jobColor(1011))
    expect(jobColor(1007)).not.toBe(jobColor(1008))
    expect(JOB_COLORS).toContain(jobColor(null))
  })
})

describe('conflicts', () => {
  it('finds a person on two overlapping visits, on the day they overlap', () => {
    const found = conflicts([v('v1', '2026-12-10', 7, '2026-12-10', 15, ['a', 'b']), v('v2', '2026-12-10', 12, '2026-12-10', 16, ['a'])])
    expect(found).toEqual([{ userId: 'a', day: '2026-12-10', visitIds: ['v1', 'v2'] }])
  })
  it('back-to-back, cancelled or other people are not conflicts', () => {
    expect(conflicts([v('v1', '2026-12-10', 7, '2026-12-10', 12), v('v2', '2026-12-10', 12, '2026-12-10', 16)])).toEqual([])
    expect(conflicts([v('v1', '2026-12-10', 7, '2026-12-10', 15), v('v2', '2026-12-10', 8, '2026-12-10', 9, ['a'], { status: 'cancelled' })])).toEqual([])
    expect(conflicts([v('v1', '2026-12-10', 7, '2026-12-10', 15), v('v2', '2026-12-10', 8, '2026-12-10', 9, ['b'])])).toEqual([])
  })
})

describe('weeklyLoad', () => {
  const days = aheadDays('2026-12-09', '2', true)
  it('adds hours per person per week; a multi-day visit counts its daily shift', () => {
    const load = weeklyLoad([
      v('v1', '2026-12-07', 7, '2026-12-09', 15),           // 3 days × 8 h
      v('v2', '2026-12-14', 8, '2026-12-14', 12, ['a', 'b']),  // 4 h
      v('v3', '2026-12-15', 0, '2026-12-16', 0, ['b'], { all_day: true }), // all day: 8 h
    ], people, days)
    expect(load.get('a')).toEqual([{ week: '2026-12-07', hours: 24 }, { week: '2026-12-14', hours: 4 }])
    expect(load.get('b')).toEqual([{ week: '2026-12-07', hours: 0 }, { week: '2026-12-14', hours: 12 }])
  })
  it('an overnight shift counts on its first day only', () => {
    const load = weeklyLoad([v('v1', '2026-12-08', 20, '2026-12-09', 2)], people, days)
    expect(load.get('a')![0].hours).toBe(6)
  })
})

describe('planDrop', () => {
  const visit = v('v1', '2026-12-08', 7, '2026-12-09', 15, ['a', 'c'])
  it('sideways keeps the time of day and length, and everyone on it', () => {
    const p = planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-10' })
    expect([p.starts_at, p.ends_at]).toEqual([az('2026-12-10', 7), az('2026-12-11', 15)])
    expect([p.assigneeIds, p.add, p.remove, p.moved, p.noop]).toEqual([['a', 'c'], [], [], true, false])
  })
  it('a multi-person visit dragged by one person to another: only that person is swapped', () => {
    const p = planDrop({ visit, fromUserId: 'a', toUserId: 'b', newStart: '2026-12-08' })
    expect([p.assigneeIds, p.add, p.remove, p.moved]).toEqual([['c', 'b'], ['b'], ['a'], false])
  })
  it('onto someone already on it just drops the dragged person', () => {
    expect(planDrop({ visit, fromUserId: 'a', toUserId: 'c', newStart: '2026-12-08' }).assigneeIds).toEqual(['c'])
  })
  it('the same day and person is nothing', () => {
    expect(planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-08' }).noop).toBe(true)
  })
  it('stretching either end changes the days, not the times', () => {
    const longer = planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-08', newEnd: '2026-12-11' })
    expect([longer.starts_at, longer.ends_at]).toEqual([az('2026-12-08', 7), az('2026-12-11', 15)])
    const shorter = planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-09', newEnd: '2026-12-09' })
    expect([shorter.starts_at, shorter.ends_at]).toEqual([az('2026-12-09', 7), az('2026-12-09', 15)])
  })
  it('an end before the start is held at the start', () => {
    const p = planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-09', newEnd: '2026-12-01' })
    expect(p.ends_at).toBe(az('2026-12-09', 15))
  })
  it('from the tray: adds the person and sets the day', () => {
    const p = planDrop({ visit: v('v2', '2026-12-08', 8, '2026-12-08', 16, []), fromUserId: null, toUserId: 'b', newStart: '2026-12-14' })
    expect([p.starts_at, p.assigneeIds, p.add, p.remove]).toEqual([az('2026-12-14', 8), ['b'], ['b'], []])
  })
  it('visitSpan is the first and last Arizona day', () => {
    expect(visitSpan(visit)).toEqual({ first: '2026-12-08', last: '2026-12-09' })
  })
})

describe('planDrag', () => {
  // Thu Dec 3 – Tue Dec 8: starts before a range that opens Monday Dec 7
  const clipped = v('v1', '2026-12-03', 7, '2026-12-08', 15)
  const over = (dayKey: string, userId = 'a') => ({ dayKey, userId })
  it('a tiny nudge on the start handle of a clipped bar changes nothing', () => {
    expect(planDrag('start', clipped, 'a', '2026-12-07', over('2026-12-07')).noop).toBe(true)
  })
  it('handles move their end by the days the pointer moved', () => {
    expect(visitSpan(planDrag('start', clipped, 'a', '2026-12-07', over('2026-12-08')))).toEqual({ first: '2026-12-04', last: '2026-12-08' })
    expect(visitSpan(planDrag('end', clipped, 'a', '2026-12-08', over('2026-12-10')))).toEqual({ first: '2026-12-03', last: '2026-12-10' })
    // dragged past the other end: one day
    expect(visitSpan(planDrag('end', clipped, 'a', '2026-12-08', over('2026-12-01')))).toEqual({ first: '2026-12-03', last: '2026-12-03' })
  })
  it('a visit starting on a hidden Saturday, grabbed on Monday and nudged on Monday, stays', () => {
    const weekend = v('v2', '2026-12-12', 7, '2026-12-14', 15)
    expect(planDrag('start', weekend, 'a', '2026-12-14', over('2026-12-14')).noop).toBe(true)
    expect(planDrag('bar', weekend, 'a', '2026-12-14', over('2026-12-14')).noop).toBe(true)
  })
  it('a bar moves by the delta and can change person; the tray lands on the day', () => {
    const p = planDrag('bar', clipped, 'a', '2026-12-08', over('2026-12-09', 'b'))
    expect([visitSpan(p), p.assigneeIds]).toEqual([{ first: '2026-12-04', last: '2026-12-09' }, ['b']])
    expect(visitSpan(planDrag('tray', v('v3', '2026-12-08', 8, '2026-12-08', 16, []), null, null, over('2026-12-15')))).toEqual({ first: '2026-12-15', last: '2026-12-15' })
  })
})

describe('taskReassign', () => {
  const base = { linkedTaskIds: ['t1', 't2'], jobOpenUnassignedIds: ['t9'], fromUserId: 'a', toUserId: 'b', otherVisitsOfFrom: [], assigned: { t1: ['a'], t2: ['a', 'b'] } }
  it('the new person gets the linked tasks, the old one loses them', () => {
    expect(taskReassign(base)).toEqual({ add: ['t1'], remove: ['t1', 't2'] })
  })
  it('A keeps a task another of their visits covers', () => {
    expect(taskReassign({ ...base, otherVisitsOfFrom: [['t2', 't7']] })).toEqual({ add: ['t1'], remove: ['t1'] })
  })
  it('a visit with no linked tasks gives the new person every open unassigned task on the job, and takes nothing', () => {
    expect(taskReassign({ ...base, linkedTaskIds: [], assigned: {} })).toEqual({ add: ['t9'], remove: [] })
  })
  it('from the tray only adds; the same person changes nothing', () => {
    expect(taskReassign({ ...base, fromUserId: null })).toEqual({ add: ['t1'], remove: [] })
    expect(taskReassign({ ...base, toUserId: 'a' })).toEqual({ add: [], remove: [] })
  })
})
