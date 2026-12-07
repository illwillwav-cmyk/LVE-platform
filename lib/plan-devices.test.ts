import { describe, expect, it } from 'vitest'
import { orderDeviceMarks, planDeviceLabels } from '@/lib/plan-devices'

type Mark = Parameters<typeof planDeviceLabels>[0][number]
const mark = (mark_id: string, job_sheet_id: string, x: number, y: number, extra: Partial<Mark> = {}): Mark =>
  ({ mark_id, job_sheet_id, x, y, device_type: 'camera', slot_label: null, ...extra })
const rank = new Map([['s1', 0], ['s2', 1]])

describe('orderDeviceMarks', () => {
  it('sorts by sheet, then top to bottom (y up), then left to right, without touching its input', () => {
    const marks = [{ id: 'b2', sheetRank: 1, x: 0, y: 900 }, { id: 'low', sheetRank: 0, x: 5, y: 10 }, { id: 'right', sheetRank: 0, x: 50, y: 500 }, { id: 'left', sheetRank: 0, x: 1, y: 500 }]
    expect(orderDeviceMarks(marks).map((m) => m.id)).toEqual(['left', 'right', 'low', 'b2'])
    expect(marks[0].id).toBe('b2')
  })
})

describe('planDeviceLabels', () => {
  it('keeps a slot label', () => {
    const labels = planDeviceLabels([mark('a', 's1', 0, 0, { slot_label: 'CAM-07' })], rank, ['CAM-07'])
    expect(labels.get('a')).toBe('CAM-07')
  })
  it('numbers unlinked marks by sheet, top down, then left to right', () => {
    const labels = planDeviceLabels([mark('s2top', 's2', 0, 999), mark('low', 's1', 0, 10), mark('right', 's1', 80, 500), mark('left', 's1', 20, 500.3)], rank, [])
    expect(['left', 'right', 'low', 's2top'].map((id) => labels.get(id))).toEqual(['CAM-01', 'CAM-02', 'CAM-03', 'CAM-04'])
  })
  it('skips labels already used by slots and device pins, per type', () => {
    const labels = planDeviceLabels([mark('a', 's1', 0, 9), mark('r', 's1', 0, 5, { device_type: 'card_reader' }), mark('b', 's1', 0, 1, { slot_label: 'CAM-02' })],
      rank, ['CAM-02', 'CAM-25', 'RDR-01'])
    expect(Object.fromEntries(labels)).toEqual({ a: 'CAM-26', r: 'RDR-02', b: 'CAM-02' })
  })
})
