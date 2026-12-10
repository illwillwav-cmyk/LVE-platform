// What is stored for a sheet at import, and which of it a view needs. Pure.
import { imageMatrix, screenSize, type PageGeom, type Rotation, type View } from './geometry'

export const TILE = 1024, REGION = 4096, OVERVIEW_MAX_SIDE = 2048, THUMB_MAX_SIDE = 320, TOP_SCALE = 3, MAX_LEVEL_PIXELS = 100_000_000, MAX_DPR = 2

export interface Level { scale: number; width: number; height: number }   // scale = image px per page unit; width, height = the whole page at that scale
export interface SheetImages { tile: number; levels: Level[]; prefix?: string }   // takeoff_sheets.images. levels[0] = the overview, one image; the rest are cut into tiles
// prefix: where the tiles are when not under the sheet's own estimate (a converted walk's print: walks/<walk>)
export interface Tile { col: number; row: number; x: number; y: number; w: number; h: number }   // px within its level

export function geomOf(s: { page_box: number[]; page_rotate: number; user_unit: number }): PageGeom {
  return { view: s.page_box.map(Number) as PageGeom['view'], rotate: s.page_rotate as Rotation, userUnit: Number(s.user_unit) }
}

export function importPlan(g: PageGeom): SheetImages {
  const { width: W, height: H } = screenSize(g, { zoom: 1, rotation: 0 })   // at the page's own rotation
  const top = Math.min(TOP_SCALE, Math.sqrt(MAX_LEVEL_PIXELS / (W * H)))
  const overview = Math.min(OVERVIEW_MAX_SIDE / Math.max(W, H), top)
  const level = (scale: number): Level => ({ scale, width: Math.ceil(W * scale - 1e-6), height: Math.ceil(H * scale - 1e-6) })
  return { tile: TILE, levels: [overview, ...[top / 2, top].filter((s) => s > overview)].map(level) }
}

export function tilesOf(level: Level, tile: number): Tile[] {
  const cols = Math.ceil(level.width / tile), rows = Math.ceil(level.height / tile), per = Math.max(1, Math.floor(REGION / tile))
  const out: Tile[] = []
  for (let r0 = 0; r0 < rows; r0 += per) for (let c0 = 0; c0 < cols; c0 += per)
    for (let row = r0; row < Math.min(rows, r0 + per); row++) for (let col = c0; col < Math.min(cols, c0 + per); col++) {
      const x = col * tile, y = row * tile
      out.push({ col, row, x, y, w: Math.min(tile, level.width - x), h: Math.min(tile, level.height - y) })
    }
  return out
}

export function pickLevel(images: SheetImages, zoom: number, deviceDpr: number): number {
  const need = zoom * Math.min(deviceDpr, MAX_DPR), { levels } = images
  if (need <= levels[0].scale) return 0
  const i = levels.findIndex((l, n) => n > 0 && l.scale >= need)
  return i === -1 ? levels.length - 1 : i
}

export function visibleTiles(g: PageGeom, v: View, level: Level, tile: number, boxW: number, boxH: number): Tile[] {
  const [a, b, c, d, e, f] = imageMatrix(g, v, level.scale)
  return tilesOf(level, tile).filter((t) => {
    // Quarter turns only, so the corners' bounding box is the tile's exact screen rectangle.
    const xs = [t.x, t.x + t.w].flatMap((x) => [t.y, t.y + t.h].map((y) => [a * x + c * y + e, b * x + d * y + f]))
    return Math.min(...xs.map((p) => p[0])) < boxW && Math.max(...xs.map((p) => p[0])) > 0
      && Math.min(...xs.map((p) => p[1])) < boxH && Math.max(...xs.map((p) => p[1])) > 0
  })
}
