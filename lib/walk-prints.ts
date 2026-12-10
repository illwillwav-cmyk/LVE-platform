// A job walk's prints and the markup on them (design 2026-12-09-lve-walk-prints). Crew-safe: the tech walk page loads it,
// so no money module, ever. Page space throughout (PDF user space, y up), like takeoff marks and plan pins.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'
import { nextLabel } from '@/lib/devices'
import { uploadJobWalkPhoto, type JobWalkPhotoRow } from '@/lib/job-walks'
import { roundToScale } from '@/lib/round'
import type { PageGeom, Pt } from '@/lib/takeoff/geometry'
import type { PdfPage } from '@/lib/takeoff/pdf'
import { polylineLength } from '@/lib/takeoff/quantity'
import { removeImages, sheetPaths } from '@/lib/takeoff/sheet-images'
import type { SheetImages } from '@/lib/takeoff/render-plan'

type Db = SupabaseClient<Database>
export type WalkPrint = Database['public']['Tables']['job_walk_prints']['Row']
type MarkRow = Database['public']['Tables']['job_walk_print_marks']['Row']
export type MarkKind = 'device' | 'note' | 'question' | 'photo' | 'cable' | 'pen' | 'arrow' | 'cloud' | 'text'
export type WalkMark = Omit<MarkRow, 'points' | 'kind'> & { kind: MarkKind; points: Pt[] }
export type MarkPatch = Database['public']['Tables']['job_walk_print_marks']['Update']
export type CameraItem = Database['public']['Functions']['walk_camera_items']['Returns'][number]

// Pins are one point; arrow and cloud two corners; cable and pen a run.
export const PIN_KINDS: MarkKind[] = ['device', 'note', 'question', 'photo', 'text']
export const isPin = (k: MarkKind) => PIN_KINDS.includes(k)

export const walkTilePrefix = (walkId: string) => `walks/${walkId}`
export const walkPrintsKey = (walkId: string) => ['walk-prints', walkId] as const
export const cameraItemsKey = ['walk-camera-items'] as const
// Everyone on the walk sees each other's marks within a few seconds (and at once on coming back to the tab).
// Others' saves arrive by Realtime (use-walk-prints-live); a slow poll and focus refetch cover a channel that is down.
export const LIVE = { refetchInterval: 60_000, refetchOnWindowFocus: true } as const

async function ok<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data as T
}
const asMark = (r: MarkRow): WalkMark => ({ ...r, kind: r.kind as MarkKind, points: r.points as unknown as Pt[] })

export type WalkPrintsData = { prints: WalkPrint[]; marks: WalkMark[]; photos: JobWalkPhotoRow[] }
// shortcut: a walk's markup is read whole (no paging); a walk with thousands of strokes would want paging.
export async function fetchWalkPrints(db: Db, walkId: string): Promise<WalkPrintsData> {
  const [prints, marks, photos] = await Promise.all([
    ok(db.from('job_walk_prints').select('*').eq('walk_id', walkId).order('sort_order').order('created_at').order('id')),
    ok(db.from('job_walk_print_marks').select('*').eq('walk_id', walkId).order('created_at').order('id')),
    ok(db.from('job_walk_photos').select('*').eq('walk_id', walkId).not('print_mark_id', 'is', null).order('created_at')),
  ])
  return { prints, marks: marks.map(asMark), photos }
}

export const fetchCameraItems = (db: Db): Promise<CameraItem[]> => ok(db.rpc('walk_camera_items'))

export type NewMark = { walk_id: string; print_id: string; kind: MarkKind; points: Pt[] } & Partial<Omit<WalkMark, 'id' | 'kind' | 'points'>>
export const addMark = async (db: Db, m: NewMark): Promise<WalkMark> =>
  asMark(await ok(db.from('job_walk_print_marks').insert({ ...m, points: m.points }).select('*').single()))
// One field (or the few one gesture changes) at a time, so two people editing one pin never undo each other.
export const patchMark = (db: Db, id: string, patch: MarkPatch) => ok(db.from('job_walk_print_marks').update(patch).eq('id', id).select('id'))
export const deleteMark = (db: Db, id: string) => ok(db.from('job_walk_print_marks').delete().eq('id', id).select('id'))
export const patchPrint = (db: Db, id: string, patch: Database['public']['Tables']['job_walk_prints']['Update']) =>
  ok(db.from('job_walk_prints').update(patch).eq('id', id).select('id'))

// The row first (its marks go with it; their photos stay walk photos), then its tiles. A refused or failed tile removal
// leaves tiles nobody can see. shortcut: sweep walks/ against job_walk_prints if storage use ever matters.
export async function deletePrint(db: Db, print: Pick<WalkPrint, 'id' | 'walk_id' | 'images'>): Promise<void> {
  const gone = await ok(db.from('job_walk_prints').delete().eq('id', print.id).select('id'))
  if (!gone.length) throw new Error('This print could not be deleted.')
  await removeImages(db, sheetPaths(walkTilePrefix(print.walk_id), print.id, print.images as unknown as SheetImages)).catch(() => {})
}

// A photo on a pin is an ordinary walk photo (same bucket, same list) that names its pin. If naming the pin fails the
// photo is still kept, as a walk photo.
export async function addMarkPhoto(db: Db, walkId: string, markId: string, file: File): Promise<JobWalkPhotoRow> {
  const row = await uploadJobWalkPhoto(db, walkId, file, '', '')
  await ok(db.from('job_walk_photos').update({ print_mark_id: markId }).eq('id', row.id).select('id'))
  return { ...row, print_mark_id: markId }
}

// ---- Lengths: the takeoff's measure (polylineLength) times the sheet's scale, to the hundredth of a foot.
export const feetOf = (pageLen: number, ftPerPt: number | null | undefined): number | null =>
  ftPerPt ? roundToScale(pageLen * ftPerPt, 2) : null
export const cableFeet = (points: Pt[], ftPerPt: number | null | undefined) => feetOf(polylineLength(points), ftPerPt)

// ---- Camera cones
// Horizontal field of view by camera style (Hanwha's dome and bullet datasheets give about 99°).
const FOV: Partial<Record<DeviceStyle, number>> = { multisensor: 180, fisheye: 360, ptz: 60 }
export const defaultFov = (style: DeviceStyle | null | undefined): number => (style && FOV[style]) || 99
// The pin's own angle, else its catalogue item's, else its style's.
export const coneAngle = (pin: { fov_angle: number | null }, itemHfov: number | null | undefined, style: DeviceStyle | null | undefined) =>
  pin.fov_angle ?? itemHfov ?? defaultFov(style)
// Horizontal angle of a lens on a 1/2.8" sensor (5.6 mm wide), the usual security camera: 2.8 mm is about 90°.
export const lensToAngle = (mm: number): number | null => (mm > 0 ? roundToScale((2 * Math.atan(5.6 / (2 * mm)) * 180) / Math.PI, 1) : null)
// A typed lens sets the pin's angle only when its camera model has none: a model's datasheet angle (Hanwha's 3 mm at 99°)
// beats the sensor-size guess (86° for 3 mm).
export const lensPatch = (mm: number | null, modelHfov: number | null | undefined): MarkPatch =>
  mm === null ? { lens_mm: null } : modelHfov ? { lens_mm: mm } : { lens_mm: mm, fov_angle: lensToAngle(mm) }
// 50 ft on a scaled sheet, else an eighth of the page's diagonal: something to drag from.
export function defaultRange(ftPerPt: number | null | undefined, box: number[]): number {
  const diag = Math.hypot(box[2] - box[0], box[3] - box[1])
  return roundToScale(ftPerPt ? Math.min(50 / ftPerPt, diag) : diag / 8, 2)
}

const rad = (deg: number) => (deg * Math.PI) / 180
const f = (n: number) => String(roundToScale(n, 2))
const at = ([x, y]: Pt, deg: number, r: number): Pt => [x + r * Math.cos(rad(deg)), y + r * Math.sin(rad(deg))]
// The wedge in page space: direction in degrees counter-clockwise from +x, `angle` wide, `range` long. 360° is a disc.
export function wedgePath(o: Pt, dir: number, angle: number, range: number): string {
  const r = f(range)
  if (angle >= 360) return `M${f(o[0] - range)} ${f(o[1])} A${r} ${r} 0 1 1 ${f(o[0] + range)} ${f(o[1])} A${r} ${r} 0 1 1 ${f(o[0] - range)} ${f(o[1])} Z`
  const a = at(o, dir - angle / 2, range), b = at(o, dir + angle / 2, range)
  return `M${f(o[0])} ${f(o[1])} L${f(a[0])} ${f(a[1])} A${r} ${r} 0 ${angle > 180 ? 1 : 0} 1 ${f(b[0])} ${f(b[1])} Z`
}
export const coneTip = (o: Pt, dir: number, range: number): Pt => at(o, dir, range)
// The handle dragged to `p`: the cone points at it and reaches it.
export function coneFromHandle(o: Pt, p: Pt): { fov_dir: number; fov_range: number } {
  const deg = (Math.atan2(p[1] - o[1], p[0] - o[0]) * 180) / Math.PI
  return { fov_dir: roundToScale((deg + 360) % 360, 2), fov_range: roundToScale(Math.max(1, Math.hypot(p[0] - o[0], p[1] - o[1])), 2) }
}

// ---- Markup shapes (page space)
export function arrowPath(a: Pt, b: Pt): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), head = len * 0.25, dir = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
  const h1 = at(b, dir + 155, head), h2 = at(b, dir - 155, head)
  return `M${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])} M${f(h1[0])} ${f(h1[1])} L${f(b[0])} ${f(b[1])} L${f(h2[0])} ${f(h2[1])}`
}

// A revision cloud: the box from two corners, its edges a run of half-circle bumps outward. Walked counter-clockwise
// (y up), so sweep 1 bulges out.
export function cloudPath(p: Pt, q: Pt): string {
  const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1])
  const bump = Math.max(Math.min(x1 - x0, y1 - y0) / 4, 1)
  const corners: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
  let d = `M${f(x0)} ${f(y0)}`
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1], [bx, by] = corners[i], n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / bump))
    const r = f(Math.hypot(bx - ax, by - ay) / n / 2)
    for (let k = 1; k <= n; k++) d += ` A${r} ${r} 0 0 1 ${f(ax + ((bx - ax) * k) / n)} ${f(ay + ((by - ay) * k) / n)}`
  }
  return `${d} Z`
}

// Freehand points at least `step` apart (the last always kept), then at most 2000 (the database's limit).
export function thinPoints(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = []
  for (const p of pts) if (!out.length || Math.hypot(p[0] - out.at(-1)![0], p[1] - out.at(-1)![1]) >= step) out.push(p)
  const last = pts.at(-1)
  if (last && out.at(-1) !== last) out.push(last)
  if (out.length <= 2000) return out
  const k = (out.length - 1) / 1999
  return Array.from({ length: 2000 }, (_, i) => out[Math.round(i * k)])
}

// Device pins: CAM-01, RDR-01… by type in the order dropped. Not stored, so deleting one renumbers the later ones.
export function deviceCodes(marks: Pick<WalkMark, 'id' | 'kind' | 'device_type' | 'created_at'>[]): Map<string, string> {
  const codes = new Map<string, string>(), used: string[] = []
  for (const m of [...marks].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    if (m.kind !== 'device') continue
    const code = nextLabel(m.device_type as DeviceType | null, used)
    used.push(code)
    codes.set(m.id, code)
  }
  return codes
}

// ---- A photo of a print, drawn as a one-page sheet. A page unit is 3 photo pixels, so importPlan's top level (3 px per
// unit) is the photo's own resolution.
export const imageGeom = (w: number, h: number): PageGeom => ({ view: [0, 0, w / 3, h / 3], rotate: 0, userUnit: 1 })
export function imagePage(bitmap: ImageBitmap): PdfPage {
  const geom = imageGeom(bitmap.width, bitmap.height)
  return {
    geom,
    render(canvas, o) {
      canvas.getContext('2d')!.drawImage(bitmap, -o.x, -o.y, geom.view[2] * o.scale, geom.view[3] * o.scale)
      return { done: Promise.resolve(), cancel() {} }
    },
    release: () => bitmap.close(),
  }
}
