// Crew-safe: material a tech asks for from the job, and the office's lists of those requests. Never imports a money
// module. Nothing in this file, and nothing it sends or reads, is a price.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { attachPhotos, insertOnce, uploadPhotos } from './field-log'
import { fetchJobFiles, type JobFile } from './job-files'
import { fetchAll } from './paging'
import { localToday } from './tech'

export type MaterialRequest = Database['public']['Tables']['material_requests']['Row']
export type RequestStatus = MaterialRequest['status']
export const REQUEST_STATUSES: RequestStatus[] = ['requested', 'ordered', 'delivered', 'declined']
export const requestStatusLabel: Record<RequestStatus, string> = { requested: 'Requested', ordered: 'Ordered', delivered: 'Delivered', declined: 'Declined' }
export const myRequestsKey = (jobId: string) => ['my', 'requests', jobId] as const
// A prefix of myRequestsKey(jobId): invalidating it refreshes both.
export const myAllRequestsKey = ['my', 'requests'] as const
// The office's keys all start with 'requests', so one invalidation re-reads every list and the count.
export const requestsKey = ['requests'] as const
export const jobRequestsKey = (jobId: string) => ['requests', 'job', jobId] as const
export const REQUEST_REFUSED = 'This request was not accepted. You are no longer on this job. Ask the office.'

export interface RequestInput { id: string; jobId: string; jobMaterialId: string | null; description: string; unit: string;
  quantity: number; neededBy: string | null; note: string; photos: File[] }

export function fromMaterial(m: Pick<Database['public']['Tables']['job_materials']['Row'], 'id' | 'description' | 'manufacturer' | 'part_number' | 'unit'>):
  Pick<RequestInput, 'jobMaterialId' | 'description' | 'unit'> {
  return { jobMaterialId: m.id, description: [m.description, m.manufacturer, m.part_number].filter(Boolean).join(' · '), unit: m.unit }
}

// The first problem, or null. `today` is the phone's own date.
export function validateRequest(i: Pick<RequestInput, 'description' | 'quantity' | 'neededBy'>, today: string): string | null {
  if (!i.description.trim()) return 'Say what is needed.'
  if (!(i.quantity > 0)) return 'Quantity must be more than 0.'
  if (i.neededBy !== null && i.neededBy < today) return 'Needed-by can’t be in the past.'
  return null
}

export type RequestResult = { ok: true; failedPhotos: File[] } | { ok: false; message: string }

// The request first, then its photos. A retry with the same id files nothing twice; a refused request touches no photo.
export async function submitRequest(db: SupabaseClient<Database>, userId: string, i: RequestInput): Promise<RequestResult> {
  const message = validateRequest(i, localToday()) ?? await insertOnce(
    // Exactly these keys, never a status. The database stamps the author itself, so the type's author_id is not sent.
    () => db.from('material_requests').insert({ id: i.id, job_id: i.jobId, job_material_id: i.jobMaterialId, description: i.description.trim(),
      unit: i.unit.trim(), quantity: i.quantity, needed_by: i.neededBy, note: i.note.trim() } as Database['public']['Tables']['material_requests']['Insert']),
    () => db.from('material_requests').select('id').eq('id', i.id).maybeSingle(),
    REQUEST_REFUSED, 'Couldn’t send.')
  if (message) return { ok: false, message }
  return retryRequestPhotos(db, userId, i)
}

// "Retry photo": the request is already saved, so only its photos go. Nothing is checked or sent again: after
// midnight a request needed "today" would fail the needed-by check and its photos would never upload.
export const retryRequestPhotos = async (db: SupabaseClient<Database>, userId: string, i: RequestInput): Promise<RequestResult> =>
  ({ ok: true, failedPhotos: await uploadPhotos(db, userId, i.jobId, i.id, { material_request_id: i.id }, i.photos) })

export type RequestWithPhotos = MaterialRequest & { photos: JobFile[] }
export type RequestWithJob = MaterialRequest & { job: { id: string; job_number: number; phase_no: number | null; title: string } }

// Each request with its photos. A job nobody has asked anything on (most of them) reads no photo at all.
// shortcut: signs a link for every photo on the job the reader may see, notes' and reports' included; read only the
// requests' photos if these lists get slow.
async function withPhotos(db: SupabaseClient<Database>, jobId: string, rows: Promise<MaterialRequest[]>): Promise<RequestWithPhotos[]> {
  const requests = await rows
  return attachPhotos(requests, requests.length ? await fetchJobFiles(db, jobId, ['photo']) : [], 'material_request_id')
}

// The tech's own requests on one job. Row-level security already hands a tech only their own; the filter keeps it so for anyone.
export const fetchMyRequests = (db: SupabaseClient<Database>, jobId: string, userId: string): Promise<RequestWithPhotos[]> =>
  withPhotos(db, jobId, fetchAll((from, to) => db.from('material_requests').select('*').eq('job_id', jobId).eq('author_id', userId)
    .order('created_at', { ascending: false }).order('id').range(from, to)))

// `job` is null when the tech can no longer read that job.
export type MyRequestRow = MaterialRequest & { job: { id: string; job_number: number; phase_no: number | null; title: string } | null }

// The tech's own requests on every job, newest first, for the home screen. No photos: they are on the job.
export const fetchMyAllRequests = (db: SupabaseClient<Database>, userId: string): Promise<MyRequestRow[]> =>
  fetchAll((from, to) => db.from('material_requests').select('*, job:jobs(id, job_number, phase_no, title)').eq('author_id', userId)
    .order('created_at', { ascending: false }).order('id').range(from, to))

export const HOME_REQUEST_DAYS = 7

// What the home screen lists: every request still Requested or Ordered, and the answered ones for a week. Order kept.
export function homeRequests<R extends Pick<MaterialRequest, 'status' | 'status_changed_at'>>(rows: R[], now: Date): R[] {
  const since = now.getTime() - HOME_REQUEST_DAYS * 86_400_000
  return rows.filter((r) => r.status === 'requested' || r.status === 'ordered'
    || (r.status_changed_at !== null && new Date(r.status_changed_at).getTime() >= since))
}

// Office: every request on one job.
export const fetchJobRequests = (db: SupabaseClient<Database>, jobId: string): Promise<RequestWithPhotos[]> =>
  withPhotos(db, jobId, fetchAll((from, to) => db.from('material_requests').select('*').eq('job_id', jobId)
    .order('created_at', { ascending: false }).order('id').range(from, to)))

// Office: every request on every job, newest first. No photos: they are on the job.
export const fetchAllRequests = (db: SupabaseClient<Database>): Promise<RequestWithJob[]> =>
  fetchAll((from, to) => db.from('material_requests').select('*, job:jobs(id, job_number, phase_no, title)')
    .order('created_at', { ascending: false }).order('id').range(from, to))

// The note that goes with a new status picked in the office's list: what was just typed, else the note already saved,
// so a status set by mistake and set back loses nothing. A decline reason is the one note that does not travel: under
// "Ordered" the tech would read it as the order's note.
export const noteForStatus = (r: Pick<MaterialRequest, 'status' | 'status_note'>, typed: string | null): string =>
  typed ?? (r.status === 'declined' ? '' : r.status_note)

// Office only (the database refuses anyone else). The note is read by the tech who asked.
export async function setRequestStatus(db: SupabaseClient<Database>, id: string, status: RequestStatus, note: string): Promise<void> {
  if (status === 'declined' && !note.trim()) throw new Error('Say why it is declined (the tech will see it).')
  const { data, error } = await db.from('material_requests').update({ status, status_note: note.trim() }).eq('id', id).select('id')
  if (error) throw new Error(error.message, { cause: error })
  if (!data?.length) throw new Error('This request no longer exists')
}
