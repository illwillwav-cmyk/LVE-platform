// Crew-safe scheduling helpers and queries for Office (/schedule), Supervisors (/field/schedule), and Techs (/my).
// Zero money, pricing, or cost imports — 100% Tech-Wall safe.
import type { SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, azMidnight, PHOENIX, phoenixDay, phoenixHhmm, phoenixTime, phoenixToday } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { taskReassign, type DropPlan } from '@/lib/look-ahead'
import type { PinTone } from '@/lib/plans'

export type ScheduleRow = Database['public']['Tables']['job_schedules']['Row']
export type ScheduleStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled'

export interface ScheduleJobInfo {
  id: string
  job_number: number
  phase_no: number | null
  title: string
  customer_name: string
  site_address: string
  site_contact?: string
  status: string
}

export interface ScheduleVisit extends ScheduleRow {
  job: ScheduleJobInfo | null
  assigneeIds: string[]
  taskCount?: number
  taskIds?: string[]   // the linked tasks (job_schedule_tasks), from fetchSchedules
}

export const SCHEDULE_STATUSES: { value: ScheduleStatus; label: string; tone: string }[] = [
  { value: 'scheduled', label: 'Scheduled', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  { value: 'in_progress', label: 'In progress', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  { value: 'completed', label: 'Completed', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  { value: 'cancelled', label: 'Cancelled', tone: 'border-neutral-300 bg-neutral-100 text-neutral-600 line-through' },
]

export function scheduleStatusTone(status: string): string {
  return SCHEDULE_STATUSES.find((s) => s.value === status)?.tone ?? 'border-sky-300 bg-sky-50 text-sky-900'
}

// The Studio status tone for a visit; anything unknown reads as scheduled, like scheduleStatusTone.
const VISIT_TONE: Record<string, PinTone> = { scheduled: 'scheduled', in_progress: 'prog', completed: 'done', cancelled: 'todo' }
export const visitTone = (status: string): PinTone => VISIT_TONE[status] ?? 'scheduled'

// Day keys are Arizona days (lib/az-clock.ts): the day this moment falls on in Phoenix.
export function toLocalDateKey(d: Date): string {
  return phoenixDay(d)
}

// For calendar arithmetic and labels only (day of month, month): the key's date at this device's midnight, read back
// with getDate()/getMonth(). Never send it to the database; azMidnight(key) is the moment the day starts.
export function fromLocalDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}

// The key of a fromLocalDateKey date after calendar arithmetic on it (setMonth): its own date fields, no zone change.
export function calendarKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addDaysKey(key: string, days: number): string {
  return addCalendarDays(key, days)
}

// Monday-first week start
export function startOfWeekKey(key: string): string {
  const dow = (fromLocalDateKey(key).getDay() + 6) % 7 // Mon=0 .. Sun=6
  return addCalendarDays(key, -dow)
}

export function weekDayKeys(anchorKey: string): string[] {
  const start = startOfWeekKey(anchorKey)
  return Array.from({ length: 7 }, (_, i) => addDaysKey(start, i))
}

export function monthGridKeys(anchorKey: string): string[] {
  const start = startOfWeekKey(`${anchorKey.slice(0, 8)}01`)
  return Array.from({ length: 42 }, (_, i) => addDaysKey(start, i))
}

export function formatShortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { timeZone: PHOENIX, hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(/\s+/g, '')
}

export function formatTimeRange(startAt: string, endAt: string): string {
  return `${formatShortTime(startAt)}–${formatShortTime(endAt)}`
}

// The visit dialog's date and time fields are Arizona time.
export function localTimeInput(iso: string): string {
  return phoenixHhmm(new Date(iso))
}

export function combineLocalDateTime(dateKey: string, hhmm: string): string {
  const [hh, mm] = hhmm.split(':').map(Number)
  return phoenixTime(dateKey, hh || 0, mm || 0).toISOString()
}

export const schedulesKey = (fromKey: string, toKey: string) => ['schedules', fromKey, toKey] as const
export const mySchedulesKey = ['my', 'schedules'] as const
export const scheduleActiveJobsKey = ['schedules', 'active-jobs'] as const

export async function fetchSchedules(
  db: SupabaseClient<Database>,
  fromKey: string,
  toKey: string,
): Promise<ScheduleVisit[]> {
  const fromIso = azMidnight(fromKey).toISOString()
  const toIso = azMidnight(addDaysKey(toKey, 1)).toISOString()
  const { data: rows, error } = await db
    .from('job_schedules')
    .select('*, job:jobs(id, job_number, phase_no, title, customer_name, site_address, status), job_schedule_tasks(task_id)')
    .lt('starts_at', toIso)
    .gt('ends_at', fromIso)
    .order('starts_at')
  if (error) throw error
  if (!rows.length) return []

  const ids = rows.map((r) => r.id)
  const { data: assignees, error: aErr } = await db
    .from('job_schedule_assignees')
    .select('schedule_id, user_id')
    .in('schedule_id', ids)
  if (aErr) throw aErr

  const bySched = new Map<string, string[]>()
  for (const a of assignees) {
    const list = bySched.get(a.schedule_id)
    if (list) list.push(a.user_id)
    else bySched.set(a.schedule_id, [a.user_id])
  }

  return rows.map(({ job_schedule_tasks: links, ...r }) => ({
    ...r,
    job: r.job as unknown as ScheduleJobInfo | null,
    assigneeIds: bySched.get(r.id) ?? [],
    taskCount: links.length,
    taskIds: links.map((l) => l.task_id),
  }))
}

export async function fetchMySchedules(db: SupabaseClient<Database>, userId: string): Promise<ScheduleVisit[]> {
  const startOfToday = azMidnight(phoenixToday()).toISOString()
  const { data: links, error: lErr } = await db
    .from('job_schedule_assignees')
    .select('schedule_id')
    .eq('user_id', userId)
  if (lErr) throw lErr
  const ids = links.map((l) => l.schedule_id)
  if (!ids.length) return []

  const { data: rows, error } = await db
    .from('job_schedules')
    .select('*, job:jobs(id, job_number, phase_no, title, customer_name, site_address, site_contact, status)')
    .in('id', ids)
    .gte('ends_at', startOfToday)
    .order('starts_at')
  if (error) throw error
  return rows.map((r) => ({
    ...r,
    job: r.job as unknown as ScheduleJobInfo | null,
    assigneeIds: [userId],
  }))
}

export async function fetchActiveJobsForSchedule(db: SupabaseClient<Database>): Promise<ScheduleJobInfo[]> {
  const { data, error } = await db
    .from('jobs')
    .select('id, job_number, phase_no, title, customer_name, site_address, status')
    .eq('status', 'active')
    .order('job_number', { ascending: false })
  if (error) throw error
  return data
}

export interface VisitInput {
  jobId: string
  title: string
  notes: string
  startAt: string
  endAt: string
  allDay?: boolean
  status?: ScheduleStatus
  assigneeIds: string[]
  taskIds?: string[]
}

// The visit's task links, replaced whole like its assignees. Unlinking never changes a task's status.
async function writeVisitTasks(db: SupabaseClient<Database>, scheduleId: string, jobId: string, taskIds: string[]) {
  if (!taskIds.length) return
  const { error } = await db.from('job_schedule_tasks').insert(taskIds.map((task_id) => ({ schedule_id: scheduleId, job_id: jobId, task_id })))
  if (error) throw error
}

// Saving a visit gives tasks to `people` exactly as dragging the visit onto each of them would (visitTaskReassign:
// the open linked tasks, or with none linked every open unassigned task on the job), in one apply_look_ahead_move call.
// Adds only: taking someone off a visit leaves their tasks alone.
async function giveVisitTasks(db: SupabaseClient<Database>, visit: Pick<ScheduleVisit, 'id' | 'job_id' | 'taskIds'>, people: string[]) {
  const addTasks: { taskId: string; userId: string }[] = []
  for (const userId of people) {
    const { add } = await visitTaskReassign(db, visit, null, userId)
    addTasks.push(...add.map((taskId) => ({ taskId, userId })))
  }
  if (!addTasks.length) return
  const none = { starts_at: '', ends_at: '' }
  await applyLookAheadChange(db, { visitId: visit.id, jobId: visit.job_id, dates: null, was: none, addPeople: [], removePeople: [], addTasks, removeTasks: [] })
}

export async function createScheduleVisit(db: SupabaseClient<Database>, input: VisitInput): Promise<ScheduleRow> {
  const { data, error } = await db
    .from('job_schedules')
    .insert({
      job_id: input.jobId,
      title: input.title.trim(),
      notes: input.notes.trim(),
      starts_at: input.startAt,
      ends_at: input.endAt,
      all_day: !!input.allDay,
      ...(input.status ? { status: input.status } : {}),
    })
    .select('*')
    .single()
  if (error) throw error

  if (input.assigneeIds.length > 0) {
    const { error: aErr } = await db
      .from('job_schedule_assignees')
      .insert(input.assigneeIds.map((user_id) => ({ schedule_id: data.id, job_id: input.jobId, user_id })))
    if (aErr) throw aErr
  }
  await writeVisitTasks(db, data.id, input.jobId, input.taskIds ?? [])
  await giveVisitTasks(db, { id: data.id, job_id: input.jobId, taskIds: input.taskIds ?? [] }, input.assigneeIds)
  return data
}

export async function updateScheduleVisit(db: SupabaseClient<Database>, id: string, input: VisitInput): Promise<ScheduleRow> {
  const { data: was, error: wErr } = await db.from('job_schedule_assignees').select('user_id').eq('schedule_id', id)
  if (wErr) throw wErr
  // Links carry the visit's job id, so clear the ones that won't survive before the visit's job can change.
  const { error: delErr } = await db.from('job_schedule_assignees').delete().eq('schedule_id', id)
  if (delErr) throw delErr
  const staleTasks = db.from('job_schedule_tasks').delete().eq('schedule_id', id)
  const { error: tDelErr } = await (input.taskIds ? staleTasks : staleTasks.neq('job_id', input.jobId))
  if (tDelErr) throw tDelErr
  const { data, error } = await db
    .from('job_schedules')
    .update({
      job_id: input.jobId,
      title: input.title.trim(),
      notes: input.notes.trim(),
      starts_at: input.startAt,
      ends_at: input.endAt,
      all_day: !!input.allDay,
      ...(input.status ? { status: input.status } : {}),
    })
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw error

  if (input.assigneeIds.length > 0) {
    const { error: insErr } = await db
      .from('job_schedule_assignees')
      .insert(input.assigneeIds.map((user_id) => ({ schedule_id: id, job_id: input.jobId, user_id })))
    if (insErr) throw insErr
  }
  if (input.taskIds) await writeVisitTasks(db, id, input.jobId, input.taskIds)
  // New ticks go to the whole crew; otherwise only people new on the visit get tasks, so an edit of the time or notes
  // doesn't hand back a task the office took off someone.
  const before = new Set(was.map((a) => a.user_id))
  const people = input.taskIds ? input.assigneeIds : input.assigneeIds.filter((u) => !before.has(u))
  let taskIds = input.taskIds
  if (!taskIds && people.length) {
    const { data: links, error: lErr } = await db.from('job_schedule_tasks').select('task_id').eq('schedule_id', id)
    if (lErr) throw lErr
    taskIds = links.map((l) => l.task_id)
  }
  await giveVisitTasks(db, { id, job_id: input.jobId, taskIds: taskIds ?? [] }, people)
  return data
}

export async function moveScheduleVisit(
  db: SupabaseClient<Database>,
  visit: ScheduleVisit,
  targetDayKey: string,
  fromUserId: string | null,
  toUserId: string | null,
): Promise<void> {
  const oldStart = new Date(visit.starts_at)
  const durationMs = Math.max(30 * 60_000, new Date(visit.ends_at).getTime() - oldStart.getTime())
  // Same Arizona wall time on the new day.
  const [hh, mm] = phoenixHhmm(oldStart).split(':').map(Number)
  const newStart = phoenixTime(targetDayKey, hh, mm)
  const newEnd = new Date(newStart.getTime() + durationMs)

  const { error } = await db
    .from('job_schedules')
    .update({ starts_at: newStart.toISOString(), ends_at: newEnd.toISOString() })
    .eq('id', visit.id)
  if (error) throw error

  if (toUserId !== fromUserId) {
    const next = new Set(visit.assigneeIds)
    if (fromUserId) next.delete(fromUserId)
    if (toUserId) next.add(toUserId)
    const { error: delErr } = await db.from('job_schedule_assignees').delete().eq('schedule_id', visit.id)
    if (delErr) throw delErr
    const list = [...next]
    if (list.length > 0) {
      const { error: insErr } = await db
        .from('job_schedule_assignees')
        .insert(list.map((user_id) => ({ schedule_id: visit.id, job_id: visit.job_id, user_id })))
      if (insErr) throw insErr
    }
  }
}

// One Look-ahead drop as plain writes, so Undo is the same change turned around.
export interface LookAheadChange {
  visitId: string
  jobId: string
  dates: { starts_at: string; ends_at: string } | null   // null: the dates stay
  was: { starts_at: string; ends_at: string }
  addPeople: string[]
  removePeople: string[]
  addTasks: { taskId: string; userId: string }[]
  removeTasks: { taskId: string; userId: string }[]
}

export const invertLookAheadChange = (c: LookAheadChange): LookAheadChange => ({
  ...c, dates: c.dates && c.was, was: c.dates ?? c.was,
  addPeople: c.removePeople, removePeople: c.addPeople, addTasks: c.removeTasks, removeTasks: c.addTasks,
})

// The whole change in one transaction (apply_look_ahead_move, security invoker: the tables' own RLS decides every write).
export async function applyLookAheadChange(db: SupabaseClient<Database>, c: LookAheadChange): Promise<void> {
  const { error } = await db.rpc('apply_look_ahead_move', {
    p_visit_id: c.visitId,
    // null keeps the dates (the generated types don't know the argument may be null)
    p_starts_at: c.dates?.starts_at ?? (null as unknown as string),
    p_ends_at: c.dates?.ends_at ?? (null as unknown as string),
    p_add_people: c.addPeople,
    p_remove_people: c.removePeople,
    p_add_tasks: c.addTasks,
    p_remove_tasks: c.removeTasks,
  })
  if (error) throw error
}

// Which task assignees a drop from `fromUserId` to `toUserId` changes (lib/look-ahead taskReassign, with the data it needs).
async function visitTaskReassign(db: SupabaseClient<Database>, visit: Pick<ScheduleVisit, 'id' | 'job_id' | 'taskIds'>, fromUserId: string | null, toUserId: string) {
  let linked = visit.taskIds ?? []
  const assigned: Record<string, string[]> = {}
  let open: string[] = []
  const others: string[][] = []
  if (!linked.length) {
    const { data, error } = await db.from('tasks').select('id, task_assignees(user_id)').eq('job_id', visit.job_id).neq('status', 'done')
    if (error) throw error
    open = data.filter((t) => !t.task_assignees.length).map((t) => t.id)
  } else {
    // finished work keeps its people
    const { data, error } = await db.from('tasks').select('id, status, task_assignees(user_id)').in('id', linked)
    if (error) throw error
    for (const t of data) if (t.status !== 'done') assigned[t.id] = t.task_assignees.map((a) => a.user_id)
    linked = linked.filter((id) => id in assigned)
    if (fromUserId && linked.length) {
      const { data: links, error: lErr } = await db.from('job_schedule_tasks').select('schedule_id, task_id').in('task_id', linked).neq('schedule_id', visit.id)
      if (lErr) throw lErr
      if (links.length) {
        const { data: mine, error: mErr } = await db.from('job_schedule_assignees').select('schedule_id')
          .eq('user_id', fromUserId).in('schedule_id', [...new Set(links.map((l) => l.schedule_id))])
        if (mErr) throw mErr
        const on = new Set(mine.map((m) => m.schedule_id))
        others.push(links.filter((l) => on.has(l.schedule_id)).map((l) => l.task_id))
      }
    }
  }
  return taskReassign({ linkedTaskIds: linked, jobOpenUnassignedIds: open, fromUserId, toUserId, otherVisitsOfFrom: others, assigned })
}

// Saves a drop and returns what was written and the change that undoes it.
export async function applyLookAheadDrop(db: SupabaseClient<Database>, { visit, plan, fromUserId, toUserId }: {
  visit: ScheduleVisit; plan: DropPlan; fromUserId: string | null; toUserId: string
}): Promise<{ change: LookAheadChange; undo: LookAheadChange }> {
  const tasks = fromUserId === toUserId ? { add: [], remove: [] } : await visitTaskReassign(db, visit, fromUserId, toUserId)
  const change: LookAheadChange = {
    visitId: visit.id, jobId: visit.job_id,
    dates: plan.moved ? { starts_at: plan.starts_at, ends_at: plan.ends_at } : null,
    was: { starts_at: visit.starts_at, ends_at: visit.ends_at },
    addPeople: plan.add, removePeople: plan.remove,
    addTasks: tasks.add.map((taskId) => ({ taskId, userId: toUserId })),
    removeTasks: fromUserId ? tasks.remove.map((taskId) => ({ taskId, userId: fromUserId })) : [],
  }
  await applyLookAheadChange(db, change)
  return { change, undo: invertLookAheadChange(change) }
}

export async function deleteScheduleVisit(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.from('job_schedules').delete().eq('id', id)
  if (error) throw error
}

// A walk booked on the schedule (customer requests → Start walk). Office and supervisors read walks; a tech reads none.
export interface ScheduledWalk {
  id: string
  title: string
  site_address: string
  customer_name: string
  visit_starts_at: string
  visit_ends_at: string
  assignee_ids: string[]   // everyone on the walk: it shows in each of their lanes
}

export const walkChipLabel = (w: Pick<ScheduledWalk, 'site_address' | 'customer_name' | 'title'>): string =>
  `Walk: ${w.site_address || w.customer_name || w.title || 'site'}`

export async function fetchScheduledWalks(db: SupabaseClient<Database>, fromKey: string, toKey: string): Promise<ScheduledWalk[]> {
  const { data, error } = await db.from('job_walks')
    .select('id, title, site_address, customer_name, visit_starts_at, visit_ends_at, on:job_walk_assignees(user_id)')
    .lt('visit_starts_at', azMidnight(addDaysKey(toKey, 1)).toISOString())
    .gt('visit_ends_at', azMidnight(fromKey).toISOString())
    .order('visit_starts_at')
  if (error) throw error
  return data.map(({ on, ...w }) => ({ ...w, assignee_ids: on.map((a) => a.user_id) })) as ScheduledWalk[]
}
