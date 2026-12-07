// Crew-safe: site notes and files, read and added by tech screens and by the office. Imports lib/job-files, lib/paging
// and types only, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { JOB_FILES_BUCKET, LINK_SECONDS, MAX_FILE_BYTES, safeName } from './job-files'
import { uploadFile, type UploadOptions } from './upload'
import { fetchAll } from './paging'

type Db = SupabaseClient<Database>
export type SiteNote = Database['public']['Tables']['site_notes']['Row']
export type SiteFileRow = Database['public']['Tables']['site_files']['Row']
export type SiteFile = SiteFileRow & { url: string | null }
export type JobberNoteRow = Database['public']['Tables']['jobber_notes']['Row']
export const siteInfoKey = (propertyId: string) => ['site-info', propertyId] as const

export const sitePath = (propertyId: string, fileId: string, fileName: string) => `sites/${propertyId}/${fileId}/${safeName(fileName)}`
export const techSitePath = (propertyId: string, userId: string, fileId: string, fileName: string) =>
  `sites/${propertyId}/crew/${userId}/${fileId}-${safeName(fileName)}`

export const SITE_REFUSED = 'This was not accepted. You are no longer on a job at this site. Ask the office.'

export function noteLabel(n: Pick<JobberNoteRow, 'kind' | 'job_number'>): string {
  if (n.kind === 'instructions') return `Job #${n.job_number} instructions`
  if (n.kind === 'visit') return `Visit note (Job #${n.job_number})`
  if (n.kind === 'customer') return 'Customer note'
  return `Job #${n.job_number} note`
}

export type MergedNote = { source: 'lve'; note: SiteNote } | { source: 'jobber'; note: JobberNoteRow }
// Newest first across both kinds.
export const mergeNotes = (lve: SiteNote[], jobber: JobberNoteRow[]): MergedNote[] =>
  [...lve.map((note) => ({ source: 'lve' as const, note })), ...jobber.map((note) => ({ source: 'jobber' as const, note }))]
    .sort((a, b) => Date.parse(b.note.created_at) - Date.parse(a.note.created_at))

// Newest first. `kinds` is required: the office asks for both, a tech's screen for crew files only. The Jobber notes are
// this site's, plus the customer's own notes when the caller knows the customer (a tech cannot read properties); RLS filters either way.
export async function fetchSiteInfo(db: Db, propertyId: string, kinds: SiteFileRow['kind'][], customerId: string | null):
  Promise<{ notes: SiteNote[]; jobberNotes: JobberNoteRow[]; files: SiteFile[] }> {
  const [notes, jobberNotes, rows] = await Promise.all([
    fetchAll((from, to) => db.from('site_notes').select('*').eq('property_id', propertyId)
      .order('created_at', { ascending: false }).order('id').range(from, to)),
    fetchAll((from, to) => {
      const q = db.from('jobber_notes').select('*')
      return (customerId ? q.or(`property_id.eq.${propertyId},and(kind.eq.customer,customer_id.eq.${customerId})`) : q.eq('property_id', propertyId))
        .order('created_at', { ascending: false }).order('id').range(from, to)
    }),
    fetchAll((from, to) => db.from('site_files').select('*').eq('property_id', propertyId).in('kind', kinds)
      .order('created_at', { ascending: false }).order('id').range(from, to)),
  ])
  if (rows.length === 0) return { notes, jobberNotes, files: [] }
  const signed = await db.storage.from(JOB_FILES_BUCKET).createSignedUrls(rows.map((f) => f.storage_path), LINK_SECONDS)
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
  return { notes, jobberNotes, files: rows.map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null })) }
}

// Office and tech alike; the database stamps the author. `id`, made once by the form, makes a retry one note.
export async function addSiteNote(db: Db, propertyId: string, body: string, id?: string): Promise<void> {
  const { error } = await db.from('site_notes').insert({ ...(id ? { id } : {}), property_id: propertyId, body: body.trim() })
  if (!error) return
  if (id && error.code === '23505') return   // the earlier try landed
  if (error.code === '42501') throw new Error(SITE_REFUSED)   // never the raw row-level-security text
  throw error
}

// A tech's site photo, always a crew file in their own folder. A retry with the same fileId is one photo.
// It does not remove the object after a failed insert: a tech has no delete right in Storage, and an object
// with no row can be opened by the office only.
export async function uploadSitePhoto(db: Db, userId: string, a: { propertyId: string; file: File; fileId: string; deviceId?: string }): Promise<SiteFileRow> {
  if (a.file.size > MAX_FILE_BYTES) throw new Error('File is over 5 GB')
  const storage_path = techSitePath(a.propertyId, userId, a.fileId, a.file.name)
  const uploaded = await uploadFile(db, JOB_FILES_BUCKET, storage_path, a.file, { contentType: a.file.type || undefined })
  if (uploaded.error) {
    if (/row-level security/i.test(uploaded.error.message)) throw new Error(SITE_REFUSED)
    if (!/already exists/i.test(uploaded.error.message)) throw uploaded.error   // "already exists": the earlier upload landed
  }
  const { data, error } = await db.from('site_files')
    .insert({ id: a.fileId, property_id: a.propertyId, kind: 'crew', file_name: a.file.name, storage_path, mime_type: a.file.type || null, size_bytes: a.file.size, device_id: a.deviceId ?? null })
    .select().single()
  if (!error) return data
  if (error.code === '23505') {   // the earlier try landed
    const found = await db.from('site_files').select('*').eq('id', a.fileId).single()
    if (found.error) throw found.error
    return found.data
  }
  if (error.code === '42501') throw new Error(SITE_REFUSED)
  throw error
}

export async function updateSiteNote(db: Db, id: string, body: string): Promise<void> {
  const { data, error } = await db.from('site_notes').update({ body: body.trim() }).eq('id', id).select('id')
  if (error) throw error
  if (data.length === 0) throw new Error('This note no longer exists')
}

export async function deleteSiteNote(db: Db, id: string): Promise<void> {
  const { error } = await db.from('site_notes').delete().eq('id', id)
  if (error) throw error
}

// The office's upload: same order and clean-up as uploadJobFile.
export async function uploadSiteFile(db: Db, a: { propertyId: string; kind: 'crew' | 'office'; file: File; deviceId?: string } & Pick<UploadOptions, 'onProgress' | 'signal'>): Promise<SiteFileRow> {
  if (a.file.size > MAX_FILE_BYTES) throw new Error('File is over 5 GB')
  const id = crypto.randomUUID()
  const storage_path = sitePath(a.propertyId, id, a.file.name)
  const bucket = db.storage.from(JOB_FILES_BUCKET)
  const uploaded = await uploadFile(db, JOB_FILES_BUCKET, storage_path, a.file, { contentType: a.file.type || undefined, onProgress: a.onProgress, signal: a.signal })
  if (uploaded.error) throw uploaded.error
  const { data, error } = await db.from('site_files')
    .insert({ id, property_id: a.propertyId, kind: a.kind, file_name: a.file.name, storage_path, mime_type: a.file.type || null, size_bytes: a.file.size, device_id: a.deviceId ?? null })
    .select().single()
  if (error) {
    await bucket.remove([storage_path])   // an object with no row is one nobody can find
    throw error
  }
  return data
}

// Object first, and the row only once it is gone: a failed remove leaves both, so Delete can be tried again, never an
// object nobody can find. A failed row delete after that leaves a row with a dead link, which Delete also clears.
export async function deleteSiteFile(db: Db, f: Pick<SiteFileRow, 'id' | 'storage_path'>): Promise<void> {
  const removed = await db.storage.from(JOB_FILES_BUCKET).remove([f.storage_path])
  if (removed.error) throw removed.error
  const { error } = await db.from('site_files').delete().eq('id', f.id)
  if (error) throw error
}
