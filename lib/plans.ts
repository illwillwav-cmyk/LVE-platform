// A job's drawings and the pins on them. Crew-safe: reads nothing priced (RFI pins reach the field as number, subject and status only).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Role } from './auth'
import type { Database } from './database.types'
import { signedWhen } from './closeout'
import { uploadPhotos } from './field-log'
import { JOB_FILES_BUCKET, MAX_FILE_BYTES, safeName } from './job-files'
import { uploadFile } from './upload'
import { fetchAll } from './paging'
import type { DeviceStyle, DeviceType } from './device-types'
import { deviceWord, fetchJobDevices, type PlanDevice } from './plan-devices'
import { pageToScreen, screenToPage, type PageGeom, type Pt, type Rotation, type View } from './takeoff/geometry'
import type { SheetImages } from './takeoff/render-plan'
import { tilePrefix } from './takeoff/sheet-images'

export type JobSheet = Database['public']['Tables']['job_sheets']['Row']
export type PinKind = Database['public']['Enums']['plan_pin_kind']
type PinRow = Database['public']['Tables']['plan_pins']['Row']
// status: the target's own (task, problem or RFI status; null for a photo). label: what the pin points at.
export type PlanPin = PinRow & { status: string | null; label: string }

export const planPinsKey = (jobId: string) => ['job-plans', jobId] as const

type Embedded = PinRow & { tasks: { title: string; status: string } | null; roadblocks: { reason: string; status: string } | null; rfis?: { number: string; subject: string; status: string } | null }

// Seeds the job's sheets from its estimate's takeoff (refused while viewing as: then it only reads what exists), then reads
// live sheets first by their order, the pins, and the takeoff devices (the Devices layer). `role` decides how an RFI pin is read:
// office from its row, the field from job_rfi_pins.
export type JobPlansData = { sheets: JobSheet[]; pins: PlanPin[]; devices: PlanDevice[] }
export async function fetchJobPlans(db: SupabaseClient<Database>, jobId: string, role?: Role | null): Promise<JobPlansData> {
  try { await db.rpc('seed_job_sheets', { p_job: jobId }) } catch { /* read only: what exists is what there is */ }
  const office = role === 'office'
  const [sheets, rows, rfis, devices] = await Promise.all([
    fetchAll((from, to) => db.from('job_sheets').select('*').eq('job_id', jobId)
      .order('archived').order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('plan_pins')
      .select(`*, tasks(title, status), roadblocks(reason, status)${office ? ', rfis(number, subject, status)' : ''}`)
      .eq('job_id', jobId).order('created_at').order('id').range(from, to)) as unknown as Promise<Embedded[]>,
    office ? Promise.resolve([]) : Promise.resolve(db.rpc('job_rfi_pins', { p_job: jobId })).then((r) => r.data ?? [], () => []),
    fetchJobDevices(db, jobId),
  ])
  const field = new Map(rfis.map((r) => [r.pin_id, r]))
  const pins = rows.map(({ tasks, roadblocks, rfis: rfi, ...p }): PlanPin => {
    const r = rfi ?? field.get(p.id)
    const target = p.kind === 'task' ? { status: tasks?.status ?? null, label: tasks?.title ?? '' }
      : p.kind === 'problem' ? { status: roadblocks?.status ?? null, label: roadblocks?.reason ?? '' }
      : p.kind === 'rfi' ? { status: r?.status ?? null, label: r ? [r.number, r.subject].filter(Boolean).join(' ') : '' }   // a draft has no number yet
      : { status: null, label: p.label }   // a photo's is ''; a device pin's is its own (CAM-25)
    return { ...p, ...target }
  })
  return { sheets, pins, devices }
}

// A pin's status colour family: the Studio status tokens (app/globals.css --status-*, -ink, -50).
export type PinTone = 'todo' | 'scheduled' | 'prog' | 'block' | 'review' | 'done' | 'photo' | 'navy'   // navy: a device
// The same values as the --status-* tokens, as hex so an SVG fill or a test can use them directly.
export const TONE_COLOUR: Record<PinTone, string> = {
  todo: '#6b7280', scheduled: '#2563eb', prog: '#d97706', block: '#d7263d', review: '#7c3aed', done: '#16a34a', photo: '#475569', navy: '#1f3b7c',
}
const TASK: Record<string, PinTone> = { todo: 'todo', scheduled: 'scheduled', in_progress: 'prog', blocked: 'block', review: 'review', done: 'done' }
const RFI: Record<string, PinTone> = { draft: 'todo', sent: 'scheduled', answered: 'done' }

export function pinTone(pin: Pick<PlanPin, 'kind' | 'status'>): PinTone {
  switch (pin.kind) {
    case 'task': return TASK[pin.status ?? ''] ?? 'todo'
    case 'problem': return pin.status === 'resolved' ? 'done' : 'block'
    case 'rfi': return RFI[pin.status ?? ''] ?? 'todo'
    case 'device': return 'navy'
    default: return 'photo'
  }
}

export const pinColour = (pin: Pick<PlanPin, 'kind' | 'status'>): string => TONE_COLOUR[pinTone(pin)]

const WORD: Record<string, string> = {
  todo: 'To do', scheduled: 'Scheduled', in_progress: 'In progress', blocked: 'Blocked', review: 'Review', done: 'Done',
  open: 'Open', resolved: 'Resolved', draft: 'Draft', sent: 'Sent', answered: 'Answered',
}
// The word beside the colour (colour is never the only signal). A photo has no status; a device says what it is.
export const pinStatusWord = (pin: Pick<PlanPin, 'kind' | 'status'> & Partial<Pick<PlanPin, 'device_type' | 'device_style'>>): string =>
  pin.kind === 'photo' ? 'Photo'
    : pin.kind === 'device' ? (pin.device_type ? deviceWord({ device_type: pin.device_type, device_style: pin.device_style ?? null }) : 'Device')
    : WORD[pin.status ?? ''] ?? 'Unknown'

// Short codes said on the radio (T-3, P-1, F-2, RFI-1): the pin's place among the job's pins of its kind, oldest first.
// A device pin is called by its own label (CAM-25), D-n only when it has none.
// shortcut: codes are not stored, so deleting a pin renumbers the later ones of its kind; store a number if that confuses crews.
export function pinCodes(pins: (Pick<PlanPin, 'id' | 'kind' | 'created_at'> & { label?: string })[]): Map<string, string> {
  const pre = { task: 'T', problem: 'P', photo: 'F', rfi: 'RFI', device: 'D' }, n = { task: 0, problem: 0, photo: 0, rfi: 0, device: 0 }
  const codes = new Map<string, string>()
  for (const p of [...pins].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) codes.set(p.id, (p.kind === 'device' && p.label) || `${pre[p.kind]}-${++n[p.kind]}`)
  return codes
}

// The job's pin codes by pin id, read off the Plans tab (the same rows fetchJobPlans reads, so T-1 on a task card is T-1 on
// the plan). Under `my`, so the phone keeps them offline.
export const pinCodesKey = (jobId: string) => ['my', 'pin-codes', jobId] as const
export type PinRef = { id: string; kind: PinKind; task_id: string | null; roadblock_id: string | null; code: string }
export async function fetchPinCodes(db: SupabaseClient<Database>, jobId: string): Promise<PinRef[]> {
  const rows = await fetchAll((from, to) => db.from('plan_pins').select('id, kind, created_at, label, task_id, roadblock_id').eq('job_id', jobId).order('id').range(from, to))
  const codes = pinCodes(rows)
  return rows.map((r) => ({ id: r.id, kind: r.kind, task_id: r.task_id, roadblock_id: r.roadblock_id, code: codes.get(r.id)! }))
}

// Where a sheet's stored images are: a takeoff sheet's under its estimate (no copy), an upload's under the job.
// A converted walk's print keeps its tiles under the walk (images.prefix, copied from the takeoff sheet).
export const sheetSource = (s: Pick<JobSheet, 'id' | 'job_id' | 'takeoff_sheet_id'> & { images?: unknown }, estimateId: string | null): { prefix: string; id: string } =>
  s.takeoff_sheet_id && estimateId ? { prefix: tilePrefix(s.images as SheetImages | null, estimateId), id: s.takeoff_sheet_id } : { prefix: `jobs/${s.job_id}`, id: s.id }

// A device pin's label is its code (pinCodes), so its line says its note, else what it is.
export const pinLabel = (pin: Pick<PlanPin, 'kind' | 'label'> & Partial<Pick<PlanPin, 'note' | 'device_type' | 'device_style'>>): string =>
  pin.kind === 'device' ? pin.note || pinStatusWord({ ...pin, status: null })
    : pin.label || { task: 'Task', problem: 'Problem', photo: 'Photo', rfi: 'RFI', device: 'Device' }[pin.kind]

// Pins live in page space like takeoff marks, so zoom, pan and turning the sheet never move one. The viewing turn is the
// view's own, else the sheet's saved `rotation`.
type PinView = Omit<View, 'rotation'> & { rotation?: Rotation }
type Geo = Pick<JobSheet, 'page_box' | 'page_rotate' | 'user_unit' | 'rotation'>
const geom = (s: Geo): PageGeom => ({ view: s.page_box as PageGeom['view'], rotate: s.page_rotate as Rotation, userUnit: s.user_unit })
const full = (s: Geo, v: PinView): View => ({ ...v, rotation: v.rotation ?? (s.rotation as Rotation) })

export const pageToView = (x: number, y: number, s: Geo, v: PinView): Pt => pageToScreen([x, y], geom(s), full(s, v))
export const viewToPage = (sx: number, sy: number, s: Geo, v: PinView): Pt => screenToPage([sx, sy], geom(s), full(s, v))

// Task, problem and photo pins: anyone on an active job. RFI pins: office only. Complete and cancelled jobs are read only.
export function canDropPin(role: Role | null | undefined, job: { status: string }, kind: PinKind): boolean {
  if (!role || job.status !== 'active') return false
  return kind === 'rfi' ? role === 'office' : true
}

// The sort_order that moves a sheet one place up (-1) or down (1) among the live or the archived sheets (the order
// fetchJobPlans reads them in), between its new neighbours so only this sheet is written; null at an end.
export function movedSortOrder(sheets: Pick<JobSheet, 'id' | 'sort_order' | 'archived'>[], id: string, dir: -1 | 1): number | null {
  const me = sheets.find((s) => s.id === id)
  if (!me) return null
  const group = sheets.filter((s) => s.archived === me.archived)
  const next = group[group.indexOf(me) + dir]
  if (!next) return null
  const beyond = group[group.indexOf(me) + 2 * dir]
  return beyond ? (next.sort_order + beyond.sort_order) / 2 : next.sort_order + dir
}

// ---- Dropping, moving and deleting pins. Every write is an RPC, so the read-only client (View as) refuses each one.

type Db = SupabaseClient<Database>
export type PinAt = { jobId: string; sheetId: string; x: number; y: number }
const where = (at: PinAt) => ({ p_job: at.jobId, p_sheet: at.sheetId, p_x: at.x, p_y: at.y })
async function call<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data as T
}

// The pin kinds this role may drop on a job it can write to (canDropPin's rule on an active job).
export const dropKinds = (role: Role | null | undefined): PinKind[] =>
  (['task', 'problem', 'photo', 'rfi', 'device'] as const).filter((k) => canDropPin(role, { status: 'active' }, k))

// Move or delete: the office, the job's leads (any supervisor on an active job) or the pin's maker; the RPC is the judge.
export const canMovePin = (role: Role | null | undefined, me: string | null | undefined, pin: Pick<PlanPin, 'created_by'>, readOnly: boolean): boolean =>
  !readOnly && (role === 'office' || role === 'supervisor' || (!!me && pin.created_by === me))

export type TaskPinInput = { title: string; description: string; priority: Database['public']['Enums']['task_priority']; due: string }
export function taskPinArgs(at: PinAt, t: TaskPinInput): Database['public']['Functions']['create_pinned_task']['Args'] {
  const title = t.title.trim()
  if (!title) throw new Error('Enter a task title')
  return { ...where(at), p_title: title, p_description: t.description.trim(), p_priority: t.priority, ...(t.due ? { p_due: t.due } : {}) }
}
export const dropTaskPin = (db: Db, at: PinAt, t: TaskPinInput) => call(db.rpc('create_pinned_task', taskPinArgs(at, t)))

// A problem (never Material: that comes from its request), optionally blocking a task, then its photos as the roadblock's.
export function problemPinArgs(at: PinAt, reason: string, taskId: string | null): Database['public']['Functions']['create_pinned_problem']['Args'] {
  if (!reason.trim()) throw new Error('Say what is wrong.')
  return { ...where(at), p_kind: 'problem', p_reason: reason.trim(), ...(taskId ? { p_task: taskId } : {}) }
}
export async function dropProblemPin(db: Db, userId: string, at: PinAt, p: { reason: string; taskId: string | null; photos: File[] }): Promise<{ pinId: string; failedPhotos: File[] }> {
  const pinId = await call(db.rpc('create_pinned_problem', problemPinArgs(at, p.reason, p.taskId)))
  if (!p.photos.length) return { pinId, failedPhotos: [] }
  const pin = await db.from('plan_pins').select('roadblock_id').eq('id', pinId).maybeSingle()
  const roadblock = pin.data?.roadblock_id
  return { pinId, failedPhotos: roadblock ? await uploadPhotos(db, userId, at.jobId, roadblock, { roadblock_id: roadblock }, p.photos) : p.photos }
}

// <job>/plans/<uid>/<pin>/<file>: create_pinned_photo takes the pin's id from the folder.
export const planPhotoPath = (jobId: string, userId: string, pinId: string, fileName: string) => `${jobId}/plans/${userId}/${pinId}/${safeName(fileName)}`
export async function dropPhotoPin(db: Db, userId: string, at: PinAt, file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error('This photo is over 5 GB.')
  const path = planPhotoPath(at.jobId, userId, crypto.randomUUID(), file.name)
  const bucket = db.storage.from(JOB_FILES_BUCKET)
  const up = await uploadFile(db, JOB_FILES_BUCKET, path, file, { contentType: file.type || undefined })
  if (up.error) throw new Error(up.error.message)
  try {
    return await call(db.rpc('create_pinned_photo', { ...where(at), p_storage_path: path, p_mime: file.type, p_size: file.size }))
  } catch (e) {
    await bucket.remove([path])   // an object with no pin is one nobody can find
    throw e
  }
}

// A device dropped by hand: its type, the style picked (if the type has styles), and a label (blank: the suggested one).
export type DevicePinInput = { type: DeviceType; style: DeviceStyle | null; label: string; note: string }
export function devicePinArgs(at: PinAt, d: DevicePinInput, suggested = ''): Database['public']['Functions']['create_pinned_device']['Args'] {
  return { ...where(at), p_type: d.type, ...(d.style ? { p_style: d.style } : {}), p_label: d.label.trim().toUpperCase() || suggested, p_note: d.note.trim() }
}
export const dropDevicePin = (db: Db, at: PinAt, d: DevicePinInput, suggested = '') => call(db.rpc('create_pinned_device', devicePinArgs(at, d, suggested)))

export const dropRfiPin = (db: Db, at: PinAt, rfiId: string) => call(db.rpc('pin_rfi', { ...where(at), p_rfi: rfiId }))
export const movePin = (db: Db, pinId: string, x: number, y: number) => call(db.rpc('move_pin', { p_pin: pinId, p_x: x, p_y: y }))

// A photo pin's picture goes first (its storage rule asks for the pin), then the pin; its task, problem or RFI stays.
// Storage reports a refused remove as nothing removed, not an error: then the pin stays, so no picture is orphaned.
// shortcut: a pin whose picture is already gone can't be deleted here; the office deletes it in the database if that ever happens.
export async function deletePin(db: Db, pin: Pick<PlanPin, 'id' | 'kind' | 'job_file_id'>): Promise<void> {
  if (pin.kind === 'photo' && pin.job_file_id) {
    const file = await db.from('job_files').select('storage_path').eq('id', pin.job_file_id).maybeSingle()
    if (file.error) throw new Error(file.error.message)
    if (file.data) {
      const gone = await db.storage.from(JOB_FILES_BUCKET).remove([file.data.storage_path])
      if (gone.error) throw new Error(gone.error.message)
      if (!gone.data?.some((o) => o.name === file.data!.storage_path)) throw new Error('Couldn’t delete the photo, so the pin was kept.')
    }
  }
  await call(db.rpc('delete_pin', { p_pin: pin.id }))
}

// One pin's details for the office's Plans panel: who it is assigned to (a task's assignees, a problem's author), its
// newest photo (a photo pin's own; a problem's newest) and its history from the stamps that exist, oldest first, as
// [when, what]. `name` maps a user id to a name (the caller's profiles). Crew-safe tables only.
export type PinDetail = { assignees: string[]; photo: { id: string; caption: string } | null; history: [string, string][] }
export const pinDetailKey = (pinId: string) => ['plan-pin-detail', pinId] as const
export async function fetchPinDetail(db: Db, pin: Pick<PlanPin, 'kind' | 'task_id' | 'roadblock_id' | 'job_file_id' | 'created_at' | 'created_by'>,
  name: (id: string) => string): Promise<PinDetail> {
  const none = Promise.resolve({ data: null, error: null })
  const [assignees, roadblock, files] = await Promise.all([
    pin.kind === 'task' && pin.task_id ? db.from('task_assignees').select('user_id').eq('task_id', pin.task_id) : none,
    pin.kind === 'problem' && pin.roadblock_id
      ? db.from('roadblocks').select('author_name, created_at, resolved_at, resolved_by_name, resolution_note').eq('id', pin.roadblock_id).maybeSingle() : none,
    pin.kind === 'problem' && pin.roadblock_id ? db.from('job_files').select('id, file_name, created_at, uploaded_by').eq('roadblock_id', pin.roadblock_id).order('created_at')
      : pin.kind === 'photo' && pin.job_file_id ? db.from('job_files').select('id, file_name, created_at, uploaded_by').eq('id', pin.job_file_id) : none,
  ])
  for (const r of [assignees, roadblock, files]) if (r.error) throw new Error(r.error.message)
  const rb = roadblock.data as { author_name: string; created_at: string; resolved_at: string | null; resolved_by_name: string; resolution_note: string } | null
  const photos = (files.data ?? []) as { id: string; file_name: string; created_at: string; uploaded_by: string }[]
  const events: [string, string][] = [[pin.created_at, `Pin dropped${name(pin.created_by) ? ` by ${name(pin.created_by)}` : ''}`]]
  if (rb) events.push([rb.created_at, `Problem raised by ${rb.author_name}`])
  if (rb?.resolved_at) events.push([rb.resolved_at, `Resolved by ${rb.resolved_by_name}${rb.resolution_note ? `: ${rb.resolution_note}` : ''}`])
  for (const f of photos) events.push([f.created_at, `Photo added${name(f.uploaded_by) ? ` by ${name(f.uploaded_by)}` : ''}`])
  const newest = photos.at(-1)
  return {
    assignees: rb ? [rb.author_name] : ((assignees.data ?? []) as { user_id: string }[]).map((a) => name(a.user_id)).filter(Boolean),
    photo: newest ? { id: newest.id, caption: [name(newest.uploaded_by), signedWhen(newest.created_at)].filter(Boolean).join(' · ') } : null,
    history: events.sort((a, b) => a[0].localeCompare(b[0])).map(([at, text]) => [signedWhen(at), text]),
  }
}
