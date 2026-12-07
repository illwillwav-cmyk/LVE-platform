import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from '@/lib/database.types'
import { dayText, milestoneViews, nextMilestone, nextVisitByTask, percentComplete, setTaskMilestone, taskFraction, unscheduled, type HubTask, type MilestoneRow } from './hub'

const t = (id: string, status: HubTask['status'], extra: Partial<HubTask> = {}): HubTask =>
  ({ id, title: id, status, progress_done: 0, progress_total: null, progress_unit: '', milestone_id: null, sort_order: 0, section_id: null, ...extra })
const m = (id: string, extra: Partial<MilestoneRow> = {}): MilestoneRow =>
  ({ id, job_id: 'j', title: id, due_date: null, reached_on: null, sort_order: 0, target_start: null, target_end: null, created_at: '2026-11-01T00:00:00Z', ...extra })

describe('taskFraction', () => {
  it('counts done and review as 1', () => {
    expect(taskFraction(t('a', 'done'))).toBe(1)
    expect(taskFraction(t('a', 'review'))).toBe(1)
  })
  it('counts the tech counter when a total is set, capped at 1', () => {
    expect(taskFraction(t('a', 'in_progress', { progress_done: 6, progress_total: 15 }))).toBe(0.4)
    expect(taskFraction(t('a', 'in_progress', { progress_done: 20, progress_total: 15 }))).toBe(1)
  })
  it('counts 0 with no total, whatever the status', () => {
    for (const s of ['todo', 'scheduled', 'in_progress', 'blocked'] as const) expect(taskFraction(t('a', s, { progress_done: 3 }))).toBe(0)
  })
})

describe('percentComplete', () => {
  it('is null with no tasks', () => expect(percentComplete([])).toEqual({ percent: null, done: 0, review: 0, total: 0 }))
  it('rounds down', () => expect(percentComplete([t('a', 'done'), t('b', 'todo'), t('c', 'todo')]).percent).toBe(33))
  it('shows 99.6% as 99 (Review focus 5)', () => {
    const tasks = [t('a', 'in_progress', { progress_done: 98, progress_total: 100 }), t('b', 'review'), t('c', 'done'), t('d', 'done'), t('e', 'done')]
    expect(percentComplete(tasks)).toEqual({ percent: 99, done: 3, review: 1, total: 5 })
  })
  it('reads 100 only when every task is finished', () => expect(percentComplete([t('a', 'done'), t('b', 'review')]).percent).toBe(100))
})

describe('milestoneViews', () => {
  const ms = [m('trim', { sort_order: 2, due_date: '2026-11-10' }), m('rough', { sort_order: 1, due_date: '2026-11-10', reached_on: '2026-11-11' })]
  const tasks = [t('a', 'done', { milestone_id: 'rough' }), t('b', 'todo', { milestone_id: 'trim' }), t('c', 'todo'), t('d', 'todo', { milestone_id: 'gone' })]
  const v = milestoneViews(ms, tasks, '2026-11-20')
  it('orders by sort_order and groups tasks', () => {
    expect(v.milestones.map((x) => [x.id, x.tasks.map((y) => y.id), x.percent])).toEqual([['rough', ['a'], 100], ['trim', ['b'], 0]])
    expect(v.none.map((x) => x.id)).toEqual(['c', 'd'])
  })
  it('is overdue only when past due and not reached', () => expect(v.milestones.map((x) => x.overdue)).toEqual([false, true]))
  it('is not overdue on its due day', () => expect(milestoneViews(ms, [], '2026-11-10').milestones[1].overdue).toBe(false))
  it('a milestone with no tasks has no percent', () => expect(milestoneViews(ms, [], '2026-11-20').milestones[0].percent).toBeNull())
  it('nextMilestone is the first not reached', () => {
    expect(nextMilestone(v.milestones)?.id).toBe('trim')
    expect(nextMilestone(v.milestones.slice(0, 1))).toBeNull()
  })
})

describe('nextVisitByTask and unscheduled', () => {
  const now = new Date('2026-11-20T12:00:00Z')
  const visits = [
    { id: 'past', starts_at: '2026-11-19T08:00:00Z', ends_at: '2026-11-19T10:00:00Z', status: 'scheduled' },
    { id: 'now', starts_at: '2026-11-20T11:00:00Z', ends_at: '2026-11-20T15:00:00Z', status: 'in_progress' },
    { id: 'gone', starts_at: '2026-11-21T08:00:00Z', ends_at: '2026-11-21T10:00:00Z', status: 'cancelled' },
    { id: 'late', starts_at: '2026-11-25T08:00:00Z', ends_at: '2026-11-25T10:00:00Z', status: 'scheduled' },
  ]
  const links = [
    { task_id: 'a', schedule_id: 'past' }, { task_id: 'a', schedule_id: 'late' }, { task_id: 'a', schedule_id: 'now' },
    { task_id: 'b', schedule_id: 'gone' }, { task_id: 'b', schedule_id: 'past' },
  ]
  const next = nextVisitByTask(links, visits, now)
  it('takes the earliest visit that has not ended, ignoring cancelled and past ones', () =>
    expect([...next]).toEqual([['a', '2026-11-20T11:00:00Z']]))
  it('lists open tasks with no next visit, never review or done', () =>
    expect(unscheduled([t('a', 'todo'), t('b', 'todo'), t('c', 'review'), t('d', 'done')], next).map((x) => x.id)).toEqual(['b']))
})

describe('setTaskMilestone', () => {
  it('throws the database message when no row changed', async () => {
    const db = { from: () => ({ update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }) } as unknown as SupabaseClient<Database>
    await expect(setTaskMilestone(db, 't1', 'm1')).rejects.toThrow('This task could not be moved')
  })
})

describe('dayText', () => it('reads a date key as a short day', () => expect(dayText('2026-12-04')).toBe('Fri Dec 4')))
