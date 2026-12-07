// Crew-safe: imports only the Supabase client type and the database types, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { uploadFile, type UploadOptions } from './upload'

export const JOB_FILES_BUCKET = 'job-files'
export const MAX_FILE_BYTES = 5368709120   // 5 GB, the buckets' own limit
// How long a link to a file works. Also the longest a tech taken off a job can still open one.
export const LINK_SECONDS = 600

export type JobFileRow = Database['public']['Tables']['job_files']['Row']
export type JobFile = JobFileRow & { url: string | null }
export const jobFilesKey = (jobId: string) => ['job-files', jobId] as const

// The object's name in Storage; the name people see is kept in job_files.file_name.
export function safeName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_')
  if (safe.length <= 100) return safe || 'file'
  const dot = safe.lastIndexOf('.')
  const extension = dot > 0 && safe.length - dot <= 20 ? safe.slice(dot) : ''
  return safe.slice(0, 100 - extension.length) + extension
}

export const officePath = (jobId: string, fileId: string, fileName: string) => `${jobId}/${fileId}/${safeName(fileName)}`
// `reportId` is the id of whatever the photo hangs on: a daily report, a note or a material request.
export const photoPath = (jobId: string, userId: string, reportId: string, fileId: string, fileName: string) =>
  `${jobId}/reports/${userId}/${reportId}/${fileId}-${safeName(fileName)}`

// `kinds` is required on purpose: a tech can read their own report photos, so an unfiltered read would list them under Prints.
export async function fetchJobFiles(db: SupabaseClient<Database>, jobId: string, kinds: JobFileRow['kind'][]): Promise<JobFile[]> {
  // shortcut: one page (PostgREST's 1000 rows); load through fetchAll if a job ever holds more files of the kinds asked for.
  const { data, error } = await db.from('job_files').select('*').eq('job_id', jobId).in('kind', kinds)
    .order('created_at', { ascending: false }).order('id')
  if (error) throw error
  if (data.length === 0) return []
  const signed = await db.storage.from(JOB_FILES_BUCKET).createSignedUrls(data.map((f) => f.storage_path), LINK_SECONDS)
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
  return data.map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null }))
}

// `asBuilt` only with kind 'print' (the database refuses an as-built that isn't a print).
export async function uploadJobFile(db: SupabaseClient<Database>, a: { jobId: string; kind: 'print' | 'office'; file: File; asBuilt?: boolean } & Pick<UploadOptions, 'onProgress' | 'signal'>): Promise<JobFileRow> {
  if (a.file.size > MAX_FILE_BYTES) throw new Error('File is over 5 GB')
  if (a.asBuilt && a.kind !== 'print') throw new Error('Only a print can be an as-built')
  const id = crypto.randomUUID()
  const storage_path = officePath(a.jobId, id, a.file.name)
  const bucket = db.storage.from(JOB_FILES_BUCKET)
  const uploaded = await uploadFile(db, JOB_FILES_BUCKET, storage_path, a.file, { contentType: a.file.type || undefined, onProgress: a.onProgress, signal: a.signal })
  if (uploaded.error) throw uploaded.error
  const { data, error } = await db.from('job_files')
    .insert({ id, job_id: a.jobId, kind: a.kind, file_name: a.file.name, storage_path, mime_type: a.file.type, size_bytes: a.file.size, as_built: a.asBuilt ?? false })
    .select().single()
  if (error) {
    await bucket.remove([storage_path])   // an object with no row is one nobody can find
    throw error
  }
  return data
}

// Row first: once it is gone no tech can open the object or get a link to it. An object the second call
// leaves behind is readable by the office only, so that failure is not reported.
export async function deleteJobFile(db: SupabaseClient<Database>, f: Pick<JobFileRow, 'id' | 'storage_path'>): Promise<void> {
  const { error } = await db.from('job_files').delete().eq('id', f.id)
  if (error) throw error
  await db.storage.from(JOB_FILES_BUCKET).remove([f.storage_path])
}

export async function signThumb(
  db: SupabaseClient<Database>,
  bucket: string,
  path: string,
  width: number,
  height?: number,
): Promise<string | null> {
  const transform = height === undefined ? { width, resize: 'cover' as const } : { width, height, resize: 'cover' as const }
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, LINK_SECONDS, { transform })
  if (error) return null
  return data?.signedUrl ?? null
}
