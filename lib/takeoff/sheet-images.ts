// Where a sheet's stored images live. No PDF.js, no money: stage 3 reuses it.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { tilesOf, type SheetImages } from './render-plan'

// Level 0 is the overview, always 0_0. `prefix` is the estimate id for takeoff, `jobs/<jobId>` for a job's plans.
export const sheetPath = (prefix: string, sheetId: string, level: number | 'thumb', col = 0, row = 0) =>
  level === 'thumb' ? `${prefix}/${sheetId}/thumb` : `${prefix}/${sheetId}/${level}/${col}_${row}`

// A takeoff sheet's tiles: under its estimate, or where a walk stored them (images.prefix: the convert copies no tiles).
export const tilePrefix = (images: SheetImages | null | undefined, estimateId: string) => images?.prefix ?? estimateId

// Every object of a sheet: thumb, overview, all tiles.
export function sheetPaths(prefix: string, sheetId: string, images: SheetImages): string[] {
  return [
    sheetPath(prefix, sheetId, 'thumb'),
    sheetPath(prefix, sheetId, 0),
    ...images.levels.slice(1).flatMap((l, i) => tilesOf(l, images.tile).map((t) => sheetPath(prefix, sheetId, i + 1, t.col, t.row))),
  ]
}

// Removes stored images 100 paths at a time. shortcut: a failed removal leaves the images in the bucket; sweep it if storage use matters.
export async function removeImages(db: SupabaseClient<Database>, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) await db.storage.from('drawings').remove(paths.slice(i, i + 100))
}

export type Signer = ReturnType<typeof imageSigner>

// Paths asked for in the same tick are signed in one request; a URL is reused for 50 minutes (it lasts 60), unless fresh.
// `prefix` may depend on the sheet (takeoff: a converted walk's sheets keep their tiles under the walk).
export function imageSigner(db: SupabaseClient<Database>, prefix: string | ((sheetId: string) => string)) {
  const cache = new Map<string, { url: Promise<string>; at: number }>()
  let batch: { path: string; resolve: (u: string) => void; reject: (e: Error) => void }[] | null = null
  async function flush() {
    const b = batch!
    batch = null
    const { data, error } = await db.storage.from('drawings').createSignedUrls(b.map((x) => x.path), 3600)
      .catch((e: Error) => ({ data: null, error: e }))
    for (const x of b) {
      const signed = data?.find((d) => d.path === x.path)
      if (signed?.signedUrl && !signed.error) x.resolve(signed.signedUrl)
      else x.reject(new Error(signed?.error ?? error?.message ?? 'Not signed'))
    }
  }
  return (sheetId: string, level: number | 'thumb', col = 0, row = 0, fresh = false): Promise<string> => {
    const path = sheetPath(typeof prefix === 'string' ? prefix : prefix(sheetId), sheetId, level, col, row)
    const hit = cache.get(path)
    if (!fresh && hit && Date.now() - hit.at < 50 * 60_000) return hit.url
    const url = new Promise<string>((resolve, reject) => {
      if (!batch) {
        batch = []
        setTimeout(flush, 0)
      }
      batch.push({ path, resolve, reject })
    })
    cache.set(path, { url, at: Date.now() })
    url.catch(() => cache.delete(path))
    return url
  }
}
