// The only code that converts between PDF page space and the screen. Pure; imports nothing.
// Page space is the PDF's own user space (y up), before any rotation. The screen transform is PDF.js's page viewport,
// written out, with R = (page's own /Rotate + the sheet's viewing turn) % 360.

export type Pt = [number, number]
export type Rotation = 0 | 90 | 180 | 270
export interface PageGeom { view: [number, number, number, number]; rotate: Rotation; userUnit: number }  // view = [x0, y0, x1, y1]
export interface View { zoom: number; panX: number; panY: number; rotation: Rotation }  // zoom = CSS px per page unit; rotation = the sheet's own extra turn
export type Matrix = [number, number, number, number, number, number]

export const MAX_ZOOM = 8

const turn = (g: PageGeom, rotation: Rotation) => (g.rotate + rotation) % 360
const round2 = (x: number) => Math.round(x * 100) / 100 + 0   // + 0 turns -0 into 0

// SVG/CSS matrix(a b c d e f): screen x = a x + c y + e, screen y = b x + d y + f.
export function viewMatrix(g: PageGeom, v: View): Matrix {
  const [x0, y0, x1, y1] = g.view, z = v.zoom
  switch (turn(g, v.rotation)) {
    case 90: return [0, z, z, 0, v.panX - z * y0, v.panY - z * x0]
    case 180: return [-z, 0, 0, z, v.panX + z * x1, v.panY - z * y0]
    case 270: return [0, -z, -z, 0, v.panX + z * y1, v.panY + z * x1]
    default: return [z, 0, 0, -z, v.panX - z * x0, v.panY + z * y1]
  }
}

export function pageToScreen([x, y]: Pt, g: PageGeom, v: View): Pt {
  const m = viewMatrix(g, v)
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

export function screenToPage([sx, sy]: Pt, g: PageGeom, v: View): Pt {
  const [x0, y0, x1, y1] = g.view
  const u = (sx - v.panX) / v.zoom, w = (sy - v.panY) / v.zoom
  switch (turn(g, v.rotation)) {
    case 90: return [round2(x0 + w), round2(y0 + u)]
    case 180: return [round2(x1 - u), round2(y0 + w)]
    case 270: return [round2(x1 - w), round2(y1 - u)]
    default: return [round2(x0 + u), round2(y1 - w)]
  }
}

export function screenSize(g: PageGeom, v: Pick<View, 'zoom' | 'rotation'>): { width: number; height: number } {
  const w = (g.view[2] - g.view[0]) * v.zoom, h = (g.view[3] - g.view[1]) * v.zoom
  return turn(g, v.rotation) % 180 === 0 ? { width: w, height: h } : { width: h, height: w }
}

export function insidePage([x, y]: Pt, g: PageGeom): boolean {
  return x >= g.view[0] && x <= g.view[2] && y >= g.view[1] && y <= g.view[3]
}

export function fitView(g: PageGeom, rotation: Rotation, boxW: number, boxH: number, margin = 16): View {
  const one = screenSize(g, { zoom: 1, rotation })
  const zoom = Math.min((boxW - 2 * margin) / one.width, (boxH - 2 * margin) / one.height)
  return { zoom, panX: (boxW - one.width * zoom) / 2, panY: (boxH - one.height * zoom) / 2, rotation }
}

export function zoomAt(v: View, [cx, cy]: Pt, factor: number, min: number, max: number): View {
  const zoom = Math.min(max, Math.max(min, v.zoom * factor)), k = zoom / v.zoom
  return { ...v, zoom, panX: cx - (cx - v.panX) * k, panY: cy - (cy - v.panY) * k }
}

// Two fingers moved from (a0, b0) to (a1, b1): zoom by how far apart they are now about where they started, then follow
// their midpoint. The page point under the starting midpoint ends under the new one.
export function pinchView(v: View, a0: Pt, b0: Pt, a1: Pt, b1: Pt, min: number, max: number): View {
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]), d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1])
  const m0: Pt = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2], m1: Pt = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2]
  const z = zoomAt(v, m0, d0 > 0 ? d1 / d0 : 1, min, max)
  return { ...z, panX: z.panX + m1[0] - m0[0], panY: z.panY + m1[1] - m0[1] }
}

// The stored image is the page at its own rotation, `scale` px per page unit, origin top left: that is
// viewMatrix(g, { zoom: scale, pan 0, rotation 0 }). Undo it, then apply the view.
export function imageMatrix(g: PageGeom, v: View, scale: number): Matrix {
  const [a, b, c, d, e, f] = viewMatrix(g, { zoom: scale, panX: 0, panY: 0, rotation: 0 })
  const det = a * d - b * c
  const inv: Matrix = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
  const m = viewMatrix(g, v)
  return [
    m[0] * inv[0] + m[2] * inv[1], m[1] * inv[0] + m[3] * inv[1],
    m[0] * inv[2] + m[2] * inv[3], m[1] * inv[2] + m[3] * inv[3],
    m[0] * inv[4] + m[2] * inv[5] + m[4], m[1] * inv[4] + m[3] * inv[5] + m[5],
  ]
}
