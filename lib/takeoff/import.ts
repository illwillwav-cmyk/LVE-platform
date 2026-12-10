// Turning a picked page into a stored sheet: file check, sheet names, drawing the page into images, storing them, add_sheet.
// Imports no PDF.js itself: the page comes from lib/takeoff/pdf.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import type { PageGeom } from './geometry'
import type { PdfPage } from './pdf'
import { importPlan, REGION, THUMB_MAX_SIDE, tilesOf, type SheetImages, type Tile } from './render-plan'
import { sheetPath } from './sheet-images'

const UPLOADS_IN_FLIGHT = 4
export const STORAGE_FULL = 'Storage is full. Delete drawings from old estimates, or upgrade the Supabase plan.'
const NO_WEBP = 'This browser cannot draw sheet images. Try Chrome, Edge or Safari.'

// The refusal to show, or null. The type is not looked at (some systems hand over an empty one), and there is no size
// limit: the file is never uploaded.
export function checkFile(f: { name: string; size: number; type: string }): string | null {
  return /\.pdf$/i.test(f.name) && f.size > 0 ? null : `${f.name} is not a PDF.`
}

export function sheetName(fileName: string, label: string | null, pageNo: number): string {
  const l = label?.trim()
  return l && !/^\d+$/.test(l) ? l : `${fileName.replace(/\.pdf$/i, '')} p${pageNo}`
}

export type Draw = (level: number | 'thumb', t?: Tile) => Promise<Blob>

// Browser only. Expects the order storeSheet asks in: the overview, the thumb, then tiles grouped by region (tilesOf).
// free() lets go of the canvases it still holds (the last region, or an overview when the sheet stopped early).
// `type`: image/jpeg for photographs of prints (a PNG of a photo can pass the bucket's 5 MB on Safari).
export function pageDrawer(page: PdfPage, images: SheetImages, type: 'image/webp' | 'image/jpeg' = 'image/webp'): Draw & { free: () => void } {
  const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const free = (c: HTMLCanvasElement | null) => { if (c) c.width = c.height = 0 }
  const encode = (c: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
    // Safari cannot encode WebP and hands back a PNG instead: the bucket takes both, so iPhones can add sheets on site.
    c.toBlob((b) => (b && (b.type === type || b.type === 'image/png') ? resolve(b) : reject(new Error(NO_WEBP))), type, 0.8))
  let overview: HTMLCanvasElement | null = null
  let region: { key: string; x: number; y: number; c: HTMLCanvasElement } | null = null

  async function drawOverview() {
    const l = images.levels[0]
    overview = canvas(l.width, l.height)
    await page.render(overview, { scale: l.scale, x: 0, y: 0 }).done
    return overview
  }

  const draw: Draw = async (level, t) => {
    if (level === 0) return encode(await drawOverview())
    if (level === 'thumb') {
      const o = overview ?? (await drawOverview())
      const k = THUMB_MAX_SIDE / Math.max(o.width, o.height)
      const c = canvas(Math.max(1, Math.round(o.width * k)), Math.max(1, Math.round(o.height * k)))
      c.getContext('2d')!.drawImage(o, 0, 0, c.width, c.height)
      free(o)
      overview = null
      try { return await encode(c) } finally { free(c) }
    }
    const l = images.levels[level], tile = t!
    const x = Math.floor(tile.x / REGION) * REGION, y = Math.floor(tile.y / REGION) * REGION, key = `${level}/${x}/${y}`
    if (region?.key !== key) {
      free(region?.c ?? null)
      region = null
      const c = canvas(Math.min(REGION, l.width - x), Math.min(REGION, l.height - y))
      await page.render(c, { scale: l.scale, x, y }).done
      region = { key, x, y, c }
    }
    const c = canvas(tile.w, tile.h)
    c.getContext('2d')!.drawImage(region.c, tile.x - x, tile.y - y, tile.w, tile.h, 0, 0, tile.w, tile.h)
    try { return await encode(c) } finally { free(c) }
  }
  return Object.assign(draw, { free: () => { free(overview); free(region?.c ?? null); overview = null; region = null } })
}

type UploadError = { status?: number; statusCode?: string; message?: string }

// shortcut: images are left in the bucket with no sheet row when the tab or the dialog is closed on an unfinished or failed sheet, when add_sheet returns someone else's id, and when a whole estimate is deleted (its rows cascade, its images do not), and when a sheet is recorded into a drawing in the instant it is deleted; sweep the bucket against takeoff_sheets if storage use ever matters.
// Draws a page and stores its tiles under `prefix` (an estimate id, or `jobs/<jobId>`); records nothing. Returns the image plan.
export async function storeTiles(
  db: SupabaseClient<Database>,
  prefix: string,
  sheet: { id: string; name: string; geom: PageGeom },
  draw: Draw,
  o: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
): Promise<SheetImages> {
  const images = importPlan(sheet.geom)
  const jobs: [number | 'thumb', Tile?][] = [[0], ['thumb'],
    ...images.levels.slice(1).flatMap((l, i) => tilesOf(l, images.tile).map((t): [number, Tile] => [i + 1, t]))]
  const bucket = db.storage.from('drawings')

  async function put(path: string, blob: Blob) {
    for (let attempt = 1; ; attempt++) {
      const { error } = await bucket.upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
      if (!error) return
      const e = error as UploadError
      // Already there: a retry, or a second import of the same sheet.
      if (e.status === 409 || e.statusCode === '409') return
      // The bucket's own 5 MB limit for one file (file_size_limit) answers 413 too.
      if (/maximum allowed size/i.test(e.message ?? '')) throw new Error(`${sheet.name} could not be stored: one of its images is over the 5 MB a stored image may be.`)
      // unverified: what Supabase answers a project over its storage plan; matched on a size refusal.
      if (e.status === 413 || e.statusCode === '413' || /quota|size/i.test(e.message ?? '')) throw new Error(STORAGE_FULL)
      if (attempt === 3) throw new Error(`${sheet.name} could not be stored: ${e.message ?? 'unknown error'}`)
    }
  }

  let done = 0, failed: unknown = null
  const running = new Set<Promise<void>>()
  try {
    for (const [level, t] of jobs) {
      if (failed) break
      o.signal.throwIfAborted()
      const blob = await draw(level, t)
      const p: Promise<void> = put(sheetPath(prefix, sheet.id, level, t?.col, t?.row), blob)
        .then(() => o.onProgress(++done, jobs.length), (e) => { failed ??= e })
        .finally(() => running.delete(p))
      running.add(p)
      if (running.size >= UPLOADS_IN_FLIGHT) await Promise.race(running)
    }
  } finally {
    await Promise.all(running)
  }
  if (failed) throw failed
  o.signal.throwIfAborted()
  return images
}

export async function storeSheet(
  db: SupabaseClient<Database>,
  src: { estimateId: string; fileName: string; fileSize: number; pageCount: number },
  sheet: { id: string; pageNo: number; name: string; geom: PageGeom },
  draw: Draw,
  o: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
): Promise<string> {
  const images = await storeTiles(db, src.estimateId, sheet, draw, o)

  const { data, error } = await db.rpc('add_sheet', {
    p_id: sheet.id, p_estimate_id: src.estimateId, p_file_name: src.fileName, p_size_bytes: src.fileSize, p_page_count: src.pageCount,
    p_page_no: sheet.pageNo, p_name: sheet.name, p_page_box: sheet.geom.view, p_page_rotate: sheet.geom.rotate,
    p_user_unit: sheet.geom.userUnit, p_images: images as unknown as Json,
  })
  if (error) throw new Error(`${sheet.name} could not be recorded: ${error.message}`)
  return data   // another id: someone imported this page meanwhile, and theirs stands
}
