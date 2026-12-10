// Crew-safe: tech screens import this module's types and constants, so it imports only lib/paging and types,
// never a money module. (fetchTasks calls job_budget for hours; it returns nothing to a tech.)
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

export type TaskRow = Database['public']['Tables']['tasks']['Row']
export type TaskStatus = Database['public']['Enums']['task_status']
export type TaskPriority = Database['public']['Enums']['task_priority']
export interface Task extends TaskRow {
  assigneeIds: string[]
  job: { id: string; job_number: number; phase_no: number | null; title: string; customer_id: string; property_id: string | null }
  budgetHours: number | null // the section's baseline hours; null on a hand-made task and for a tech
  blockedBy: { id: string; reason: string } | null // the earliest open roadblock on it (the leads' screens)
}

export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
  { id: 'todo', label: 'To do' }, { id: 'scheduled', label: 'Scheduled' }, { id: 'in_progress', label: 'In progress' },
  { id: 'blocked', label: 'Blocked' }, { id: 'review', label: 'Ready for review' }, { id: 'done', label: 'Done' },
]
export const TASK_PRIORITIES: { id: TaskPriority; label: string }[] = [
  { id: 'urgent', label: 'Urgent' }, { id: 'high', label: 'High' }, { id: 'normal', label: 'Normal' }, { id: 'low', label: 'Low' },
]

export const tasksKey = (jobId?: string) => ['tasks', jobId ?? 'all'] as const
export const TASK_GONE = 'This task no longer exists'

// One job's tasks, or (no jobId) every task on an active job.
export async function fetchTasks(db: SupabaseClient<Database>, jobId?: string): Promise<Task[]> {
  const [rows, baseline] = await Promise.all([
    fetchAll((from, to) => {
      const q = db.from('tasks').select('*, job:jobs!inner(id, job_number, phase_no, title, customer_id, property_id), task_assignees(user_id), roadblocks(id, reason, status, created_at)')
      return (jobId ? q.eq('job_id', jobId) : q.eq('job.status', 'active')).order('sort_order').order('id').range(from, to)
    }),
    fetchAll((from, to) => db.rpc('job_budget', { p_job_id: jobId }).range(from, to)),
  ])
  const hours = new Map(baseline.map((b) => [`${b.job_id}/${b.section_id}`, b.labour_hours]))
  return rows.map(({ task_assignees, roadblocks, ...row }) => {
    const first = roadblocks.filter((r) => r.status === 'open').sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
    return {
      ...row,
      assigneeIds: task_assignees.map((a) => a.user_id),
      budgetHours: hours.get(`${row.job_id}/${row.section_id}`) ?? null,
      blockedBy: first ? { id: first.id, reason: first.reason } : null,
    }
  })
}

export type TaskEdit =
  | { type: 'task.add'; task: Task }
  | { type: 'task.update'; id: string; patch: Partial<Pick<TaskRow, 'title' | 'description' | 'special_instruction' | 'status' | 'priority' | 'due_date' | 'sort_order' | 'requires_photo' | 'progress_total' | 'progress_unit'>> }
  | { type: 'task.delete'; id: string }
  | { type: 'task.assign'; id: string; userId: string }
  | { type: 'task.unassign'; id: string; userId: string }

// The database refuses Blocked without an open roadblock, so the screens ask "What's blocking it?" instead of saving.
export const asksWhyBlocked = (e: TaskEdit): boolean => e.type === 'task.update' && e.patch.status === 'blocked'

// Idempotent: a saved edit is folded into the cache while it may still count as pending.
export function applyTaskEdit(tasks: Task[], e: TaskEdit): Task[] {
  const change = (id: string, f: (t: Task) => Task) => tasks.map((t) => (t.id === id ? f(t) : t))
  switch (e.type) {
    case 'task.add': return tasks.some((t) => t.id === e.task.id) ? tasks : [...tasks, e.task]
    case 'task.update': return change(e.id, (t) => ({ ...t, ...e.patch }))
    case 'task.delete': return tasks.filter((t) => t.id !== e.id)
    case 'task.assign': return change(e.id, (t) => (t.assigneeIds.includes(e.userId) ? t : { ...t, assigneeIds: [...t.assigneeIds, e.userId] }))
    case 'task.unassign': return change(e.id, (t) => ({ ...t, assigneeIds: t.assigneeIds.filter((u) => u !== e.userId) }))
  }
}

// `tasks` is the list before the edit (an assignment needs its task's job). A database refusal is thrown in its
// own words, with the original error as `cause`.
export async function saveTaskEdit(db: SupabaseClient<Database>, tasks: Task[], e: TaskEdit): Promise<void> {
  const done = ({ data, error }: { data?: unknown[] | null; error: { message: string } | null }, mustTouch = false) => {
    if (error) throw new Error(error.message, { cause: error })
    if (mustTouch && !data?.length) throw new Error(TASK_GONE)
  }
  switch (e.type) {
    case 'task.add': {
      const { id, job_id, title, description, status, priority, due_date, sort_order } = e.task
      return done(await db.from('tasks').insert({ id, job_id, title, description, status, priority, due_date, sort_order }))
    }
    case 'task.update': return done(await db.from('tasks').update(e.patch).eq('id', e.id).select('id'), true)
    case 'task.delete': return done(await db.from('tasks').delete().eq('id', e.id).select('id'), true)
    case 'task.assign': {
      const task = tasks.find((t) => t.id === e.id)
      if (!task) throw new Error(TASK_GONE)
      // ignoreDuplicates is required: without it the client sends ON CONFLICT DO UPDATE, and nobody may update task_assignees.
      return done(await db.from('task_assignees').upsert({ task_id: e.id, job_id: task.job_id, user_id: e.userId },
        { onConflict: 'task_id,user_id', ignoreDuplicates: true }))
    }
    // Zero rows is fine: already unassigned.
    case 'task.unassign': return done(await db.from('task_assignees').delete().match({ task_id: e.id, user_id: e.userId }))
  }
}

const byOrder = (a: Task, b: Task) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)

// The task at the end of its column in `tasks`. The screen calls this again as it sends a new task off, with the list
// as it is at that instant: several tasks added faster than the screen redraws would otherwise all get the same number.
export const atEnd = (tasks: Task[], task: Task): Task => ({ ...task, sort_order: moveTask(tasks, task.id, task.status, null).sort_order })

export function newTask(job: Task['job'], title: string, status: TaskStatus, tasks: Task[], userId: string): Task {
  return atEnd(tasks, {
    id: crypto.randomUUID(), created_at: new Date().toISOString(), job_id: job.id, section_id: null, title, description: '', special_instruction: '',
    status, priority: 'normal', due_date: null, sort_order: 0, created_by: userId, requires_photo: false,
    progress_done: 0, progress_total: null, progress_unit: '', milestone_id: null, punch: false,
    assigneeIds: [], job, budgetHours: null, blockedBy: null,
  })
}

export interface TaskFilter { assignee: string | 'unassigned' | null; statuses: TaskStatus[] } // null / [] = no filter

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// ?assignee=me|unassigned|none|<uuid>&status=todo,blocked ; unknown values are ignored. No query string means Everyone.
export function parseTaskFilter(params: URLSearchParams, myId: string): TaskFilter {
  const a = params.get('assignee')
  const wanted = (params.get('status') ?? '').split(',')
  return {
    assignee: a === 'me' ? myId : a === 'unassigned' || a === 'none' ? 'unassigned' : a && UUID.test(a) ? a : null,
    statuses: TASK_STATUSES.map((s) => s.id).filter((s) => wanted.includes(s)),
  }
}

// The inverse; '' when nothing is filtered. Own id is written as 'me' so a shared link means the reader.
export function taskFilterParams(f: TaskFilter, myId: string): string {
  return [
    f.assignee && `assignee=${f.assignee === myId ? 'me' : f.assignee}`,
    f.statuses.length && `status=${f.statuses.join(',')}`,
  ].filter(Boolean).join('&')
}

export function filterTasks(tasks: Task[], f: TaskFilter): Task[] {
  return tasks.filter((t) =>
    (f.assignee === null || (f.assignee === 'unassigned' ? t.assigneeIds.length === 0 : t.assigneeIds.includes(f.assignee))) &&
    (f.statuses.length === 0 || f.statuses.includes(t.status)))
}

// Always six groups, in workflow order.
export function groupByStatus(tasks: Task[]): { status: TaskStatus; label: string; tasks: Task[] }[] {
  return TASK_STATUSES.map((s) => ({ status: s.id, label: s.label, tasks: tasks.filter((t) => t.status === s.id).sort(byOrder) }))
}

// Where a task lands in column `to`, just above `beforeId` (null = at the end). `tasks` must be the unfiltered list,
// so a card hidden by a filter still keeps its place.
export function moveTask(tasks: Task[], id: string, to: TaskStatus, beforeId: string | null): { status: TaskStatus; sort_order: number } {
  const column = tasks.filter((t) => t.status === to && t.id !== id).sort(byOrder)
  const i = column.findIndex((t) => t.id === beforeId)
  const sort_order = i < 0 ? (column.at(-1)?.sort_order ?? 0) + 1
    : i === 0 ? column[0].sort_order - 1
    : (column[i - 1].sort_order + column[i].sort_order) / 2
  return { status: to, sort_order }
}

// The edits that put a card where moveTask says. One, except when the two cards it lands between share a sort_order
// (tasks of different jobs do on the all-jobs board, where each job numbers its own): no number fits between them,
// so the tied cards from `beforeId` down are spaced out after it, short of the next card.
export function moveEdits(tasks: Task[], id: string, to: TaskStatus, beforeId: string | null): TaskEdit[] {
  const column = tasks.filter((t) => t.status === to && t.id !== id).sort(byOrder)
  const i = column.findIndex((t) => t.id === beforeId)
  const tie = column[i]?.sort_order
  if (i < 1 || column[i - 1].sort_order !== tie) return [{ type: 'task.update', id, patch: moveTask(tasks, id, to, beforeId) }]
  const tied = column.slice(i).filter((t) => t.sort_order === tie)
  const step = ((column[i + tied.length]?.sort_order ?? tie + 1) - tie) / (tied.length + 2)
  return [
    { type: 'task.update', id, patch: { status: to, sort_order: tie + step } },
    ...tied.map((t, k): TaskEdit => ({ type: 'task.update', id: t.id, patch: { sort_order: tie + step * (k + 2) } })),
  ]
}

// moveTask's beforeId for a card dropped on card `overId`. `column` = the cards shown in overId's column, in order.
// Dragged down its own column the card lands below the one it is dropped on (where the list shows it while dragging);
// every other drop lands above it.
export function dropBeforeId(column: Task[], activeId: string, overId: string): string | null {
  const from = column.findIndex((t) => t.id === activeId)
  const over = column.findIndex((t) => t.id === overId)
  return from >= 0 && from < over ? column[over + 1]?.id ?? null : overId
}

// `today` is YYYY-MM-DD on the reader's own calendar.
export function isOverdue(t: Pick<TaskRow, 'due_date' | 'status'>, today: string): boolean {
  return t.due_date !== null && t.due_date < today && t.status !== 'done'
}

export type KeyAction = { type: 'focus'; delta: 1 | -1 } | { type: 'edit' } | { type: 'status'; status: TaskStatus }
  | { type: 'assign' } | { type: 'quickAdd' } | { type: 'move'; delta: 1 | -1 } | { type: 'open' }

// The caller ignores keys while an input, textarea or select has focus.
export function taskKeyAction(key: string, shift: boolean, view: 'list' | 'board'): KeyAction | null {
  if (shift) {
    if (view === 'board' && key === 'ArrowRight') return { type: 'move', delta: 1 }
    if (view === 'board' && key === 'ArrowLeft') return { type: 'move', delta: -1 }
    return null
  }
  if (key === 'ArrowDown') return { type: 'focus', delta: 1 }
  if (key === 'ArrowUp') return { type: 'focus', delta: -1 }
  if (key === 'Enter') return { type: view === 'list' ? 'edit' : 'open' }
  if (key === 'a') return { type: 'assign' }
  if (key === 'n') return { type: 'quickAdd' }
  const status = /^[1-6]$/.test(key) ? TASK_STATUSES[Number(key) - 1] : undefined
  return status ? { type: 'status', status: status.id } : null
}
