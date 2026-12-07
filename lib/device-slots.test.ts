import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { loadSlotsFromPrints, SLOTS_LOCKED, slotsFromTakeoff } from '@/lib/device-slots'

type Input = Parameters<typeof slotsFromTakeoff>[0]
const line = (id: string, extra: Partial<Input['lines'][number]> = {}): Input['lines'][number] =>
  ({ id, section_id: 'base', item_id: null, device_type: 'camera', measure: 'count', description: 'Dome camera', ...extra })
const mark = (id: string, line_id: string, sheet_id: string, x: number, y: number) => ({ id, line_id, sheet_id, points: [[x, y]] })
const sheets: Input['sheets'] = [
  { id: 'e202', name: ' E-202 Level 2 ', page_no: 2, drawing_created_at: '2026-11-01T10:00:00Z' },
  { id: 'e201', name: 'E-201 Level 1', page_no: 1, drawing_created_at: '2026-11-01T10:00:00Z' },
]
const input = (extra: Partial<Input> = {}): Input => ({
  marks: [mark('a', 'cam', 'e202', 100, 500), mark('b', 'cam', 'e201', 300, 200), mark('c', 'cam', 'e201', 50, 700)],
  lines: [line('cam')], itemTypes: new Map(), sheets, acceptedSectionIds: new Set(['base']), materials: [], siteLabels: [], ...extra,
})

describe('slotsFromTakeoff', () => {
  it('numbers a camera line across two sheets in sheet order, then top to bottom, with the sheet names', () => {
    expect(slotsFromTakeoff(input()).map((s) => [s.label, s.location, s.sort_order, s.takeoff_mark_id])).toEqual([
      ['CAM-01', 'E-201 Level 1', 0, 'c'], ['CAM-02', 'E-201 Level 1', 1, 'b'], ['CAM-03', 'E-202 Level 2', 2, 'a'],
    ])
  })
  it('orders a sheet top to bottom (page space is y up), then a row left to right', () => {
    const lines = [line('cam'), line('rdr', { device_type: 'card_reader', description: 'Reader' })]
    const top = slotsFromTakeoff(input({ lines, marks: [mark('low', 'cam', 'e201', 100, 200), mark('high', 'rdr', 'e201', 400, 700)] }))
    expect(top.map((s) => s.label)).toEqual(['RDR-01', 'CAM-01'])
    const row = slotsFromTakeoff(input({ lines, marks: [mark('right', 'cam', 'e201', 400, 300), mark('left', 'rdr', 'e201', 100, 300.2)] }))
    expect(row.map((s) => s.label)).toEqual(['RDR-01', 'CAM-01'])
  })
  it('starts after the highest label already at the site', () =>
    expect(slotsFromTakeoff(input({ siteLabels: ['CAM-04', 'SW-01'] })).map((s) => s.label)).toEqual(['CAM-05', 'CAM-06', 'CAM-07']))
  it('skips a length line, a door contact line, an unaccepted alternate and a run with more than one point', () => {
    const lines = [line('cable', { measure: 'length', device_type: 'cable' }), line('contact', { device_type: 'door_contact' }), line('alt', { section_id: 'alternate' }), line('cam')]
    const marks = [mark('1', 'cable', 'e201', 1, 1), mark('2', 'contact', 'e201', 1, 1), mark('3', 'alt', 'e201', 1, 1), { id: '4', line_id: 'cam', sheet_id: 'e201', points: [[1, 1], [2, 2]] }]
    expect(slotsFromTakeoff(input({ lines, marks }))).toEqual([])
  })
  it('counts a line typed only through its item', () => {
    const lines = [line('rdr', { device_type: null, item_id: 'item-rdr', description: 'Reader' })]
    const out = slotsFromTakeoff(input({ lines, marks: [mark('1', 'rdr', 'e201', 1, 1)], itemTypes: new Map([['item-rdr', 'card_reader']]) }))
    expect(out.map((s) => [s.device_type, s.label])).toEqual([['card_reader', 'RDR-01']])
  })
  it('links the material row by item, else by description, else none', () => {
    const materials = [
      { id: 'm-desc', item_id: null, device_type: 'camera' as const, description: 'Dome camera', sort_order: 1, section_id: 'base' },
      { id: 'm-item', item_id: 'item-cam', device_type: 'camera' as const, description: 'Something else', sort_order: 2, section_id: 'base' },
    ]
    const one = (l: Input['lines'][number], m = materials) => slotsFromTakeoff(input({ lines: [l], materials: m, marks: [mark('1', l.id, 'e201', 1, 1)] }))[0].job_material_id
    expect(one(line('cam', { item_id: 'item-cam' }))).toBe('m-item')
    expect(one(line('cam'))).toBe('m-desc')
    expect(one(line('cam', { description: 'Bullet camera' }))).toBeNull()
  })
  it('links each section\'s markers to that section\'s material row: 4 + 6 of one camera item give 10, each to its own row', () => {
    const cam = { item_id: 'item-cam', device_type: 'camera' as const, description: 'Dome camera' }
    const materials = [
      { id: 'm-a', ...cam, sort_order: 1, section_id: 'sec-a' },
      { id: 'm-b', ...cam, sort_order: 2, section_id: 'sec-b' },
    ]
    const lines = [line('la', { section_id: 'sec-a', item_id: 'item-cam' }), line('lb', { section_id: 'sec-b', item_id: 'item-cam' })]
    const marks = [
      ...Array.from({ length: 4 }, (_, i) => mark(`a${i}`, 'la', 'e201', 10 * i, 100)),
      ...Array.from({ length: 6 }, (_, i) => mark(`b${i}`, 'lb', 'e202', 10 * i, 100)),
    ]
    const out = slotsFromTakeoff(input({ lines, marks, materials, acceptedSectionIds: new Set(['sec-a', 'sec-b']) }))
    expect(out).toHaveLength(10)
    expect(out.filter((s) => s.job_material_id === 'm-a')).toHaveLength(4)
    expect(out.filter((s) => s.job_material_id === 'm-b')).toHaveLength(6)
  })
  it('falls back to another section\'s row when the marker\'s section has none', () => {
    const materials = [{ id: 'm-other', item_id: null, device_type: 'camera' as const, description: 'Dome camera', sort_order: 1, section_id: 'other' }]
    expect(slotsFromTakeoff(input({ materials }))[0].job_material_id).toBe('m-other')
  })
  it('names a nameless sheet by its page', () => {
    const out = slotsFromTakeoff(input({ sheets: [{ id: 'p2', name: '  ', page_no: 2, drawing_created_at: '2026-11-01' }], marks: [mark('1', 'cam', 'p2', 1, 1)] }))
    expect(out[0].location).toBe('Sheet 2')
  })
})

describe('loadSlotsFromPrints', () => {
  it('refuses once an active device is recorded on the job against a slot or a material line, and touches no slot', async () => {
    const filters: string[] = []
    let touched = false
    const chain = {
      eq: (c: string, v: string) => { filters.push(`${c}=${v}`); return chain },
      or: async (f: string) => { filters.push(`or(${f})`); return { count: 1, error: null } },
    }
    const db = {
      from: (t: string) => {
        if (t !== 'devices') touched = true
        return { select: () => chain }
      },
    } as unknown as SupabaseClient<Database>
    await expect(loadSlotsFromPrints(db, { id: 'j1', estimate_id: 'e1', baseline_version_id: 'v1', property_id: 'p1' })).rejects.toThrow(SLOTS_LOCKED)
    expect(filters).toEqual(['job_id=j1', 'status=active', 'or(slot_id.not.is.null,job_material_id.not.is.null)'])
    expect(touched).toBe(false)
  })
})
