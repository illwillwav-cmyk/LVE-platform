// Crew-safe: what a tech's own screens load. Imports only crew-safe modules and types, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoenixToday } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { uploadPhotos } from '@/lib/field-log'
import { fetchTaskGuideRows, taskGuides, type TaskGuide } from '@/lib/guides'
import { percentComplete } from '@/lib/hub'
import { fetchJobFiles, type JobFile } from '@/lib/job-files'
import { fetchAll } from '@/lib/paging'
import { fetchTaskLineItems, type TaskLineItem } from '@/lib/task-scope'
import { isOverdue, type TaskRow } from '@/lib/tasks'

type JobRow = Database['public']['Tables']['jobs']['Row']

export interface MyJobCard { id: string; job_number: number; phase_no: number | null; title: string; customer_name: string; site_address: string; site_contact?: string;
  tasks: (Pick<TaskRow, 'id' | 'title' | 'status' | 'priority' | 'due_date' | 'requires_photo' | 'progress_total'> & Partial<Pick<TaskRow, 'special_instruction'>>)[] }
export const myJobsKey = ['my', 'jobs'] as const
export const myJobKey = (id: string) => ['my', 'job', id] as const
export const myNameKey = ['my', 'name'] as const

// The signed-in person's own name (row-level security lets everyone read their own profile), for Today's greeting.
export async function fetchMyName(db: SupabaseClient<Database>, userId: string): Promise<string> {
  const { data, error } = await db.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  if (error) throw error
  return data?.full_name ?? ''
}

// The other crew on my own visits, first name and initials only (visit_crew, a narrow security definer read: a tech
// cannot read other profiles). Under `my`, so it is kept offline.
export type VisitCrew = { schedule_id: string; first_name: string; initials: string }
export const visitCrewKey = (scheduleId: string) => ['my', 'visit-crew', scheduleId] as const
export async function fetchVisitCrew(db: SupabaseClient<Database>, scheduleId: string): Promise<VisitCrew[]> {
  const { data, error } = await db.rpc('visit_crew', { p_schedule_ids: [scheduleId] })
  if (error) throw error
  return data ?? []
}

// "Ana Ruiz" → "AR"; one word → its first two letters.
export const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? '').slice(0, 2)).toUpperCase()
}

// The jobs `userId` is on, as row-level security decides it for a tech (private.is_on_job): a task of theirs, a visit
// they are on, or an open check-in. Used only for View as, where the office's own RLS returns every job.
async function jobsOn(db: SupabaseClient<Database>, userId: string, jobId?: string): Promise<Set<string>> {
  const only = <Q extends { eq(c: 'job_id', v: string): Q }>(q: Q) => (jobId ? q.eq('job_id', jobId) : q)
  const [tasks, visits, open] = await Promise.all([
    fetchAll((from, to) => only(db.from('task_assignees').select('job_id').eq('user_id', userId)).order('task_id').range(from, to)),
    fetchAll((from, to) => only(db.from('job_schedule_assignees').select('job_id').eq('user_id', userId)).order('schedule_id').range(from, to)),
    fetchAll((from, to) => only(db.from('time_entries').select('job_id').eq('user_id', userId).is('ended_at', null)).order('id').range(from, to)),
  ])
  return new Set([...tasks, ...visits, ...open].flatMap((r) => (r.job_id ? [r.job_id] : [])))
}

// Row-level security decides what comes back: a tech gets the jobs they are on and only their own tasks.
// The tasks are also filtered to this tech's own, the same rows RLS gives a tech, so the database starts from the tech's
// assignments (task_assignees_user_id_job_id_idx) instead of checking every open task in the company.
// viewAs: an office user viewing as this tech (RLS gives the office everything, so the tech's jobs are picked here).
export async function fetchMyJobs(db: SupabaseClient<Database>, viewAs?: string): Promise<MyJobCard[]> {
  const me = viewAs ?? (await db.auth.getClaims()).data?.claims.sub ?? ''
  const [jobs, tasks, on] = await Promise.all([
    fetchAll((from, to) => db.from('jobs').select('id, job_number, phase_no, title, customer_name, site_address, site_contact, status')
      .eq('status', 'active').order('id').range(from, to)),
    fetchAll((from, to) => db.from('tasks').select('id, job_id, title, status, priority, due_date, sort_order, requires_photo, progress_total, special_instruction, task_assignees!inner(user_id)')
      .eq('task_assignees.user_id', me).neq('status', 'done').order('id').range(from, to)),
    viewAs ? jobsOn(db, viewAs) : null,
  ])
  return myJobCards(on ? jobs.filter((j) => on.has(j.id)) : jobs, tasks, localToday())
}

// One job's label, whatever its status; null when row-level security hides it (taken off it, or it was cancelled).
export async function fetchJobNumber(db: SupabaseClient<Database>, id: string): Promise<{ job_number: number; phase_no: number | null } | null> {
  const { data, error } = await db.from('jobs').select('job_number, phase_no').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

// YYYY-MM-DD on Arizona's calendar, whatever zone the phone is set to.
export const localToday = phoenixToday

// Active jobs, newest number first. Each job's open tasks: overdue first, then by due date (no date last), then sort_order.
export function myJobCards(jobs: (Pick<JobRow, 'id' | 'job_number' | 'phase_no' | 'title' | 'customer_name' | 'site_address' | 'status'> & { site_contact?: string })[],
  tasks: (Pick<TaskRow, 'id' | 'job_id' | 'title' | 'status' | 'priority' | 'due_date' | 'sort_order'> & Partial<Pick<TaskRow, 'requires_photo' | 'progress_total' | 'special_instruction'>>)[], today: string): MyJobCard[] {
  return jobs.filter((job) => job.status === 'active').sort((a, b) => b.job_number - a.job_number || (a.phase_no ?? 0) - (b.phase_no ?? 0))
    .map(({ id, job_number, phase_no, title, customer_name, site_address, site_contact }) => ({
      id, job_number, phase_no, title, customer_name, site_address, site_contact,
      tasks: tasks.filter((t) => t.job_id === id && t.status !== 'done')
        .sort((a, b) => Number(isOverdue(b, today)) - Number(isOverdue(a, today))
          || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.sort_order - b.sort_order)
        .map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date,
          requires_photo: t.requires_photo ?? false, progress_total: t.progress_total ?? null, special_instruction: t.special_instruction ?? '' })),
    }))
}

export interface MyTaskRow { id: string; title: string; status: TaskRow['status']; priority: TaskRow['priority']; due_date: string | null;
  requires_photo: boolean; progress_total: number | null; special_instruction?: string
  jobId: string; jobNumber: number; jobPhase: number | null; when: 'overdue' | 'today' | 'later' | 'undated' }
const WHEN: MyTaskRow['when'][] = ['overdue', 'today', 'later', 'undated']

// Every task on the cards as one list for the home screen: overdue first (oldest first), then due today, then later
// by date, then undated; ties by job number, then the card's own order.
export function myTaskList(cards: MyJobCard[], today: string): MyTaskRow[] {
  return cards.flatMap((card) => card.tasks.map((t): MyTaskRow => ({
    ...t, jobId: card.id, jobNumber: card.job_number, jobPhase: card.phase_no,
    when: t.due_date === null ? 'undated' : t.due_date < today ? 'overdue' : t.due_date === today ? 'today' : 'later',
  }))).sort((a, b) => WHEN.indexOf(a.when) - WHEN.indexOf(b.when) || (a.due_date ?? '').localeCompare(b.due_date ?? '') || a.jobNumber - b.jobNumber)
}

// `files` are the prints; `taskPhotos` the photos on this job's tasks that the tech may see (the tasks they are on);
// `taskGuides` the guides on those tasks, by task id, with this tech's reads.
// What the tech's job screen shows of the job, by name: never `*`, so a service call's billing word and the job it is
// a warranty call for (office business) stay off the phone and out of its offline cache.
// estimate_id: an id only, so Plans finds the takeoff sheets' images (stored under the estimate).
// Not who marked a line ordered or the office's order note ("on the Amex"): the crew never sees how it was paid for, and
// this lands in the tech's offline cache.
const MY_MATERIAL_COLUMNS = 'cable_kind, created_at, description, device_type, id, item_id, job_id, manufacturer, ordered_at, part_number, quantity, sort_order, task_id, unit'
export const MY_JOB_COLUMNS = 'id, job_number, phase_no, title, status, customer_id, customer_name, site_address, site_contact, property_id, details, scope_of_work, device_id, estimate_id'
// The device a call is about, as the tech's Devices tab shows it: no warranty date.
export const CALL_DEVICE_COLUMNS = 'id, label, location, manufacturer, model, serial, ip, installed_on'
export type MyJobRow = Pick<JobRow, 'id' | 'job_number' | 'phase_no' | 'title' | 'status' | 'customer_id' | 'customer_name' | 'site_address'
  | 'site_contact' | 'property_id' | 'details' | 'scope_of_work' | 'device_id' | 'estimate_id'>

// jobPercent: the whole job's percent complete by task counts (lib/hub, crew-safe), never a money figure.
export interface MyJob { job: MyJobRow; tasks: TaskRow[]; jobPercent: number | null;
  materials: Omit<Database['public']['Tables']['job_materials']['Row'], 'ordered_by' | 'ordered_by_name' | 'ordered_note'>[]; files: JobFile[]; taskPhotos: JobFile[]
  taskGuides: Record<string, TaskGuide[]>; taskLineItems: Record<string, TaskLineItem[]> }

// null when row-level security returns no job: not assigned, taken off it, or the job is cancelled.
// viewAs: an office user viewing as this tech; the same rules are applied here, since RLS gives the office every row.
export async function fetchMyJob(db: SupabaseClient<Database>, id: string, viewAs?: string): Promise<MyJob | null> {
  const { data: job, error } = await db.from('jobs').select(MY_JOB_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  if (!job) return null
  if (viewAs && (job.status === 'cancelled' || !(await jobsOn(db, viewAs, id)).has(id))) return null
  const me = viewAs ?? (await db.auth.getClaims()).data?.claims.sub ?? ''
  const [allTasks, materials, files, guides, allLineItems, assigned] = await Promise.all([
    fetchAll((from, to) => db.from('tasks').select('*').eq('job_id', id).order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_materials').select(MY_MATERIAL_COLUMNS).eq('job_id', id).order('sort_order').order('id').range(from, to)),
    // shortcut: one signing call for every photo the tech may see on the job, notes' and reports' too; read only the
    // task photos if this gets slow.
    fetchJobFiles(db, id, ['print', 'photo']),
    fetchTaskGuideRows(db, id, [me]),
    fetchTaskLineItems(db, id),
    fetchAll((from, to) => db.from('task_assignees').select('task_id').eq('job_id', id).eq('user_id', me).order('task_id').range(from, to)),
  ])
  // "My tasks" are the ones assigned to me (or to the tech viewed as). RLS gives more: every task on the job to anyone on
  // it (so the plan shows every task pin), and all of them to the office.
  const mine = new Set(assigned.map((a) => a.task_id))
  const tasks = allTasks.filter((t) => mine.has(t.id))
  const taskLineItems = Object.fromEntries(Object.entries(allLineItems).filter(([t]) => mine.has(t)))
  return { job, tasks, jobPercent: percentComplete(allTasks).percent, materials, files: files.filter((f) => f.kind === 'print'),   // never the tech's own report photos under Prints
    taskPhotos: files.filter((f) => f.kind === 'photo' && f.task_id !== null && mine.has(f.task_id)), taskGuides: taskGuides(guides, me), taskLineItems }
}

// A photo on a task, uploaded straight away. Returns the photos that did not go.
export const addTaskPhotos = (db: SupabaseClient<Database>, userId: string, jobId: string, taskId: string, photos: File[]): Promise<File[]> =>
  uploadPhotos(db, userId, jobId, taskId, { task_id: taskId }, photos)

// The database is the judge (guard_task_update); this only keeps the button off while it would refuse.
export const canSendForReview = (t: Pick<TaskRow, 'requires_photo'>, photoCount: number) => !t.requires_photo || photoCount > 0

// Blocked is not here: it goes through reportRoadblock, with a reason.
export async function setMyTaskStatus(db: SupabaseClient<Database>, taskId: string, status: 'in_progress' | 'review'): Promise<void> {
  const { data, error } = await db.from('tasks').update({ status }).eq('id', taskId).select('id')
  if (error) throw new Error(error.message, { cause: error })   // the database's own words: 'this task is done', …
  if (!data?.length) throw new Error('This task is no longer yours')
}

// Optimistic progress update: applies only if progress_done is still `seen`. On a race, re-reads the current value.
export async function setTaskProgress(
  db: SupabaseClient<Database>,
  taskId: string,
  seen: number,
  next: { done: number; total?: number; unit?: string; startIfTodo?: boolean },
): Promise<{ ok: true } | { ok: false; current: number }> {
  const patch: Database['public']['Tables']['tasks']['Update'] = { progress_done: next.done }
  if (next.total !== undefined) patch.progress_total = next.total
  if (next.unit !== undefined) patch.progress_unit = next.unit
  if (next.startIfTodo) patch.status = 'in_progress'
  const { data, error } = await db.from('tasks').update(patch).eq('id', taskId).eq('progress_done', seen).select('id')
  if (error) throw new Error(error.message, { cause: error })
  if (data && data.length > 0) return { ok: true }
  const { data: row, error: readErr } = await db.from('tasks').select('progress_done').eq('id', taskId).maybeSingle()
  if (readErr) throw new Error(readErr.message, { cause: readErr })
  if (!row) throw new Error('This task is no longer yours')
  return { ok: false, current: Number(row.progress_done) }
}
