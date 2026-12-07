import { describe, expect, it } from 'vitest'
import type { EstimateData, MarkRow } from '@/lib/estimate-data'
import { at, line, withTakeoff } from '@/lib/estimate-fixture'
import type { Pt } from './geometry'
import { itemDevices, lineDevice, paletteRows, takeoffSummary } from './palette'

const mark = (id: string, line_id: string, sheet_id: string, points: Pt[]): MarkRow =>
  ({ id, created_at: at, version_id: 'v1', line_id, sheet_id, points })

describe('palette', () => {
  it('lists every line in estimate order with its total and what is on this sheet', () => {
    expect(paletteRows(withTakeoff, 'sh1', '').map((r) => [r.lineId, r.total, r.onSheet, r.key])).toEqual([['l1', 1, 1, 1], ['l2', 122.22, 122.22, 2], ['l3', 4, 0, 3]])
    expect(paletteRows(withTakeoff, 'sh2', '').map((r) => r.onSheet)).toEqual([0, 0, 0])
  })
  it('numbers only the rows the filter leaves', () => {
    const d: EstimateData = { ...withTakeoff, lines: withTakeoff.lines.map((l) => (l.id === 'l2' ? { ...l, description: 'Cat6 plenum' } : l)) }
    expect(paletteRows(d, 'sh1', 'cat6').map((r) => [r.lineId, r.key])).toEqual([['l2', 1]])
  })
  it('gives a number key to the first nine rows only', () => {
    const big: EstimateData = { ...withTakeoff, marks: [], lines: Array.from({ length: 11 }, (_, i) => line({ id: `b${i}`, section_id: 's1', sort_order: i })) }
    expect(paletteRows(big, null, '').map((r) => r.key)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, null, null])
  })
  it('summarises marks per line', () =>
    expect(takeoffSummary([...withTakeoff.marks, mark('m9', 'l1', 'sh2', [[1, 1]])])).toEqual({ l1: { marks: 2, sheets: 2 }, l2: { marks: 1, sheets: 1 } }))
  it('gives a line its own type and style, else its item\'s, keeping only a style that fits', () => {
    const items = itemDevices([{ id: 'i1', device_type: 'camera', device_style: 'dome' }])
    const l = { item_id: 'i1', device_type: null, device_style: null }
    expect(lineDevice(l, items)).toEqual({ deviceType: 'camera', deviceStyle: 'dome' })
    expect(lineDevice({ ...l, device_style: 'ptz' }, items)).toEqual({ deviceType: 'camera', deviceStyle: 'ptz' })
    expect(lineDevice({ ...l, device_type: 'wap' }, items)).toEqual({ deviceType: 'wap', deviceStyle: null })   // retyped: the item's style no longer fits
    expect(lineDevice({ item_id: null, device_type: null, device_style: null }, items)).toEqual({ deviceType: null, deviceStyle: null })
    expect(lineDevice({ ...l, device_type: 'other' }, items)).toEqual({ deviceType: null, deviceStyle: null })   // 'other' is untyped: keeps its shape
    expect(paletteRows(withTakeoff, 'sh1', '').every((r) => r.deviceType === null)).toBe(true)
  })
})
