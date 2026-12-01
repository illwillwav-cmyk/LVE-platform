// Undo of mark edits: the edit that reverses one, and whether it still makes sense to send. Pure.
import type { EstimateData, EstimateEdit } from '@/lib/estimate-data'

// d = the data before e. Only placing, moving and deleting marks can be undone.
export function inverse(d: EstimateData, e: EstimateEdit): EstimateEdit | null {
  if (e.type === 'mark.add') return { type: 'mark.delete', id: e.mark.id }
  if (e.type !== 'mark.update' && e.type !== 'mark.delete') return null
  const mark = d.marks.find((m) => m.id === e.id)
  if (!mark) return null
  return e.type === 'mark.delete' ? { type: 'mark.add', mark } : { type: 'mark.update', id: e.id, points: mark.points }
}

// d = the data on screen now, e = the undo, did = the edit it undoes. False: that edit failed to save or someone else
// changed the mark since; drop the entry.
export function stillApplies(d: EstimateData, e: EstimateEdit, did: EstimateEdit): boolean {
  switch (e.type) {
    case 'mark.delete':
      return d.marks.some((m) => m.id === e.id)
    case 'mark.update': {
      const m = d.marks.find((x) => x.id === e.id)
      return !!m && did.type === 'mark.update' && JSON.stringify(m.points) === JSON.stringify(did.points)
    }
    case 'mark.add':
      return !d.marks.some((m) => m.id === e.mark.id)
        && d.lines.some((l) => l.id === e.mark.line_id) && d.sheets.some((s) => s.id === e.mark.sheet_id)
    default:
      return false
  }
}
