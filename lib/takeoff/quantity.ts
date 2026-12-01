// A line's takeoff quantity, computed the same way as private.takeoff_quantity in SQL. Pure.
import { roundToScale } from '@/lib/money'
import type { Pt } from './geometry'

export function polylineLength(points: Pt[]): number {
  let len = 0
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return len
}

// Count: the number of marks. Length: each run rounded to the hundredth of a foot, then added. A run on a sheet with no
// scale adds 0 here (the database refuses it instead).
export function takeoffQuantity(measure: 'count' | 'length', marks: { sheet_id: string; points: Pt[] }[],
  ftPerPt: Record<string, number | null | undefined>): number {
  if (measure === 'count') return marks.length
  return roundToScale(marks.reduce((sum, m) => sum + roundToScale(polylineLength(m.points) * (ftPerPt[m.sheet_id] ?? 0), 2), 0), 2)
}

// True: the line has a typed quantity (not 0 or 1) that its first mark would replace, so ask first.
export function replacesTypedQuantity(line: { quantity: number }, lineHasMarks: boolean): boolean {
  return !lineHasMarks && line.quantity !== 0 && line.quantity !== 1
}
