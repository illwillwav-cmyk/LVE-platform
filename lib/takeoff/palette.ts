// The takeoff palette's rows and a per-line summary of marks. Pure.
import type { EstimateData, MarkRow } from '@/lib/estimate-data'
import { takeoffQuantity } from './quantity'

export interface PaletteRow { lineId: string; sectionId: string; sectionName: string; description: string; unit: string; measure: 'count' | 'length'
  style: number | null; total: number; onSheet: number; marksOnSheet: number; key: number | null }   // key 1..9 for the first nine rows shown

const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order

export function paletteRows(d: EstimateData, sheetId: string | null, filter: string): PaletteRow[] {
  const ftPerPt = Object.fromEntries(d.sheetStates.map((s) => [s.sheet_id, s.ft_per_pt]))
  const q = filter.trim().toLowerCase()
  let key = 0
  return [...d.sections].sort(bySort).flatMap((s) =>
    d.lines.filter((l) => l.section_id === s.id && l.description.toLowerCase().includes(q)).sort(bySort).map((l): PaletteRow => {
      const here = d.marks.filter((m) => m.line_id === l.id && m.sheet_id === sheetId)
      return {
        lineId: l.id, sectionId: s.id, sectionName: s.name, description: l.description, unit: l.unit, measure: l.measure,
        style: l.takeoff_style, total: l.quantity, onSheet: takeoffQuantity(l.measure, here, ftPerPt), marksOnSheet: here.length,
        key: key < 9 ? ++key : null,
      }
    }))
}

export function takeoffSummary(marks: MarkRow[]): Record<string, { marks: number; sheets: number }> {
  const sheets: Record<string, Set<string>> = {}, out: Record<string, { marks: number; sheets: number }> = {}
  for (const m of marks) {
    ;(sheets[m.line_id] ??= new Set()).add(m.sheet_id)
    out[m.line_id] = { marks: (out[m.line_id]?.marks ?? 0) + 1, sheets: sheets[m.line_id].size }
  }
  return out
}
