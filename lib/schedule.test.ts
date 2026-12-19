import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import {
  addDaysKey, applyLookAheadChange, applyLookAheadDrop, combineLocalDateTime, SCHEDULE_STATUSES, visitTone, createScheduleVisit, monthGridKeys, moveScheduleVisit, startOfWeekKey, updateScheduleVisit, weekDayKeys,
  type ScheduleVisit,
} from './schedule'
import { planDrop } from './look-ahead'
import { mapsLink, parseJobNumberInput } from './time'

describe('schedule helpers', () => {
  it('computes Monday-first week days and 42-day month grid', () => {
    // 2026-11-27 is Friday
    expect(startOfWeekKey('2026-11-27')).toBe('2026-11-23')
    expect(weekDayKeys('2026-11-27')).toEqual([
      '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29',
    ])
    expect(addDaysKey('2026-11-27', 4)).toBe('2026-12-01')
    expect(monthGridKeys('2026-11-27')).toHaveLength(42)
  })

  it('combines an Arizona date and HH:MM into an ISO string, whatever zone the device is in', () => {
    expect(combineLocalDateTime('2026-11-27', '08:30')).toBe('2026-11-27T15:30:00.000Z')
    expect(combineLocalDateTime('2026-11-27', '23:30')).toBe('2026-11-28T06:30:00.000Z')
  })
})

describe('open-job-number & GPS helpers', () => {
  it('parses job number inputs cleanly', () => {
    expect(parseJobNumberInput('1001')).toEqual({ jobNumber: 1001, phaseNo: null })
    expect(parseJobNumberInput('J-1001')).toEqual({ jobNumber: 1001, phaseNo: null })
    expect(parseJobNumberInput(' j-1001-2 ')).toEqual({ jobNumber: 1001, phaseNo: 2 })
    expect(parseJobNumberInput('1001-3')).toEqual({ jobNumber: 1001, phaseNo: 3 })
    expect(parseJobNumberInput('')).toBeNull()
    expect(parseJobNumberInput('abc')).toBeNull()
    expect(parseJobNumberInput('J-0')).toBeNull()
  })

  it('builds Google Maps link only when lat/lng are present', () => {
    expect(mapsLink(33.4484, -112.074)).toBe('https://www.google.com/maps?q=33.4484,-112.074')
    expect(mapsLink(null, -112.074)).toBeNull()
    expect(mapsLink(33.4484, undefined)).toBeNull()
  })
})

describe('visit task links', () => {
  // A hand-rolled fake: records every write, answers each with no error.
  // `reads[table]` answers a select; rpc calls are recorded.
  function fake(reads: Record<string, unknown[]> = {}) {
    const calls: unknown[] = []
    const row = { id: 'v1', job_id: 'j1' }
    const db = {
      rpc: async (fn: string, args: unknown) => { calls.push(['rpc', fn, args]); return { data: null, error: null } },
      from: (table: string) => ({
        select: () => {
          const res = { data: reads[table] ?? [], error: null }
          return { in: async () => res, eq: () => Object.assign(Promise.resolve(res), { neq: async () => res }) }
        },
        insert: (rows: unknown) => {
          calls.push([table, 'insert', rows])
          return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: row, error: null }) }) })
        },
        update: (patch: unknown) => { calls.push([table, 'update', patch]); return { eq: () => ({ select: () => ({ single: async () => ({ data: row, error: null }) }) }) } },
        delete: () => ({
          eq: (_c: string, id: string) => {
            const rec: string[] = [table, 'delete', id]
            calls.push(rec)
            return Object.assign(Promise.resolve({ error: null }), { neq: async () => { rec.push('other jobs'); return { error: null } } })
          },
        }),
      }),
    } as unknown as SupabaseClient<Database>
    return { db, calls }
  }
  const input = { jobId: 'j1', title: 'Day 1', notes: '', startAt: '2026-11-30T14:00:00Z', endAt: '2026-11-30T18:00:00Z', assigneeIds: ['u1'] }

  it('create writes the task links after the assignees', async () => {
    const { db, calls } = fake()
    await createScheduleVisit(db, { ...input, taskIds: ['t1', 't2'] })
    expect(calls.slice(1)).toEqual([
      ['job_schedule_assignees', 'insert', [{ schedule_id: 'v1', job_id: 'j1', user_id: 'u1' }]],
      ['job_schedule_tasks', 'insert', [{ schedule_id: 'v1', job_id: 'j1', task_id: 't1' }, { schedule_id: 'v1', job_id: 'j1', task_id: 't2' }]],
    ])
  })
  it('update replaces the task links', async () => {
    const { db, calls } = fake()
    await updateScheduleVisit(db, 'v1', { ...input, taskIds: ['t3'] })
    // the old links go before the visit's job can change (they carry its job id); the new ones come last
    expect(calls.findIndex((c) => (c as string[])[1] === 'update')).toBeGreaterThan(
      calls.findIndex((c) => (c as string[])[0] === 'job_schedule_tasks'))
    expect(calls.filter((c) => (c as string[])[0] === 'job_schedule_tasks')).toEqual([
      ['job_schedule_tasks', 'delete', 'v1'], ['job_schedule_tasks', 'insert', [{ schedule_id: 'v1', job_id: 'j1', task_id: 't3' }]]])
  })
  it('update without taskIds keeps the links, dropping only ones on another job', async () => {
    const { db, calls } = fake()
    await updateScheduleVisit(db, 'v1', input)
    expect(calls.filter((c) => (c as string[])[0] === 'job_schedule_tasks')).toEqual([['job_schedule_tasks', 'delete', 'v1', 'other jobs']])
    expect(calls.findIndex((c) => (c as string[])[1] === 'update')).toBeGreaterThan(
      calls.findIndex((c) => (c as string[])[0] === 'job_schedule_tasks'))
  })
})

describe('saving a visit gives its ticked tasks to the crew (as a Look-ahead drag does)', () => {
  function fake(reads: Record<string, unknown[]>) {
    const calls: unknown[][] = []
    const row = { id: 'v1', job_id: 'j1' }
    const db = {
      rpc: async (fn: string, args: unknown) => { calls.push(['rpc', fn, args]); return { data: null, error: null } },
      from: (table: string) => ({
        select: () => {
          const res = { data: reads[table] ?? [], error: null }
          return { in: async () => res, eq: () => Object.assign(Promise.resolve(res), { neq: async () => res }) }
        },
        insert: () => Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: row, error: null }) }) }),
        update: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: row, error: null }) }) }) }),
        delete: () => ({ eq: () => Object.assign(Promise.resolve({ error: null }), { neq: async () => ({ error: null }) }) }),
      }),
    } as unknown as SupabaseClient<Database>
    return { db, rpcs: () => calls.filter((c) => c[0] === 'rpc').map((c) => [c[1], c[2]]) }
  }
  const input = { jobId: 'j1', title: 'Day 1', notes: '', startAt: '2026-11-30T14:00:00Z', endAt: '2026-11-30T18:00:00Z', assigneeIds: ['u1', 'u2'] }
  const tasks = [
    { id: 't1', status: 'todo', task_assignees: [] },
    { id: 't2', status: 'todo', task_assignees: [{ user_id: 'u1' }] },   // u1 already has it
    { id: 't3', status: 'done', task_assignees: [] },                    // finished work keeps its people
  ]

  it('create: each person on the crew gets each open ticked task they lack, in one apply_look_ahead_move call', async () => {
    const { db, rpcs } = fake({ tasks })
    await createScheduleVisit(db, { ...input, taskIds: ['t1', 't2', 't3'] })
    expect(rpcs()).toEqual([['apply_look_ahead_move', {
      p_visit_id: 'v1', p_starts_at: null, p_ends_at: null, p_add_people: [], p_remove_people: [],
      p_add_tasks: [{ taskId: 't1', userId: 'u1' }, { taskId: 't1', userId: 'u2' }, { taskId: 't2', userId: 'u2' }], p_remove_tasks: [],
    }]])
  })
  it('update with no task change gives the linked tasks only to people new on the visit', async () => {
    // u1 was already on it: whatever the office changed on u1's tasks since stays changed
    const { db, rpcs } = fake({ tasks, job_schedule_tasks: [{ task_id: 't1' }], job_schedule_assignees: [{ user_id: 'u1' }] })
    await updateScheduleVisit(db, 'v1', input)
    expect(rpcs()).toMatchObject([['apply_look_ahead_move', { p_add_tasks: [{ taskId: 't1', userId: 'u2' }] }]])
  })
  it('update that changes the ticks gives them to the whole crew', async () => {
    const { db, rpcs } = fake({ tasks, job_schedule_assignees: [{ user_id: 'u1' }, { user_id: 'u2' }] })
    await updateScheduleVisit(db, 'v1', { ...input, taskIds: ['t1'] })
    expect(rpcs()).toMatchObject([['apply_look_ahead_move', { p_add_tasks: [{ taskId: 't1', userId: 'u1' }, { taskId: 't1', userId: 'u2' }] }]])
  })
  it('no ticks (and the board\'s quick-add) give the crew every open unassigned task on the job, as a drag does', async () => {
    const jobTasks = [{ id: 't5', task_assignees: [] }, { id: 't6', task_assignees: [{ user_id: 'x' }] }]
    for (const taskIds of [[], undefined]) {
      const { db, rpcs } = fake({ tasks: jobTasks })
      await createScheduleVisit(db, { ...input, taskIds })
      expect(rpcs()).toMatchObject([['apply_look_ahead_move', { p_add_tasks: [{ taskId: 't5', userId: 'u1' }, { taskId: 't5', userId: 'u2' }] }]])
    }
  })
  it('nothing to give: no call', async () => {
    const none = fake({ tasks, job_schedule_tasks: [{ task_id: 't1' }], job_schedule_assignees: [{ user_id: 'u1' }, { user_id: 'u2' }] })
    await createScheduleVisit(none.db, { ...input, assigneeIds: [], taskIds: ['t1'] })
    await createScheduleVisit(none.db, { ...input, assigneeIds: ['u1'], taskIds: ['t2', 't3'] })
    await updateScheduleVisit(none.db, 'v1', { ...input, notes: 'typo fixed' })   // same crew, same ticks
    expect(none.rpcs()).toEqual([])
  })
})

describe('moving a visit', () => {
  it('keeps its Arizona start time and length on the new day, whatever zone the device is in', async () => {
    const writes: unknown[] = []
    const db = { from: () => ({ update: (patch: unknown) => { writes.push(patch); return { eq: async () => ({ error: null }) } } }) } as unknown as SupabaseClient<Database>
    // 11:30 pm to 1:30 am Arizona time: already the next day in UTC
    const visit = { id: 'v1', starts_at: '2026-12-02T06:30:00Z', ends_at: '2026-12-02T08:30:00Z', assigneeIds: [] } as unknown as ScheduleVisit
    await moveScheduleVisit(db, visit, '2026-12-04', null, null)
    expect(writes).toEqual([{ starts_at: '2026-12-05T06:30:00.000Z', ends_at: '2026-12-05T08:30:00.000Z' }])
  })
})

it('visitTone covers SCHEDULE_STATUSES and falls back to scheduled', () => {
  expect(SCHEDULE_STATUSES.map((s) => visitTone(s.value))).toEqual(['scheduled', 'prog', 'done', 'todo'])
  expect(visitTone('nonsense')).toBe('scheduled')
})

describe('a look-ahead drop', () => {
  // A chainable fake: every query records its table, op and filters; a read answers with `reads[table]`; rpc is recorded.
  function fake(reads: Record<string, unknown[]>) {
    const calls: unknown[][] = []
    const db = {
      rpc: async (fn: string, args: unknown) => { calls.push(['rpc', fn, args]); return { data: null, error: null } },
      from: (table: string) => {
        const rec: unknown[] = [table]
        calls.push(rec)
        const q: Record<string, unknown> = {
          then: (ok: (r: unknown) => unknown) => ok({ data: rec[1] === 'select' ? reads[table] ?? [] : [], error: null }),
        }
        for (const op of ['select', 'update', 'insert', 'upsert', 'delete']) q[op] = (arg?: unknown) => { rec.push(op, arg ?? null); return q }
        for (const f of ['eq', 'neq', 'in', 'match']) q[f] = (...args: unknown[]) => { rec.push([f, ...args]); return q }
        return q
      },
    } as unknown as SupabaseClient<Database>
    return { db, calls }
  }
  const visit = { id: 'v1', job_id: 'j1', starts_at: '2026-12-08T14:00:00Z', ends_at: '2026-12-08T22:00:00Z', all_day: false, status: 'scheduled',
    assigneeIds: ['a', 'c'], taskIds: ['t1', 't2', 't3'] } as unknown as ScheduleVisit
  const rpcs = (calls: unknown[][]) => calls.filter((c) => c[0] === 'rpc').map((c) => c[2])

  it('sends the whole drop as one call (dates, people, task assignees); Undo is the same call turned around', async () => {
    const { db, calls } = fake({
      tasks: [{ id: 't1', status: 'todo', task_assignees: [{ user_id: 'a' }] }, { id: 't2', status: 'todo', task_assignees: [{ user_id: 'a' }] },
        { id: 't3', status: 'done', task_assignees: [{ user_id: 'a' }] }],   // done: keeps A, B doesn't get it
      job_schedule_tasks: [{ schedule_id: 'v9', task_id: 't2' }],
      job_schedule_assignees: [{ schedule_id: 'v9' }],   // A is on v9, which links t2: A keeps t2
    })
    const plan = planDrop({ visit, fromUserId: 'a', toUserId: 'b', newStart: '2026-12-10' })
    const { change, undo } = await applyLookAheadDrop(db, { visit, plan, fromUserId: 'a', toUserId: 'b' })
    expect(calls.filter((c) => c[0] !== 'rpc').every((c) => c[1] === 'select')).toBe(true)
    expect(rpcs(calls)).toEqual([{
      p_visit_id: 'v1', p_starts_at: '2026-12-10T14:00:00.000Z', p_ends_at: '2026-12-10T22:00:00.000Z', p_add_people: ['b'], p_remove_people: ['a'],
      p_add_tasks: [{ taskId: 't1', userId: 'b' }, { taskId: 't2', userId: 'b' }], p_remove_tasks: [{ taskId: 't1', userId: 'a' }],
    }])
    calls.length = 0
    await applyLookAheadChange(db, undo)
    expect(rpcs(calls)).toEqual([{
      p_visit_id: 'v1', p_starts_at: visit.starts_at, p_ends_at: visit.ends_at, p_add_people: ['a'], p_remove_people: ['b'],
      p_add_tasks: [{ taskId: 't1', userId: 'a' }], p_remove_tasks: [{ taskId: 't1', userId: 'b' }, { taskId: 't2', userId: 'b' }],
    }])
    expect(change.dates).not.toBeNull()
  })

  it('a visit with no linked tasks gives the new person the open unassigned ones; a sideways drag touches no tasks', async () => {
    const { db, calls } = fake({ tasks: [{ id: 't5', task_assignees: [] }, { id: 't6', task_assignees: [{ user_id: 'x' }] }] })
    const bare = { ...visit, assigneeIds: [], taskIds: [] }
    await applyLookAheadDrop(db, { visit: bare, plan: planDrop({ visit: bare, fromUserId: null, toUserId: 'b', newStart: '2026-12-08' }), fromUserId: null, toUserId: 'b' })
    expect(rpcs(calls)).toMatchObject([{ p_starts_at: null, p_add_people: ['b'], p_add_tasks: [{ taskId: 't5', userId: 'b' }], p_remove_tasks: [] }])
    const side = fake({})
    await applyLookAheadDrop(side.db, { visit, plan: planDrop({ visit, fromUserId: 'a', toUserId: 'a', newStart: '2026-12-09' }), fromUserId: 'a', toUserId: 'a' })
    expect(side.calls.map((c) => c[0])).toEqual(['rpc'])
    expect(rpcs(side.calls)).toMatchObject([{ p_add_tasks: [], p_remove_tasks: [], p_add_people: [], p_remove_people: [] }])
  })
})
