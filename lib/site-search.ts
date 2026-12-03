// Crew-safe: "Search this site" over the site's notes, Jobber notes, devices and files (public.search_site, read
// under the caller's own RLS, so a tech never gets an office file). No money; imports types and the bucket name only.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { JOB_FILES_BUCKET } from './job-files'

type Db = SupabaseClient<Database>
type Row = Database['public']['Functions']['search_site']['Returns'][number]
// storage_path is null for everything but a file (the generated type can't say so)
export type SiteHit = Omit<Row, 'storage_path'> & { storage_path: string | null; url: string | null }

export const siteSearchKey = (propertyId: string, q: string) => ['site-search', propertyId, q] as const

export async function searchSite(db: Db, propertyId: string, customerId: string | null, q: string): Promise<SiteHit[]> {
  const { data, error } = await db.rpc('search_site', { p_property_id: propertyId, p_customer_id: customerId as string, p_query: q })
  if (error) throw error
  const paths = data.flatMap((h) => (h.storage_path ? [h.storage_path] : []))
  const signed = paths.length ? (await db.storage.from(JOB_FILES_BUCKET).createSignedUrls(paths, 3600)).data ?? [] : []
  const urlOf = new Map(signed.map((s) => [s.path, s.signedUrl]))
  return data.map((h) => ({ ...h, url: h.storage_path ? urlOf.get(h.storage_path) ?? null : null }))
}

// Where a hit opens: the tech's job screen tabs, or the office site page's tabs. A file opens itself (its signed url).
export function hitHref(h: SiteHit, at: { propertyId: string; jobId?: string }): string | null {
  if (h.kind === 'file') return h.url
  const base = at.jobId ? `/my/jobs/${at.jobId}` : `/sites/${at.propertyId}`
  if (h.kind === 'device') return at.jobId ? `${base}?view=devices` : `${base}?tab=devices&device=${h.id}`
  return `${base}?${at.jobId ? 'view=site' : 'tab=notes'}#note-${h.id}`
}

// ts_headline marks matches with <b>…</b> around the note's own text: escape everything, then put back only those.
export function escapeSnippet(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&lt;(\/?)b&gt;/g, '<$1b>')
}
