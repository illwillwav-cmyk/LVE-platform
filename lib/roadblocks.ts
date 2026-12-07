// Crew-safe: what blocks a task, reported from the job by the crew. Never imports a money module; a roadblock holds
// words and links, never a price.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { attachPhotos, insertOnce, uploadPhotos, type PostResult } from './field-log'
import { fetchJobFiles, JOB_FILES_BUCKET, LINK_SECONDS, type JobFile } from './job-files'
import { HOME_REQUEST_DAYS, type RequestWithJob } from './material-requests'
import { fetchAll } from './paging'
import type { PinTone } from './plans'

export type Roadblock = Database['public']['Tables']['roadblocks']['Row']
export type RoadblockWithPhotos = Roadblock & { photos: JobFile[]; task: { id: string; title: string } | null }
export const jobRoadblocksKey = (jobId: string) => ['roadblocks', 'job', jobId] as const
// A prefix of every roadblock key: invalidating it re-reads them all.
export const roadblocksKey = ['roadblocks'] as const
export const myRoadblocksKey = ['roadblocks', 'mine'] as const
export const ROADBLOCK_REFUSED = 'This was not accepted. You are no longer on this job, or the task is not yours. Ask the office.'

export interface RoadblockInput { id: string; jobId: string; taskId: string | null; reason: string; materialRequestId: string | null; photos: File[] }

export function validateRoadblock(i: Pick<RoadblockInput, 'reason' | 'taskId' | 'materialRequestId'>): string | null {
  if (!i.reason.trim()) return 'Say what is wrong.'
  if (i.materialRequestId !== null && i.taskId === null) return 'Pick the task this material blocks.'
  return null
}

export const materialReason = (r: { quantity: number; unit: string; description: string }) =>
  `Waiting for material: ${[r.quantity, r.unit, r.description].filter((x) => x !== '').join(' ')}`

// The roadblock (and, when it names a task, that task's move to Blocked) in one call, then its photos. A retry with
// the same id reports nothing twice; a refused roadblock touches no photo.
export async function reportRoadblock(db: SupabaseClient<Database>, userId: string, i: RoadblockInput): Promise<PostResult> {
  const message = validateRoadblock(i) ?? await insertOnce(
    () => db.rpc('report_roadblock', { p_id: i.id, p_job_id: i.jobId, p_reason: i.reason.trim(),
      p_task_id: i.taskId ?? undefined, p_material_request_id: i.materialRequestId ?? undefined }),
    () => db.from('roadblocks').select('id').eq('id', i.id).maybeSingle(),
    ROADBLOCK_REFUSED, 'Couldn’t send.')
  if (message) return { ok: false, message }
  return { ok: true, failedPhotos: await uploadPhotos(db, userId, i.jobId, i.id, { roadblock_id: i.id }, i.photos) }
}

// Every roadblock on the job the reader may see (row-level security: everyone's problems, and only my own material
// ones), open first, newest first. `task` is null when it blocks none, or a task the reader is not on.
export async function fetchJobRoadblocks(db: SupabaseClient<Database>, jobId: string): Promise<RoadblockWithPhotos[]> {
  const rows = await fetchAll((from, to) => db.from('roadblocks').select('*, task:tasks(id, title)').eq('job_id', jobId)
    .order('created_at', { ascending: false }).order('id').range(from, to))
  const open = rows.filter((r) => r.status === 'open')
  const sorted = [...open, ...rows.filter((r) => r.status !== 'open')]
  return attachPhotos(sorted, rows.length ? await fetchJobFiles(db, jobId, ['photo']) : [], 'roadblock_id')
}

export type MyRoadblockRow = Roadblock & { job: { id: string; job_number: number; phase_no: number | null; title: string } | null }

// The tech's own problem reports on every job, newest first, for the home screen. Material roadblocks are the
// requests, already listed there.
export const fetchMyProblems = (db: SupabaseClient<Database>, userId: string): Promise<MyRoadblockRow[]> =>
  fetchAll((from, to) => db.from('roadblocks').select('*, job:jobs(id, job_number, phase_no, title)').eq('author_id', userId).eq('kind', 'problem')
    .order('created_at', { ascending: false }).order('id').range(from, to))

// Open ones, and resolved ones for a week, like the requests. Order kept.
export function homeProblems<R extends Pick<Roadblock, 'status' | 'resolved_at'>>(rows: R[], now: Date): R[] {
  const since = now.getTime() - HOME_REQUEST_DAYS * 86_400_000
  return rows.filter((r) => r.status === 'open' || (r.resolved_at !== null && new Date(r.resolved_at).getTime() >= since))
}

// ---- The leads' list (office and supervisors): every roadblock with the material requests, across jobs.

export type RoadblockWithJob = Roadblock & { job: { id: string; job_number: number; phase_no: number | null; title: string } | null; task: { id: string; title: string } | null; photos: JobFile[] }
export type RoadblockRow = { kind: 'problem' | 'material'; id: string; jobId: string; jobNumber: number; jobPhase: number | null; what: string; who: string;
  createdAt: string; open: boolean; taskTitle: string | null; status: string; roadblock: RoadblockWithJob | null; request: RequestWithJob | null }
export const allRoadblocksKey = ['roadblocks', 'all'] as const
export const openRoadblockCountKey = ['roadblocks', 'open-count'] as const
export const fromTheFieldCountKey = ['roadblocks', 'from-the-field-count'] as const
export const ROADBLOCK_GONE = 'This roadblock was already resolved or is gone.'

// Problems as rows; each request as one row, its material roadblock (if any) adding the task it blocks, never a second
// row. Open first (a problem open; a request requested or ordered), then newest.
export function unifiedRows(roadblocks: RoadblockWithJob[], requests: RequestWithJob[]): RoadblockRow[] {
  const byRequest = new Map(roadblocks.filter((r) => r.material_request_id).map((r) => [r.material_request_id!, r]))
  const rows: RoadblockRow[] = [
    ...roadblocks.filter((r) => r.kind === 'problem' && r.job).map((r): RoadblockRow => ({
      kind: 'problem', id: r.id, jobId: r.job_id, jobNumber: r.job!.job_number, jobPhase: r.job!.phase_no, what: r.reason, who: r.author_name, createdAt: r.created_at,
      open: r.status === 'open', taskTitle: r.task?.title ?? null, status: r.status, roadblock: r, request: null })),
    ...requests.map((m): RoadblockRow => {
      const r = byRequest.get(m.id) ?? null
      return { kind: 'material', id: m.id, jobId: m.job_id, jobNumber: m.job.job_number, jobPhase: m.job.phase_no, what: [m.quantity, m.unit, m.description].filter((x) => x !== '').join(' '),
        who: m.author_name, createdAt: m.created_at, open: m.status === 'requested' || m.status === 'ordered', taskTitle: r?.task?.title ?? null,
        status: m.status, roadblock: r, request: m }
    }),
  ]
  return rows.sort((a, b) => Number(b.open) - Number(a.open) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
}

// The Studio status tone: a problem is open (block) or resolved (done); a material request goes by its own status.
const REQUEST_TONE: Record<string, PinTone> = { requested: 'todo', ordered: 'scheduled', delivered: 'done', declined: 'todo' }
export const roadblockTone = (r: Pick<RoadblockRow, 'kind' | 'status' | 'open'>): PinTone =>
  r.kind === 'problem' ? (r.open ? 'block' : 'done') : REQUEST_TONE[r.status] ?? 'todo'

export interface RoadblockFilter { kind: 'all' | 'problem' | 'material'; status: 'open' | 'all'; jobId: string | null }

// ?kind=&status=&job=; anything unknown falls back to every kind, open ones, every job.
export function parseRoadblockFilter(p: URLSearchParams): RoadblockFilter {
  const kind = p.get('kind')
  return { kind: kind === 'problem' || kind === 'material' ? kind : 'all', status: p.get('status') === 'all' ? 'all' : 'open', jobId: p.get('job') || null }
}

export const filterRoadblocks = (rows: RoadblockRow[], f: RoadblockFilter): RoadblockRow[] =>
  rows.filter((r) => (f.kind === 'all' || r.kind === f.kind) && (f.status === 'all' || r.open) && (f.jobId === null || r.jobId === f.jobId))

// Every roadblock the reader may see, with its job, task and photos: unifiedRows' first half. The requests are read
// apart, through the office's request list, so a status set there shows at once.
// shortcut: the job pages filter this all-jobs list instead of reading their own; give it a job filter if it gets slow.
export async function fetchAllRoadblocks(db: SupabaseClient<Database>): Promise<RoadblockWithJob[]> {
  const [rows, files] = await Promise.all([
    fetchAll((from, to) => db.from('roadblocks').select('*, job:jobs(id, job_number, phase_no, title), task:tasks(id, title)')
      .order('created_at', { ascending: false }).order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_files').select('*').eq('kind', 'photo').not('roadblock_id', 'is', null)
      .order('created_at').order('id').range(from, to)),
  ])
  let photos: JobFile[] = []
  if (files.length) {
    const signed = await db.storage.from(JOB_FILES_BUCKET).createSignedUrls(files.map((f) => f.storage_path), LINK_SECONDS)
    if (signed.error) throw signed.error
    const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
    photos = files.map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null }))
  }
  return attachPhotos(rows, photos, 'roadblock_id')
}

// Open problems and the requests nobody has delivered or declined yet.
export async function fetchOpenRoadblockCount(db: SupabaseClient<Database>): Promise<number> {
  const [problems, requests] = await Promise.all([
    db.from('roadblocks').select('id', { count: 'exact', head: true }).eq('kind', 'problem').eq('status', 'open'),
    db.from('material_requests').select('id', { count: 'exact', head: true }).in('status', ['requested', 'ordered']),
  ])
  if (problems.error) throw problems.error
  if (requests.error) throw requests.error
  return (problems.count ?? 0) + (requests.count ?? 0)
}

// Office sidebar badge: open problems plus material requests still in Requested (Ordered waits on a supplier).
export async function fetchFromTheFieldCount(db: SupabaseClient<Database>): Promise<number> {
  const [problems, requests] = await Promise.all([
    db.from('roadblocks').select('id, job:jobs!inner(status)', { count: 'exact', head: true }).eq('kind', 'problem').eq('status', 'open').eq('job.status', 'active'),
    db.from('material_requests').select('id, job:jobs!inner(status)', { count: 'exact', head: true }).eq('status', 'requested').eq('job.status', 'active'),
  ])
  if (problems.error) throw problems.error
  if (requests.error) throw requests.error
  return (problems.count ?? 0) + (requests.count ?? 0)
}

// Office or supervisor. The note is read by the crew; the category (optional) groups recurring problems. The last open
// roadblock on a task puts the task back (database).
export async function resolveRoadblock(db: SupabaseClient<Database>, id: string, note: string,
  category: Database['public']['Enums']['guide_category'] | null = null): Promise<void> {
  if (!note.trim()) throw new Error('Say what was done.')
  const { data, error } = await db.from('roadblocks').update({ status: 'resolved', resolution_note: note.trim(), category }).eq('id', id).select('id')
  if (error?.code === '42501' || (!error && !data?.length)) throw new Error(ROADBLOCK_GONE)
  if (error) throw new Error(error.message, { cause: error })
}

// Leads: these roadblocks are covered by a guide, so they no longer count as a recurring problem without one.
export async function linkRoadblocksToGuide(db: SupabaseClient<Database>, ids: string[], guideId: string): Promise<void> {
  const { error } = await db.from('roadblocks').update({ guide_id: guideId }).in('id', ids)
  if (error) throw new Error(error.code === '42501' ? ROADBLOCK_GONE : error.message, { cause: error })
}
