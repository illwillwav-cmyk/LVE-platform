// Crew-safe: what a tech's own screens load. Imports only crew-safe modules and types, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoenixToday } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { uploadPhotos } from '@/lib/field-log'
import { fetchTaskGuideRows, taskGuides, type TaskGuide } from '@/lib/guides'
import { fetchJobFiles, type JobFile } from '@/lib/job-files'
import { fetchAll } from '@/lib/paging'
import { fetchTaskLineItems, type TaskLineItem } from '@/lib/task-scope'
import { isOverdue, type TaskRow } from '@/lib/tasks'

type JobRow = Database['public']['Tables']['jobs']['Row']

export interface MyJobCard { id: string; job_number: number; phase_no: number | null; title: string; customer_name: string; site_address: string; site_contact?: string;
  tasks: Pick<TaskRow, 'id' | 'title' | 'status' | 'priority' | 'due_date'>[] }
export const myJobsKey = ['my', 'jobs'] as const
export const myJobKey = (id: string) => ['my', 'job', id] as const

// Row-level security decides what comes back: a tech gets the jobs they are on and only their own tasks.
// The tasks are also filtered to this tech's own, the same rows RLS gives a tech, so the database starts from the tech's
// assignments (task_assignees_user_id_job_id_idx) instead of checking every open task in the company.
export async function fetchMyJobs(db: SupabaseClient<Database>): Promise<MyJobCard[]> {
  const me = (await db.auth.getClaims()).data?.claims.sub ?? ''
  const [jobs, tasks] = await Promise.all([
    fetchAll((from, to) => db.from('jobs').select('id, job_number, phase_no, title, customer_name, site_address, site_contact, status')
      .eq('status', 'active').order('id').range(from, to)),
    fetchAll((from, to) => db.from('tasks').select('id, job_id, title, status, priority, due_date, sort_order, task_assignees!inner(user_id)')
      .eq('task_assignees.user_id', me).neq('status', 'done').order('id').range(from, to)),
  ])
  return myJobCards(jobs, tasks, localToday())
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
  tasks: Pick<TaskRow, 'id' | 'job_id' | 'title' | 'status' | 'priority' | 'due_date' | 'sort_order'>[], today: string): MyJobCard[] {
  return jobs.filter((job) => job.status === 'active').sort((a, b) => b.job_number - a.job_number || (a.phase_no ?? 0) - (b.phase_no ?? 0))
    .map(({ id, job_number, phase_no, title, customer_name, site_address, site_contact }) => ({
      id, job_number, phase_no, title, customer_name, site_address, site_contact,
      tasks: tasks.filter((t) => t.job_id === id && t.status !== 'done')
        .sort((a, b) => Number(isOverdue(b, today)) - Number(isOverdue(a, today))
          || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.sort_order - b.sort_order)
        .map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date })),
    }))
}

export interface MyTaskRow { id: string; title: string; status: TaskRow['status']; priority: TaskRow['priority']; due_date: string | null;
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
export const MY_JOB_COLUMNS = 'id, job_number, phase_no, title, status, customer_id, customer_name, site_address, site_contact, property_id, details, scope_of_work, device_id'
// The device a call is about, as the tech's Devices tab shows it: no warranty date.
export const CALL_DEVICE_COLUMNS = 'id, label, location, manufacturer, model, serial, ip, installed_on'
export type MyJobRow = Pick<JobRow, 'id' | 'job_number' | 'phase_no' | 'title' | 'status' | 'customer_id' | 'customer_name' | 'site_address'
  | 'site_contact' | 'property_id' | 'details' | 'scope_of_work' | 'device_id'>

export interface MyJob { job: MyJobRow; tasks: TaskRow[];
  materials: Database['public']['Tables']['job_materials']['Row'][]; files: JobFile[]; taskPhotos: JobFile[]
  taskGuides: Record<string, TaskGuide[]>; taskLineItems: Record<string, TaskLineItem[]> }

// null when row-level security returns no job: not assigned, taken off it, or the job is cancelled.
export async function fetchMyJob(db: SupabaseClient<Database>, id: string): Promise<MyJob | null> {
  const { data: job, error } = await db.from('jobs').select(MY_JOB_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  if (!job) return null
  const me = (await db.auth.getClaims()).data?.claims.sub ?? ''
  const [tasks, materials, files, guides, taskLineItems] = await Promise.all([
    fetchAll((from, to) => db.from('tasks').select('*').eq('job_id', id).order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_materials').select('*').eq('job_id', id).order('sort_order').order('id').range(from, to)),
    // shortcut: one signing call for every photo the tech may see on the job, notes' and reports' too; read only the
    // task photos if this gets slow.
    fetchJobFiles(db, id, ['print', 'photo']),
    fetchTaskGuideRows(db, id, [me]),
    fetchTaskLineItems(db, id),
  ])
  return { job, tasks, materials, files: files.filter((f) => f.kind === 'print'),   // never the tech's own report photos under Prints
    taskPhotos: files.filter((f) => f.kind === 'photo' && f.task_id !== null), taskGuides: taskGuides(guides, me), taskLineItems }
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
