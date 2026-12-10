// Job walk photo markup (design 2026-12-03): the marks drawn on a walk photo, stored as fractions (0–1) of the photo's
// width and height so they redraw at any size. Crew-safe: no money.
import { cloudPath } from '@/lib/walk-prints'
import type { Pt } from '@/lib/takeoff/geometry'

export type Tool = 'arrow' | 'box' | 'circle' | 'cloud' | 'pen' | 'text'
export type Point = [number, number]
export type Mark = { kind: Tool; color: string; thick: boolean; points: Point[]; text?: string }

export const MARK_COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#111827'] as const
export const MAX_MARKS = 200
const MAX_PEN_POINTS = 2000
export const MAX_TEXT = 80
const TOOLS: Tool[] = ['arrow', 'box', 'circle', 'cloud', 'pen', 'text']

const isPoint = (p: unknown): p is Point =>
  Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)

/** The marks in a stored value; anything malformed is dropped rather than failing the photo. */
export function parseMarkup(value: unknown): Mark[] {
  if (!Array.isArray(value)) return []
  const marks: Mark[] = []
  for (const m of value) {
    if (!m || typeof m !== 'object') continue
    const { kind, color, thick, points, text } = m as Record<string, unknown>
    if (!TOOLS.includes(kind as Tool) || !(MARK_COLORS as readonly string[]).includes(color as string)) continue
    if (!Array.isArray(points) || !points.every(isPoint)) continue
    const n = points.length
    if (kind === 'pen' ? n < 2 || n > MAX_PEN_POINTS : kind === 'text' ? n !== 1 : n !== 2) continue
    const words = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : ''
    if (kind === 'text' && !words) continue
    marks.push({ kind: kind as Tool, color: color as string, thick: thick === true, points: points as Point[], ...(kind === 'text' ? { text: words } : {}) })
    if (marks.length === MAX_MARKS) break
  }
  return marks
}

/** Line width and text size in pixels for a photo drawn w × h. */
export const lineWidth = (m: Mark, w: number, h: number) => Math.max(2, (m.thick ? 0.012 : 0.006) * Math.max(w, h))
export const fontSize = (m: Mark, w: number, h: number) => Math.max(12, (m.thick ? 0.06 : 0.04) * Math.max(w, h))

/** Draws the marks over a photo already drawn at w × h on the context. */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], w: number, h: number): void {
  for (const m of marks) {
    const pts = m.points.map(([x, y]) => [x * w, y * h] as const)
    const lw = lineWidth(m, w, h)
    ctx.save()
    ctx.strokeStyle = m.color
    ctx.fillStyle = m.color
    ctx.lineWidth = lw
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    if (m.kind === 'text') {
      const size = fontSize(m, w, h)
      ctx.font = `bold ${size}px sans-serif`
      ctx.textBaseline = 'top'
      ctx.lineWidth = size / 6
      ctx.strokeStyle = m.color === '#111827' ? '#ffffff' : '#111827'   // an outline keeps the words readable on any photo
      ctx.strokeText(m.text ?? '', pts[0][0], pts[0][1])
      ctx.fillText(m.text ?? '', pts[0][0], pts[0][1])
    } else if (m.kind === 'box') {
      ctx.strokeRect(pts[0][0], pts[0][1], pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
    } else if (m.kind === 'cloud') {
      ctx.stroke(new Path2D(cloudPath(pts[0] as Pt, pts[1] as Pt)))
    } else if (m.kind === 'circle') {
      const [[x1, y1], [x2, y2]] = pts
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      if (m.kind === 'arrow') {
        const [[x1, y1], [x2, y2]] = pts
        const angle = Math.atan2(y2 - y1, x2 - x1)
        const head = Math.max(lw * 4, 0.03 * Math.max(w, h))
        for (const turn of [Math.PI * 0.85, -Math.PI * 0.85]) {
          ctx.moveTo(x2, y2)
          ctx.lineTo(x2 + head * Math.cos(angle + turn), y2 + head * Math.sin(angle + turn))
        }
      }
      ctx.stroke()
    }
    ctx.restore()
  }
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** The top-most mark within a finger's reach of (x, y) (fractions) on a photo drawn w × h, else -1. */
export function hitMark(marks: Mark[], x: number, y: number, w: number, h: number): number {
  const px = x * w, py = y * h
  const reach = 0.03 * Math.max(w, h)
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]
    const pts = m.points.map(([a, b]) => [a * w, b * h] as const)
    const slack = reach + lineWidth(m, w, h) / 2
    let d: number
    if (m.kind === 'text') {
      const size = fontSize(m, w, h)
      const [tx, ty] = pts[0]
      const inside = px >= tx - reach && px <= tx + (m.text ?? '').length * size * 0.6 + reach && py >= ty - reach && py <= ty + size + reach
      d = inside ? 0 : Infinity
    } else if (m.kind === 'box' || m.kind === 'cloud') {   // a cloud is hit along its box
      const [[x1, y1], [x2, y2]] = pts
      d = Math.min(segDist(px, py, x1, y1, x2, y1), segDist(px, py, x2, y1, x2, y2), segDist(px, py, x2, y2, x1, y2), segDist(px, py, x1, y2, x1, y1))
    } else if (m.kind === 'circle') {
      const [[x1, y1], [x2, y2]] = pts
      const rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2
      if (!rx || !ry) d = segDist(px, py, x1, y1, x2, y2)
      else d = Math.abs(Math.hypot((px - (x1 + x2) / 2) / rx, (py - (y1 + y2) / 2) / ry) - 1) * Math.min(rx, ry)
    } else {
      d = Infinity
      for (let j = 1; j < pts.length; j++) d = Math.min(d, segDist(px, py, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]))
    }
    if (d <= slack) return i
  }
  return -1
}

/** The mark moved by (dx, dy) in fractions, kept on the photo. */
export function moveMark(m: Mark, dx: number, dy: number): Mark {
  const xs = m.points.map((p) => p[0]), ys = m.points.map((p) => p[1])
  const cx = Math.max(-Math.min(...xs), Math.min(1 - Math.max(...xs), dx))
  const cy = Math.max(-Math.min(...ys), Math.min(1 - Math.max(...ys), dy))
  return { ...m, points: m.points.map(([x, y]) => [x + cx, y + cy] as Point) }
}
