import { describe, expect, it } from 'vitest'
import { applyEdit, type EstimateEdit, type MarkRow } from '@/lib/estimate-data'
import { at, withTakeoff } from '@/lib/estimate-fixture'
import { inverse, stillApplies } from './undo'

const m9: MarkRow = { id: 'm9', created_at: at, version_id: 'v1', line_id: 'l1', sheet_id: 'sh1', points: [[9, 9]] }

describe('undo of mark edits', () => {
  it('undoes a placed marker by deleting it', () => expect(inverse(withTakeoff, { type: 'mark.add', mark: m9 })).toEqual({ type: 'mark.delete', id: 'm9' }))
  it('undoes a delete by putting the same row back', () =>
    expect(inverse(withTakeoff, { type: 'mark.delete', id: 'm1' })).toEqual({ type: 'mark.add', mark: withTakeoff.marks[0] }))
  it('undoes a move with the old points', () =>
    expect(inverse(withTakeoff, { type: 'mark.update', id: 'm1', points: [[9, 9]] })).toEqual({ type: 'mark.update', id: 'm1', points: [[500, 500]] }))
  it('has no undo for scale, done ticks or a mark that is not there', () => {
    expect(inverse(withTakeoff, { type: 'sheet.scale', sheetId: 'sh1', ftPerPt: 1 })).toBeNull()
    expect(inverse(withTakeoff, { type: 'mark.delete', id: 'nope' })).toBeNull()
  })
  it('drops an undo entry whose mark is not there to delete or move', () => { // the edit it would undo failed to save, or someone else removed the mark
    expect(stillApplies(withTakeoff, { type: 'mark.delete', id: 'm1' }, { type: 'mark.add', mark: withTakeoff.marks[0] })).toBe(true)
    expect(stillApplies(withTakeoff, { type: 'mark.delete', id: 'm9' }, { type: 'mark.add', mark: m9 })).toBe(false)
    expect(stillApplies(withTakeoff, { type: 'mark.update', id: 'm9', points: [[1, 1]] }, { type: 'mark.update', id: 'm9', points: [[2, 2]] })).toBe(false)
  })
  it('drops the undo of a move that failed to save, or that someone else has moved on from', () => {
    const back: EstimateEdit = { type: 'mark.update', id: 'm1', points: [[400, 400]] }
    expect(stillApplies(withTakeoff, back, { type: 'mark.update', id: 'm1', points: [[500, 500]] })).toBe(true)   // the move is on screen
    expect(stillApplies(withTakeoff, back, { type: 'mark.update', id: 'm1', points: [[9, 9]] })).toBe(false)     // it snapped back, or was moved again
  })
  it('drops an undo entry that would put back a mark that is already there, or whose line is gone', () => {
    const del = { type: 'mark.delete', id: 'm1' } as const
    expect(stillApplies(withTakeoff, { type: 'mark.add', mark: withTakeoff.marks[0] }, del)).toBe(false)
    expect(stillApplies(withTakeoff, { type: 'mark.add', mark: m9 }, del)).toBe(true)
    expect(stillApplies(applyEdit(withTakeoff, { type: 'line.delete', id: m9.line_id }), { type: 'mark.add', mark: m9 }, del)).toBe(false)
  })
})
