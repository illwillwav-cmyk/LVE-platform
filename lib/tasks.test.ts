import { beforeEach, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MutationObserver, QueryClient } from '@tanstack/react-query'
import type { Database } from './database.types'
import { optimisticMutationOptions, readOptimistic } from './optimistic'
import { matchesPlace } from './place-filter'
import {
  applyTaskEdit, asksWhyBlocked, atEnd, dropBeforeId, fetchTasks, filterTasks, groupByStatus, isOverdue, moveEdits, moveTask, newTask, parseTaskFilter, saveTaskEdit, taskFilterParams,
  taskKeyAction, type Task, type TaskEdit, type TaskStatus,
} from './tasks'

const job = { id: 'j', job_number: 1001, phase_no: null, title: 'Job', customer_id: 'c1', property_id: 's1' }
const t = (id: string, status: TaskStatus, sort_order: number, assigneeIds: string[] = [], extra: Partial<Task> = {}): Task => ({
  id, created_at: '2026-11-14T00:00:00Z', job_id: 'j', section_id: null, title: id, description: '', special_instruction: '', status, priority: 'normal',
  due_date: null, sort_order, created_by: null, requires_photo: false, progress_done: 0, progress_total: null, progress_unit: '', milestone_id: null, punch: false, assigneeIds, job, budgetHours: null, blockedBy: null, ...extra,
})
const all = [t('a', 'todo', 1, ['u1']), t('b', 'todo', 2), t('c', 'todo', 3, ['u2']), t('d', 'blocked', 1, ['u1']), t('e', 'done', 1)]

it('assign and unassign are idempotent', () => { const e = { type: 'task.assign', id: 'b', userId: 'u1' } as const
  expect(applyTaskEdit(applyTaskEdit(all, e), e).find((x) => x.id === 'b')!.assigneeIds).toEqual(['u1'])
  expect(applyTaskEdit(all, { type: 'task.unassign', id: 'a', userId: 'u1' }).find((x) => x.id === 'a')!.assigneeIds).toEqual([]) })
it('add is idempotent and delete removes', () => { const n = newTask(job, 'New', 'todo', all, 'u1')
  expect(n.sort_order).toBe(4); expect(applyTaskEdit(applyTaskEdit(all, { type: 'task.add', task: n }), { type: 'task.add', task: n })).toHaveLength(6)
  expect(applyTaskEdit(all, { type: 'task.delete', id: 'a' })).toHaveLength(4) })
it('four tasks added faster than the screen redraws get four increasing orders', () => {
  const queryClient = new QueryClient()
  queryClient.setQueryData(['tasks', 'j'], all)
  const options = optimisticMutationOptions<Task[], TaskEdit>({ queryClient, queryKey: ['tasks', 'j'], mutationKey: ['task-edit', 'j'],
    apply: applyTaskEdit, mutationFn: () => new Promise(() => {}), errorMessage: () => '' })   // never saved: all four stay pending
  const stale = newTask(job, 'x', 'todo', all, 'u1')   // what a render that has not caught up would make, four times over
  const sent = ['w', 'x', 'y', 'z'].map((id) => {
    const task = atEnd(readOptimistic<Task[], TaskEdit>(queryClient, ['tasks', 'j'], ['task-edit', 'j'], applyTaskEdit)!, { ...stale, id })
    void new MutationObserver(queryClient, options).mutate({ type: 'task.add', task })
    return task.sort_order
  })
  expect(sent).toEqual([4, 5, 6, 7])
  expect(moveTask(readOptimistic<Task[], TaskEdit>(queryClient, ['tasks', 'j'], ['task-edit', 'j'], applyTaskEdit)!, 'd', 'todo', 'y').sort_order).toBe(5.5) })
it('filters by assignee, unassigned and status together', () => {
  expect(filterTasks(all, { assignee: 'u1', statuses: [] }).map((x) => x.id)).toEqual(['a', 'd'])
  expect(filterTasks(all, { assignee: 'unassigned', statuses: [] }).map((x) => x.id)).toEqual(['b', 'e'])
  expect(filterTasks(all, { assignee: 'u1', statuses: ['blocked'] }).map((x) => x.id)).toEqual(['d']) })
it('round-trips the filter through the URL, with "me" and "none"', () => {
  const f = parseTaskFilter(new URLSearchParams('assignee=me&status=todo,blocked,nonsense'), 'u1')
  expect(f).toEqual({ assignee: 'u1', statuses: ['todo', 'blocked'] }); expect(taskFilterParams(f, 'u1')).toBe('assignee=me&status=todo,blocked')
  expect(parseTaskFilter(new URLSearchParams('assignee=none'), 'u1')).toEqual({ assignee: 'unassigned', statuses: [] })
  expect(taskFilterParams({ assignee: null, statuses: [] }, 'u1')).toBe('') })
it('always returns six groups in workflow order', () => { const g = groupByStatus(all)
  expect(g.map((x) => x.status)).toEqual(['todo', 'scheduled', 'in_progress', 'blocked', 'review', 'done']); expect(g[0].tasks.map((x) => x.id)).toEqual(['a', 'b', 'c']) })
it('drops a card at the end, at the top, and between two cards', () => {
  expect(moveTask(all, 'd', 'todo', null)).toEqual({ status: 'todo', sort_order: 4 })
  expect(moveTask(all, 'd', 'todo', 'a')).toEqual({ status: 'todo', sort_order: 0 })
  expect(moveTask(all, 'd', 'todo', 'c')).toEqual({ status: 'todo', sort_order: 2.5 })
  expect(moveTask(all, 'a', 'scheduled', null)).toEqual({ status: 'scheduled', sort_order: 1 }) })
it('reorders inside one column without counting the moved card', () => expect(moveTask(all, 'a', 'todo', null)).toEqual({ status: 'todo', sort_order: 4 }))
it('places a card just above its target even when a filter hides the card between', () =>   // b is hidden by the filter; dropping on c still lands between b and c
  expect(moveTask(all, 'd', 'todo', 'c').sort_order).toBe(2.5))
it('drops above the card it lands on, except when dragged down its own column', () => {
  const todo = groupByStatus(all)[0].tasks
  expect(dropBeforeId(todo, 'd', 'b')).toBe('b')        // from another column: above b
  expect(dropBeforeId(todo, 'c', 'a')).toBe('a')        // dragged up: above a
  expect(dropBeforeId(todo, 'a', 'b')).toBe('c')        // dragged down: below b, so before c
  expect(dropBeforeId(todo, 'a', 'c')).toBeNull()       // dragged down onto the last card: the end
  expect(moveTask(all, 'a', 'todo', dropBeforeId(todo, 'a', 'b'))).toEqual({ status: 'todo', sort_order: 2.5 }) })
it('lands directly above a card that shares its sort order with the card before it (two jobs on one board)', () => {
  const at = (id: string, sort_order: number, created_at: string) => t(id, 'todo', sort_order, [], { created_at })
  const two = [at('a1', 1, '2026-11-01T00:00:00Z'), at('a2', 2, '2026-11-01T00:00:00Z'), at('b1', 1, '2026-11-02T00:00:00Z'),
    at('b2', 2, '2026-11-02T00:00:00Z'), at('b3', 2, '2026-11-02T00:00:01Z'), t('x', 'scheduled', 1, [], { created_at: '2026-11-03T00:00:00Z' })]
  const todo = (list: Task[]) => groupByStatus(list)[0].tasks.map((c) => c.id)
  const drop = (list: Task[], id: string, overId: string) =>
    moveEdits(list, id, 'todo', dropBeforeId(groupByStatus(list)[0].tasks, id, overId)).reduce(applyTaskEdit, list)
  expect(todo(two)).toEqual(['a1', 'b1', 'a2', 'b2', 'b3'])
  const once = drop(two, 'x', 'b1')
  expect(todo(once)).toEqual(['a1', 'x', 'b1', 'a2', 'b2', 'b3'])
  expect(todo(drop(once, 'x', 'b2'))).toEqual(['a1', 'b1', 'a2', 'b2', 'x', 'b3'])     // dragged down: below b2, which ties with a2 and b3
  expect(todo(drop(once, 'b3', 'b2'))).toEqual(['a1', 'x', 'b1', 'a2', 'b3', 'b2'])    // dragged up inside the column, between tied cards
  expect(moveEdits(all, 'd', 'todo', 'c')).toEqual([{ type: 'task.update', id: 'd', patch: { status: 'todo', sort_order: 2.5 } }]) })
it('knows overdue', () => { expect(isOverdue({ due_date: '2026-11-13', status: 'todo' }, '2026-11-14')).toBe(true)
  expect(isOverdue({ due_date: '2026-11-13', status: 'done' }, '2026-11-14')).toBe(false); expect(isOverdue({ due_date: null, status: 'todo' }, '2026-11-14')).toBe(false) })
it('maps keys', () => { expect(taskKeyAction('3', false, 'list')).toEqual({ type: 'status', status: 'in_progress' })
  expect(taskKeyAction('ArrowRight', true, 'board')).toEqual({ type: 'move', delta: 1 }); expect(taskKeyAction('ArrowRight', true, 'list')).toBeNull()
  expect(taskKeyAction('Enter', false, 'list')).toEqual({ type: 'edit' }); expect(taskKeyAction('Enter', false, 'board')).toEqual({ type: 'open' })
  expect(taskKeyAction('n', false, 'board')).toEqual({ type: 'quickAdd' }); expect(taskKeyAction('x', false, 'list')).toBeNull() })

// saveTaskEdit, against a hand-rolled fake db that records { table, op, row?, options?, patch?, match? } and returns what the test sets
let calls: unknown[] = []
let touched: { id: string }[] = []
beforeEach(() => { calls = []; touched = [] })
const db = {
  from: (table: string) => ({
    insert: async (row: unknown) => { calls.push({ table, op: 'insert', row }); return { error: null } },
    upsert: async (row: unknown, options: unknown) => { calls.push({ table, op: 'upsert', row, options }); return { error: null } },
    update: (patch: unknown) => ({
      eq: (col: string, v: string) => ({ select: async () => { calls.push({ table, op: 'update', patch, match: { [col]: v } }); return { data: touched, error: null } } }),
    }),
    delete: () => ({
      eq: (col: string, v: string) => ({ select: async () => { calls.push({ table, op: 'delete', match: { [col]: v } }); return { data: touched, error: null } } }),
      match: async (match: unknown) => { calls.push({ table, op: 'delete', match }); return { data: touched, error: null } },
    }),
  }),
} as unknown as SupabaseClient<Database>

it('assigns with an insert that ignores a duplicate, never an update', async () => {
  await saveTaskEdit(db, all, { type: 'task.assign', id: 'b', userId: 'u1' })
  expect(calls).toEqual([{ table: 'task_assignees', op: 'upsert', row: { task_id: 'b', job_id: 'j', user_id: 'u1' },
    options: { onConflict: 'task_id,user_id', ignoreDuplicates: true } }]) })
it('unassigning someone who is already off the task is not an error', async () =>   // delete returns no rows
  expect(saveTaskEdit(db, all, { type: 'task.unassign', id: 'a', userId: 'u9' })).resolves.toBeUndefined())
it('adds the task row with its client-made id', async () => { const n = newTask(job, 'New', 'todo', all, 'u1')
  await saveTaskEdit(db, all, { type: 'task.add', task: n })
  expect(calls[0]).toMatchObject({ table: 'tasks', op: 'insert', row: { id: n.id, job_id: 'j', title: 'New', status: 'todo', sort_order: 4 } }) })
it('says so when an update or a delete touches no row', async () => {              // both return { data: [], error: null }
  await expect(saveTaskEdit(db, all, { type: 'task.update', id: 'a', patch: { title: 'x' } })).rejects.toThrow('This task no longer exists')
  await expect(saveTaskEdit(db, all, { type: 'task.delete', id: 'a' })).rejects.toThrow('This task no longer exists') })

it('a move to Blocked asks why; any other edit does not', () => {
  expect(asksWhyBlocked({ type: 'task.update', id: 'a', patch: { status: 'blocked', sort_order: 2 } })).toBe(true)
  expect(asksWhyBlocked({ type: 'task.update', id: 'a', patch: { status: 'review' } })).toBe(false)
  expect(asksWhyBlocked({ type: 'task.update', id: 'a', patch: { sort_order: 2 } })).toBe(false)
  expect(asksWhyBlocked({ type: 'task.add', task: t('n', 'todo', 1) })).toBe(false)
  expect(asksWhyBlocked({ type: 'task.assign', id: 'a', userId: 'u1' })).toBe(false) })

// A database stub: from(table) and rpc(name) both answer `rows[name]` at .range().
const stubDb = (rows: Record<string, unknown[]>, calls: string[] = []) => {
  const chain = (name: string): unknown => new Proxy({}, { get: (_o, k) =>
    k === 'range' ? async () => ({ data: rows[name], error: null }) : () => chain(name) })
  return { from: chain, rpc: (name: string, args: unknown) => (calls.push(`${name} ${JSON.stringify(args)}`), chain(name)) } as unknown as SupabaseClient<Database>
}
it('fetchTasks keeps the earliest open roadblock as blockedBy', async () => {
  const rb = (id: string, status: string, created_at: string) => ({ id, reason: `reason ${id}`, status, created_at })
  const rows: Record<string, unknown[]> = {
    tasks: [
      { ...t('a', 'blocked', 1), task_assignees: [{ user_id: 'u1' }],
        roadblocks: [rb('r1', 'resolved', '2026-11-01T00:00:00Z'), rb('r3', 'open', '2026-11-03T00:00:00Z'), rb('r2', 'open', '2026-11-02T00:00:00Z')] },
      { ...t('b', 'todo', 2), task_assignees: [], roadblocks: [rb('r4', 'resolved', '2026-11-01T00:00:00Z')] },
    ],
    job_budget: [],
  }
  const list = await fetchTasks(stubDb(rows), 'j')
  expect(list.map((x) => [x.id, x.blockedBy])).toEqual([['a', { id: 'r2', reason: 'reason r2' }], ['b', null]])
  expect(list[0]).not.toHaveProperty('roadblocks')
  expect(list[0].assigneeIds).toEqual(['u1']) })
it('budget hours come from job_budget', async () => {
  const budget = (job_id: string, section_id: string | null, labour_hours: number | null) => ({ job_id, estimate_number: 1001, version_no: 1,
    project_title: null, section_id, section_name: 'Cameras', sort_order: 1, is_alternate: false, labour_hours, material_cost_cents: 6011 })
  const rows: Record<string, unknown[]> = {
    tasks: [{ ...t('a', 'todo', 1, [], { section_id: 's1' }), task_assignees: [], roadblocks: [] }, { ...t('b', 'todo', 2), task_assignees: [], roadblocks: [] }],
    job_budget: [budget('j', 's1', 8), budget('j2', null, null)],
  }
  const calls: string[] = []
  expect((await fetchTasks(stubDb(rows, calls), 'j')).map((x) => [x.id, x.budgetHours])).toEqual([['a', 8], ['b', null]])
  await fetchTasks(stubDb(rows, calls))
  expect(calls).toEqual(['job_budget {"p_job_id":"j"}', 'job_budget {}']) })
it('carries the job\'s customer and site for the place filter', () => expect(all.filter((t) => matchesPlace(t.job, { customerId: 'c1', siteId: 's1' }))).toHaveLength(all.length))
