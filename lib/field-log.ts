// Crew-safe: notes and daily reports, read and posted by tech screens and by the office. Never imports a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { fetchJobFiles, JOB_FILES_BUCKET, MAX_FILE_BYTES, photoPath, type JobFile } from './job-files'
import { fetchAll } from './paging'
import { createClient } from './supabase/client'
import { uploadFile } from './upload'

export type NoteRow = Database['public']['Tables']['job_notes']['Row']
export type ReportRow = Database['public']['Tables']['daily_reports']['Row']
export type FieldLog = { notes: (NoteRow & { photos: JobFile[] })[]; reports: (ReportRow & { photos: JobFile[] })[] }
export const fieldLogKey = (jobId: string) => ['field-log', jobId] as const

// Newest first. Row-level security decides what a tech gets: every note on the job, and only their own reports.
export async function fetchFieldLog(db: SupabaseClient<Database>, jobId: string): Promise<FieldLog> {
  const [notes, reports, photos] = await Promise.all([
    fetchAll((from, to) => db.from('job_notes').select('*').eq('job_id', jobId)
      .order('created_at', { ascending: false }).order('id').range(from, to)),
    fetchAll((from, to) => db.from('daily_reports').select('*').eq('job_id', jobId)
      .order('created_at', { ascending: false }).order('id').range(from, to)),
    fetchJobFiles(db, jobId, ['photo']),   // one signing call for every photo
  ])
  return { notes: attachPhotos(notes, photos, 'job_note_id'), reports: attachPhotos(reports, photos, 'daily_report_id') }
}

// For the tech's screens: a photo link works for 10 minutes, so this is re-read every 5, like every signed-link query.
export const fieldLogQuery = (jobId: string) => ({
  queryKey: fieldLogKey(jobId), queryFn: () => fetchFieldLog(createClient(), jobId), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000,
})

export function attachPhotos<R extends { id: string }>(rows: R[], photos: JobFile[],
  parent: 'daily_report_id' | 'job_note_id' | 'material_request_id' | 'roadblock_id' | 'task_id'): (R & { photos: JobFile[] })[] {
  return rows.map((r) => ({ ...r, photos: photos.filter((p) => p[parent] === r.id) }))
}

// Inserts a row whose id the form made once. Returns null when the row is saved, now or by an earlier try with the
// same id (the retry path: 23505, and the row is there), otherwise the message to show.
export async function insertOnce(
  insert: () => PromiseLike<{ error: { code?: string; message: string } | null }>,
  find: () => PromiseLike<{ data: unknown }>,
  refused: string, couldnt: string,
): Promise<string | null> {
  const { error } = await insert()
  if (!error) return null
  if (error.code === '23505') return (await find()).data ? null : 'This could not be saved. Reload the page and try again.'
  if (error.code === '42501') return refused   // never the raw row-level-security text
  // supabase-js gives a request that never reached the server no code
  return error.code ? error.message : `${couldnt} Check your connection and try again.`
}

export const NOTE_REFUSED = 'This note was not accepted. You are no longer on this job. Ask the office.'
export interface NoteInput { id: string; jobId: string; body: string; photos: File[] }
export type PostResult = { ok: true; failedPhotos: File[] } | { ok: false; message: string }

export async function postNote(db: SupabaseClient<Database>, userId: string, i: NoteInput): Promise<PostResult> {
  const body = i.body.trim() || (i.photos.length ? 'Photo' : '')
  if (!body) return { ok: false, message: 'Write a note or add a photo.' }
  const message = await insertOnce(
    () => db.from('job_notes').insert({ id: i.id, job_id: i.jobId, body, author_id: userId }),   // the database stamps the author itself
    () => db.from('job_notes').select('id').eq('id', i.id).maybeSingle(),
    NOTE_REFUSED, 'Couldn’t post.')
  if (message) return { ok: false, message }
  return { ok: true, failedPhotos: await uploadPhotos(db, userId, i.jobId, i.id, { job_note_id: i.id }, i.photos) }
}

// Each photo in order: the object, then its job_files row. A photo that fails either step is handed back and the
// rest still go.
// shortcut: an object whose row was refused stays in Storage, readable by the office only; sweep them if they pile up.
export async function uploadPhotos(db: SupabaseClient<Database>, userId: string, jobId: string, parentId: string,
  parent: { daily_report_id: string } | { job_note_id: string } | { material_request_id: string } | { roadblock_id: string } | { task_id: string },
  photos: File[]): Promise<File[]> {
  const failed: File[] = []
  for (const file of photos) {
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('over 5 GB')
      const storage_path = photoPath(jobId, userId, parentId, crypto.randomUUID(), file.name)
      const uploaded = await uploadFile(db, JOB_FILES_BUCKET, storage_path, file, { contentType: file.type || undefined })
      if (uploaded.error) throw uploaded.error
      const { error } = await db.from('job_files')
        .insert({ job_id: jobId, kind: 'photo', ...parent, file_name: file.name, storage_path, mime_type: file.type || null, size_bytes: file.size })
      if (error) throw error
    } catch {
      failed.push(file)
    }
  }
  return failed
}
