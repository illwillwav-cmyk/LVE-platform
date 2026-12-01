// Where a sheet's stored images live. No PDF.js, no money: stage 3 reuses it.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { tilesOf, type SheetImages } from './render-plan'

// Level 0 is the overview, always 0_0.
export const sheetPath = (estimateId: string, sheetId: string, level: number | 'thumb', col = 0, row = 0) =>
  level === 'thumb' ? `${estimateId}/${sheetId}/thumb` : `${estimateId}/${sheetId}/${level}/${col}_${row}`

// Every object of a sheet: thumb, overview, all tiles.
export function sheetPaths(estimateId: string, sheetId: string, images: SheetImages): string[] {
  return [
    sheetPath(estimateId, sheetId, 'thumb'),
    sheetPath(estimateId, sheetId, 0),
    ...images.levels.slice(1).flatMap((l, i) => tilesOf(l, images.tile).map((t) => sheetPath(estimateId, sheetId, i + 1, t.col, t.row))),
  ]
}

// Removes stored images 100 paths at a time. shortcut: a failed removal leaves the images in the bucket; sweep it if storage use matters.
export async function removeImages(db: SupabaseClient<Database>, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) await db.storage.from('drawings').remove(paths.slice(i, i + 100))
}

export type Signer = ReturnType<typeof imageSigner>

// Paths asked for in the same tick are signed in one request; a URL is reused for 50 minutes (it lasts 60), unless fresh.
export function imageSigner(db: SupabaseClient<Database>, estimateId: string) {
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
    const path = sheetPath(estimateId, sheetId, level, col, row)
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
