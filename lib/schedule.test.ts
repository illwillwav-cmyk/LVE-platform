import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import {
  addDaysKey, combineLocalDateTime, createScheduleVisit, monthGridKeys, moveScheduleVisit, startOfWeekKey, updateScheduleVisit, weekDayKeys,
  type ScheduleVisit,
} from './schedule'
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
  function fake() {
    const calls: unknown[] = []
    const row = { id: 'v1', job_id: 'j1' }
    const db = {
      from: (table: string) => ({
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
