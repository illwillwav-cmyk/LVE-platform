// Crew-safe: the closeout checklist for the office, supervisor and tech screens. Imports only the Supabase client
// type, the database types and other crew-safe modules, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { JOB_FILES_BUCKET, LINK_SECONDS, photoPath, type JobFileRow } from '@/lib/job-files'
import type { TaskRow } from '@/lib/tasks'

type Db = SupabaseClient<Database>
type JobRow = Database['public']['Tables']['jobs']['Row']
type SignoffRow = Database['public']['Tables']['closeout_signoffs']['Row']

export type CloseoutRowKind = 'punch' | 'as_builts' | 'test_aim' | 'walkthrough'
export type Signoff = SignoffRow & { url: string | null }   // signed URL of signature_path
export interface CloseoutData {
  job: Pick<JobRow, 'id' | 'status' | 'warranty_start' | 'warranty_months' | 'completed_at' | 'completed_by'>
  punch: Pick<TaskRow, 'id' | 'title' | 'status'>[]          // tasks with punch = true
  asBuilts: Pick<JobFileRow, 'id' | 'file_name' | 'created_at'>[]
  signoffs: Signoff[]
}
export interface CloseoutRow { kind: CloseoutRowKind; done: boolean; label: string; detail: string; action: string | null }

const PHOENIX = 'America/Phoenix'
const whenFmt = new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: PHOENIX, year: 'numeric', month: '2-digit', day: '2-digit' })

// "Dec 2, 3:14 pm", on Arizona's clock
export const signedWhen = (iso: string) => whenFmt.format(new Date(iso)).replace(/\s([AP])M$/, (_, p: string) => ` ${p.toLowerCase()}m`)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const notNeeded = (s: SignoffRow) => `Not needed: ${s.note} · ${s.author_name}`

function signoffRow(kind: 'test_aim' | 'walkthrough', label: string, action: string, s: SignoffRow | undefined): CloseoutRow {
  if (!s) return { kind, done: false, label, detail: 'Not signed yet', action }
  const detail = s.not_needed ? notNeeded(s)
    : kind === 'walkthrough' ? `Signed by ${s.signer_name} (customer) · taken by ${s.author_name} · ${signedWhen(s.created_at)}`
    : `Signed by ${s.author_name} · ${signedWhen(s.created_at)}`
  return { kind, done: true, label, detail, action: null }
}

// Always four rows, in the design's order. The punch row counts the whole job's punch list, crew screens included.
export function closeoutRows(d: CloseoutData): CloseoutRow[] {
  const find = (k: SignoffRow['kind']) => d.signoffs.find((s) => s.kind === k)
  const open = d.punch.filter((t) => t.status !== 'done').length
  const punch: CloseoutRow = {
    kind: 'punch', done: open === 0, label: 'Punch list clear',
    detail: d.punch.length === 0 ? 'No punch items'
      : open > 0 ? `${open} open of ${d.punch.length}` : `All ${d.punch.length} done`,
    action: open === 0 ? null : 'Add punch item',
  }
  const skipped = find('as_builts')
  const asBuilts: CloseoutRow = d.asBuilts.length > 0
    ? { kind: 'as_builts', done: true, label: 'As-builts uploaded', detail: plural(d.asBuilts.length, 'file'), action: null }
    : skipped
      ? { kind: 'as_builts', done: true, label: 'As-builts uploaded', detail: notNeeded(skipped), action: null }
      : { kind: 'as_builts', done: false, label: 'As-builts uploaded', detail: 'None uploaded yet', action: 'Upload as-builts' }
  return [
    punch,
    asBuilts,
    signoffRow('test_aim', 'Cameras tested and aimed', 'Sign test and aim', find('test_aim')),
    signoffRow('walkthrough', 'Customer walkthrough', 'Get customer signature', find('walkthrough')),
  ]
}

// Every row done; mirrors private.closeout_ready.
export const closeoutReady = (d: CloseoutData) => closeoutRows(d).every((r) => r.done)

// The Readiness card: rows done of four (the ring), recorded of expected devices (null when none are expected), and the
// punch list's open of total.
export function closeoutReadiness(d: CloseoutData, devices: { recorded: number; expected: number } | null) {
  const rows = closeoutRows(d)
  const done = rows.filter((r) => r.done).length
  return {
    done, total: rows.length, pct: Math.round((done / rows.length) * 100),
    devices: devices && devices.expected > 0 ? devices : null,
    punch: { open: d.punch.filter((t) => t.status !== 'done').length, total: d.punch.length },
  }
}

// The day the customer signed the walkthrough, on Arizona's calendar, else today.
export function defaultWarrantyStart(d: CloseoutData, today: string): string {
  const w = d.signoffs.find((s) => s.kind === 'walkthrough' && !s.not_needed)
  return w ? arizonaDay(w.created_at) : today
}

// 'YYYY-MM-DD' of an instant, on Arizona's calendar
export const arizonaDay = (iso: string) => dayFmt.format(new Date(iso))

// Plain calendar arithmetic on 'YYYY-MM-DD': a day past the new month's end becomes its last day.
export function warrantyEnds(start: string, months: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12), nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

const plainDayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
// 'YYYY-MM-DD' as "Dec 2, 2027": a plain date, read in UTC so no timezone moves it.
export const formatDay = (day: string) => plainDayFmt.format(new Date(`${day}T00:00:00Z`))

export const closeoutKey = (jobId: string) => ['closeout', jobId] as const

export async function fetchCloseout(db: Db, jobId: string): Promise<CloseoutData> {
  const [job, punch, asBuilts, signoffs] = await Promise.all([
    db.from('jobs').select('id, status, warranty_start, warranty_months, completed_at, completed_by').eq('id', jobId).single(),
    db.from('tasks').select('id, title, status').eq('job_id', jobId).eq('punch', true).order('created_at').order('id'),
    db.from('job_files').select('id, file_name, created_at').eq('job_id', jobId).eq('kind', 'print').eq('as_built', true)
      .order('created_at', { ascending: false }).order('id'),
    db.from('closeout_signoffs').select('*').eq('job_id', jobId).order('created_at'),
  ])
  for (const r of [job, punch, asBuilts, signoffs]) if (r.error) throw r.error
  const paths = signoffs.data!.flatMap((s) => (s.signature_path ? [s.signature_path] : []))
  const urls = new Map<string, string | null>()
  if (paths.length > 0) {
    const signed = await db.storage.from(JOB_FILES_BUCKET).createSignedUrls(paths, LINK_SECONDS)
    if (signed.error) throw signed.error
    for (const s of signed.data) if (s.path) urls.set(s.path, s.signedUrl || null)
  }
  return {
    job: job.data!, punch: punch.data!, asBuilts: asBuilts.data!,
    signoffs: signoffs.data!.map((s) => ({ ...s, url: s.signature_path ? urls.get(s.signature_path) ?? null : null })),
  }
}

// A punch item is a task: Requires photo on, so Finished sends it to Ready for review.
export async function addPunchItem(db: Db, a: { jobId: string; title: string; assigneeIds: string[] }): Promise<void> {
  const title = a.title.trim()
  if (!title) throw new Error('Say what needs fixing')
  const id = crypto.randomUUID()
  const { error } = await db.from('tasks').insert({ id, job_id: a.jobId, title, punch: true, requires_photo: true, status: 'todo' })
  if (error) throw error
  if (a.assigneeIds.length === 0) return
  const assigned = await db.from('task_assignees').insert(a.assigneeIds.map((user_id) => ({ task_id: id, job_id: a.jobId, user_id })))
  if (assigned.error) throw assigned.error
}

export async function signOff(db: Db, a: { jobId: string; kind: 'test_aim' }): Promise<void> {
  const { error } = await db.from('closeout_signoffs').insert({ job_id: a.jobId, kind: a.kind })
  if (error) throw error
}

// Office only (the database refuses anyone else).
export async function markNotNeeded(db: Db, a: { jobId: string; kind: 'as_builts' | 'test_aim' | 'walkthrough'; reason: string }): Promise<void> {
  const note = a.reason.trim()
  if (!note) throw new Error('Give a reason')
  const { error } = await db.from('closeout_signoffs').insert({ job_id: a.jobId, kind: a.kind, not_needed: true, note })
  if (error) throw error
}

// The image goes in the signer's own photo folder, under the sign-off's id; the row follows it (uploadJobFile's order).
export async function signWalkthrough(db: Db, a: { userId: string; jobId: string; signerName: string; png: Blob }): Promise<void> {
  const signer_name = a.signerName.trim()
  if (!signer_name) throw new Error('Type the customer\'s name')
  const id = crypto.randomUUID()
  const signature_path = photoPath(a.jobId, a.userId, id, crypto.randomUUID(), 'signature.png')
  const bucket = db.storage.from(JOB_FILES_BUCKET)
  const uploaded = await bucket.upload(signature_path, a.png, { contentType: 'image/png' })
  if (uploaded.error) throw uploaded.error
  const { error } = await db.from('closeout_signoffs').insert({ id, job_id: a.jobId, kind: 'walkthrough', signer_name, signature_path })
  if (error) {
    await bucket.remove([signature_path])   // an object with no row is one nobody can find
    throw error
  }
}

// Office: row first, then the object (deleteJobFile's order).
export async function removeSignoff(db: Db, s: Pick<Signoff, 'id' | 'signature_path'>): Promise<void> {
  const { error } = await db.from('closeout_signoffs').delete().eq('id', s.id)
  if (error) throw error
  if (s.signature_path) await db.storage.from(JOB_FILES_BUCKET).remove([s.signature_path])
}

// The database refuses it until the checklist is done; its message ("finish the closeout checklist first") is thrown.
export async function completeJob(db: Db, jobId: string, a: { warrantyStart: string; warrantyMonths: number }): Promise<void> {
  const { data, error } = await db.from('jobs')
    .update({ status: 'complete', warranty_start: a.warrantyStart, warranty_months: a.warrantyMonths }).eq('id', jobId).select('id')
  if (error) throw new Error(error.message)
  if (data.length === 0) throw new Error('Only the office completes a job')
}
