// Crew-safe Job Walk helpers (mobile site surveys: photos, devices, materials -> 1-click Draft Estimate).
// Zero money, pricing, or cost imports.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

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

export interface WalkPhotoWithUrl extends JobWalkPhotoRow {
  url: string | null
}

export interface JobWalkDetail {
  walk: JobWalkRow
  items: JobWalkItemRow[]
  photos: WalkPhotoWithUrl[]
}

export const jobWalksKey = ['job-walks'] as const
export const jobWalkKey = (id: string) => ['job-walk', id] as const

export async function fetchJobWalks(db: SupabaseClient<Database>): Promise<JobWalkRow[]> {
  return fetchAll((from, to) =>
    db.from('job_walks').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
  )
}

export async function fetchJobWalkDetail(db: SupabaseClient<Database>, id: string): Promise<JobWalkDetail> {
  const [walkRes, itemsRes, photosRes] = await Promise.all([
    db.from('job_walks').select('*').eq('id', id).single(),
    db.from('job_walk_items').select('*').eq('walk_id', id).order('sort_order').order('created_at'),
    db.from('job_walk_photos').select('*').eq('walk_id', id).order('created_at', { ascending: false }),
  ])
  if (walkRes.error) throw walkRes.error
  if (itemsRes.error) throw itemsRes.error
  if (photosRes.error) throw photosRes.error

  const photos: WalkPhotoWithUrl[] = await Promise.all(
    photosRes.data.map(async (p) => {
      const signed = await db.storage.from('job-walk-photos').createSignedUrl(p.storage_path, 3600)
      return { ...p, url: signed.data?.signedUrl ?? null }
    }),
  )

  return { walk: walkRes.data, items: itemsRes.data, photos }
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
  const { error } = await db.from('job_walks').delete().eq('id', id)
  if (error) throw error
}

export async function addJobWalkItem(
  db: SupabaseClient<Database>,
  input: Database['public']['Tables']['job_walk_items']['Insert'],
): Promise<JobWalkItemRow> {
  const { data, error } = await db.from('job_walk_items').insert(input).select('*').single()
  if (error) throw error
  return data
}

export async function deleteJobWalkItem(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.from('job_walk_items').delete().eq('id', id)
  if (error) throw error
}

export async function uploadJobWalkPhoto(
  db: SupabaseClient<Database>,
  walkId: string,
  file: File,
  locationLabel: string,
  caption: string,
): Promise<JobWalkPhotoRow> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${walkId}/${crypto.randomUUID()}.${ext}`
  const up = await db.storage.from('job-walk-photos').upload(path, file, {
    contentType: file.type || 'image/jpeg',
    upsert: false,
  })
  if (up.error) throw up.error
  const { data, error } = await db
    .from('job_walk_photos')
    .insert({
      walk_id: walkId,
      storage_path: path,
      file_name: file.name,
      location_label: locationLabel.trim(),
      caption: caption.trim(),
    })
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function deleteJobWalkPhoto(db: SupabaseClient<Database>, photo: JobWalkPhotoRow): Promise<void> {
  await db.storage.from('job-walk-photos').remove([photo.storage_path])
  const { error } = await db.from('job_walk_photos').delete().eq('id', photo.id)
  if (error) throw error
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
    const name = p.file_name || p.storage_path.split('/').pop() || 'photo.jpg'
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
