// Crew-safe Job Walk helpers (mobile site surveys: photos, devices, materials -> 1-click Draft Estimate).
// Zero money, pricing, or cost imports.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { PinTone } from '@/lib/plans'
import { fetchAll } from '@/lib/paging'
import { removeImages, sheetPaths } from '@/lib/takeoff/sheet-images'
import type { SheetImages } from '@/lib/takeoff/render-plan'
import type { Mark } from '@/lib/walk-markup'

export type JobWalkRow = Database['public']['Tables']['job_walks']['Row']
export type JobWalkItemRow = Database['public']['Tables']['job_walk_items']['Row']
export type JobWalkPhotoRow = Database['public']['Tables']['job_walk_photos']['Row']

export type WalkStatus = 'draft' | 'ready_to_quote' | 'converted'
export type WalkItemCategory = 'device' | 'material' | 'pathway' | 'cable' | 'other'

export const WALK_CATEGORIES: { value: WalkItemCategory; label: string }[] = [
  { value: 'device', label: 'Device / Camera' },
  { value: 'pathway', label: 'Pathway / Conduit' },
  { value: 'cable', label: 'Cable' },
  { value: 'material', label: 'Material / Hardware' },
  { value: 'other', label: 'Other' },
]

export const WALK_STATUSES: { value: WalkStatus; label: string; tone: string }[] = [
  { value: 'draft', label: 'Walking Site', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  { value: 'ready_to_quote', label: 'Ready to Quote', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  { value: 'converted', label: 'Converted to Estimate', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
]

export function walkStatusMeta(status: string) {
  return WALK_STATUSES.find((s) => s.value === status) ?? WALK_STATUSES[0]
}

const WALK_TONE: Record<string, PinTone> = { draft: 'prog', ready_to_quote: 'review', converted: 'done' }
// The Studio status tone for a walk; anything unknown reads as to-do.
export const walkTone = (s: string): PinTone => WALK_TONE[s] ?? 'todo'

export interface WalkPhotoWithUrl extends JobWalkPhotoRow {
  url: string | null
  originalUrl: string | null   // the untouched photo of a marked-up one
}

export interface JobWalkDetail {
  walk: JobWalkRow
  items: JobWalkItemRow[]
  photos: WalkPhotoWithUrl[]
  assigneeIds: string[]   // everyone on the walk (job_walk_assignees)
}

export const jobWalksKey = ['job-walks'] as const
export const jobWalkKey = (id: string) => ['job-walk', id] as const

export async function fetchJobWalks(db: SupabaseClient<Database>): Promise<JobWalkRow[]> {
  return fetchAll((from, to) =>
    db.from('job_walks').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
  )
}

// The walks someone is on and not yet an estimate: booked ones by their visit, then the rest by walk day.
export const myWalksKey = (userId: string) => ['job-walks', 'mine', userId] as const
export async function fetchMyWalks(db: SupabaseClient<Database>, userId: string): Promise<JobWalkRow[]> {
  const { data, error } = await db.from('job_walks').select('*, on:job_walk_assignees!inner(user_id)').eq('on.user_id', userId).neq('status', 'converted')
    .order('visit_starts_at', { ascending: true, nullsFirst: false }).order('walk_date').order('id').limit(50)
  if (error) throw error
  return data
}

export async function fetchJobWalkDetail(db: SupabaseClient<Database>, id: string): Promise<JobWalkDetail> {
  const [walkRes, itemsRes, photosRes, peopleRes] = await Promise.all([
    db.from('job_walks').select('*').eq('id', id).single(),
    db.from('job_walk_items').select('*').eq('walk_id', id).order('sort_order').order('created_at'),
    db.from('job_walk_photos').select('*').eq('walk_id', id).order('created_at', { ascending: false }),
    db.from('job_walk_assignees').select('user_id').eq('walk_id', id).order('created_at'),
  ])
  if (walkRes.error) throw walkRes.error
  if (itemsRes.error) throw itemsRes.error
  if (photosRes.error) throw photosRes.error
  if (peopleRes.error) throw peopleRes.error

  const photos: WalkPhotoWithUrl[] = await Promise.all(
    photosRes.data.map(async (p) => {
      const [signed, original] = await Promise.all([
        db.storage.from('job-walk-photos').createSignedUrl(p.storage_path, 3600),
        p.original_path ? db.storage.from('job-walk-photos').createSignedUrl(p.original_path, 3600) : null,
      ])
      return { ...p, url: signed.data?.signedUrl ?? null, originalUrl: original?.data?.signedUrl ?? null }
    }),
  )

  return { walk: walkRes.data, items: itemsRes.data, photos, assigneeIds: peopleRes.data.map((a) => a.user_id) }
}

// Office and supervisors only (RLS). Adding someone already on the walk changes nothing and tells nobody again.
export async function addWalkAssignees(db: SupabaseClient<Database>, walkId: string, userIds: string[]): Promise<void> {
  if (!userIds.length) return
  const { error } = await db.from('job_walk_assignees')
    .upsert(userIds.map((user_id) => ({ walk_id: walkId, user_id })), { onConflict: 'walk_id,user_id', ignoreDuplicates: true })
  if (error) throw error
}

export async function removeWalkAssignee(db: SupabaseClient<Database>, walkId: string, userId: string): Promise<void> {
  const { error } = await db.from('job_walk_assignees').delete().eq('walk_id', walkId).eq('user_id', userId)
  if (error) throw error
}

export async function createJobWalk(
  db: SupabaseClient<Database>,
  input: {
    title: string
    customer_id?: string | null
    property_id?: string | null
    customer_name?: string
    site_address?: string
    site_contact?: string
    lat?: number | null
    lng?: number | null
  },
): Promise<JobWalkRow> {
  const { data, error } = await db
    .from('job_walks')
    .insert({
      title: input.title.trim() || 'New Site Walk',
      customer_id: input.customer_id ?? null,
      property_id: input.property_id ?? null,
      customer_name: input.customer_name?.trim() ?? '',
      site_address: input.site_address?.trim() ?? '',
      site_contact: input.site_contact?.trim() ?? '',
      lat: input.lat ?? null,
      lng: input.lng ?? null,
    })
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function updateJobWalk(
  db: SupabaseClient<Database>,
  id: string,
  patch: Database['public']['Tables']['job_walks']['Update'],
): Promise<JobWalkRow> {
  const { data, error } = await db.from('job_walks').update(patch).eq('id', id).select('*').single()
  if (error) throw error
  return data
}

export async function deleteJobWalk(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { data: photos } = await db.from('job_walk_photos').select('storage_path, original_path').eq('walk_id', id)
  const { data: prints } = await db.from('job_walk_prints').select('id, images').eq('walk_id', id)
  const { data: sheets } = prints?.length ? await db.from('takeoff_sheets').select('id').in('id', prints.map((p) => p.id)) : { data: [] }
  const converted = new Set((sheets ?? []).map((s) => s.id))
  const { error } = await db.from('job_walks').delete().eq('id', id)
  if (error) throw error
  // Its prints' tiles too (drawings/walks/<walk>/…, lib/walk-prints). A converted walk's prints are the estimate's
  // takeoff sheets now, so their tiles stay.
  const tiles = (prints ?? []).filter((p) => !converted.has(p.id))
    .flatMap((p) => sheetPaths(`walks/${id}`, p.id, p.images as unknown as SheetImages))
  if (tiles.length) await removeImages(db, tiles).catch(() => {})
  const paths = (photos ?? []).flatMap((p) => (p.original_path ? [p.storage_path, p.original_path] : [p.storage_path]))
  if (paths.length) await db.storage.from('job-walk-photos').remove(paths)   // the rows cascaded; their files go too
}

export async function addJobWalkItem(
  db: SupabaseClient<Database>,
  input: Database['public']['Tables']['job_walk_items']['Insert'],
): Promise<JobWalkItemRow> {
  const { data, error } = await db.from('job_walk_items').insert(input).select('*').single()
  if (error) throw error
  return data
}

export async function updateJobWalkItem(
  db: SupabaseClient<Database>,
  id: string,
  patch: Database['public']['Tables']['job_walk_items']['Update'],
): Promise<JobWalkItemRow> {
  const { data, error } = await db.from('job_walk_items').update(patch).eq('id', id).select('*').single()
  if (error) throw error
  return data
}

export async function deleteJobWalkItem(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.from('job_walk_items').delete().eq('id', id)
  if (error) throw error
}

const markedPath = (walkId: string) => `${walkId}/${crypto.randomUUID()}-marked.jpg`

async function putMarked(db: SupabaseClient<Database>, path: string, marked: Blob): Promise<void> {
  const up = await db.storage.from('job-walk-photos').upload(path, marked, { contentType: 'image/jpeg', upsert: false })
  if (up.error) throw up.error
}

// A marked-up photo: storage_path is the marked copy everyone sees, original_path the untouched photo, markup the marks.
export async function uploadJobWalkPhoto(
  db: SupabaseClient<Database>,
  walkId: string,
  file: File,
  locationLabel: string,
  caption: string,
  markup?: { marked: Blob; marks: Mark[] },
): Promise<JobWalkPhotoRow> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${walkId}/${crypto.randomUUID()}.${ext}`
  const up = await db.storage.from('job-walk-photos').upload(path, file, {
    contentType: file.type || 'image/jpeg',
    upsert: false,
  })
  if (up.error) throw up.error
  const shown = markup ? markedPath(walkId) : path
  try {
    if (markup) await putMarked(db, shown, markup.marked)
    const { data, error } = await db
      .from('job_walk_photos')
      .insert({
        walk_id: walkId,
        storage_path: shown,
        original_path: markup ? path : null,
        markup: markup ? markup.marks : null,
        file_name: file.name,
        location_label: locationLabel.trim(),
        caption: caption.trim(),
      })
      .select('*')
      .single()
    if (error) throw error
    return data
  } catch (e) {
    await db.storage.from('job-walk-photos').remove(shown === path ? [path] : [path, shown])   // no row, no files
    throw e
  }
}

// Saves a photo's markup: new marked copy first, then the row, then the old marked copy goes. No marks puts the original
// back. A failed row update removes the new copy, so the photo stays exactly as it was.
export async function saveJobWalkPhotoMarkup(
  db: SupabaseClient<Database>, photo: JobWalkPhotoRow, marked: Blob | null, marks: Mark[],
): Promise<void> {
  // The row as it is now, not as the screen last loaded it: another save may have replaced the marked copy since.
  const { data: now, error: readError } = await db.from('job_walk_photos').select('storage_path, original_path').eq('id', photo.id).single()
  if (readError) throw readError
  const original = now.original_path ?? now.storage_path
  const oldMarked = now.original_path ? now.storage_path : null
  if (!marked || !marks.length) {
    if (!oldMarked) return
    const { error } = await db.from('job_walk_photos').update({ storage_path: original, original_path: null, markup: null }).eq('id', photo.id)
    if (error) throw error
    await db.storage.from('job-walk-photos').remove([oldMarked])
    return
  }
  const path = markedPath(photo.walk_id)
  await putMarked(db, path, marked)
  const { error } = await db.from('job_walk_photos').update({ storage_path: path, original_path: original, markup: marks }).eq('id', photo.id)
  if (error) {
    await db.storage.from('job-walk-photos').remove([path])
    throw error
  }
  if (oldMarked) await db.storage.from('job-walk-photos').remove([oldMarked])
}

// The row goes first, so a failed delete never leaves a row pointing at removed files.
export async function deleteJobWalkPhoto(db: SupabaseClient<Database>, photo: JobWalkPhotoRow): Promise<void> {
  const { error } = await db.from('job_walk_photos').delete().eq('id', photo.id)
  if (error) throw error
  await db.storage.from('job-walk-photos').remove(photo.original_path ? [photo.storage_path, photo.original_path] : [photo.storage_path])
}

export async function convertJobWalkToEstimate(db: SupabaseClient<Database>, walkId: string): Promise<string> {
  const { data, error } = await db.rpc('convert_job_walk_to_estimate', { p_walk_id: walkId })
  if (error) throw error
  return data
}

// On convert, a walk with a site leaves its photos with the site: each is copied into the site's crew files, so every
// future job there sees them. Office only (the convert is). A photo that fails is listed; the others still copy.
export async function copyWalkPhotosToSite(
  db: SupabaseClient<Database>, walkId: string, propertyId: string,
): Promise<{ copied: number; failed: string[] }> {
  const { data: photos, error } = await db.from('job_walk_photos').select('*').eq('walk_id', walkId).order('created_at')
  if (error) throw error
  let copied = 0
  const failed: string[] = []
  for (const p of photos) {
    const base = p.file_name || p.storage_path.split('/').pop() || 'photo.jpg'
    const name = p.original_path ? `${base.replace(/\.[^.]*$/, '')}-marked.jpg` : base   // a marked copy is a JPEG
    try {
      const down = await db.storage.from('job-walk-photos').download(p.storage_path)
      if (down.error) throw down.error
      const path = `sites/${propertyId}/${crypto.randomUUID()}/${name.replace(/[^\w.-]+/g, '_')}`
      const up = await db.storage.from('job-files').upload(path, down.data, { contentType: down.data.type || 'image/jpeg', upsert: false })
      if (up.error) throw up.error
      const row = await db.from('site_files').insert({ property_id: propertyId, kind: 'crew', file_name: name, storage_path: path })
      if (row.error) {
        await db.storage.from('job-files').remove([path])   // no row, no file: nothing left that nobody can find
        throw row.error
      }
      copied++
    } catch {
      failed.push(name)
    }
  }
  return { copied, failed }
}
