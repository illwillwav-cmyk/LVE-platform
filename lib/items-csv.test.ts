import { describe, expect, it } from 'vitest'
import type { ItemRow } from '@/lib/library'
import { itemsToCsv, parseItemsCsv } from './items-csv'

const classes = [
  { id: 'c-tech', name: 'Technician' },
  { id: 'c-lead', name: 'Lead' },
]
const base = { created_at: '2026-01-01T00:00:00Z', jobber_id: null, description: '', manufacturer: '', part_number: '', unit: 'ea', is_active: true,
  device_type: null, device_style: null, device_type_confirmed: false, cable_kind: null, ports: null, poe_watts: null, poe_draw_w: null, channels: null,
  outputs: null, amps: null, doors: null, includes_storage: null, self_powered: null, supplier_id: null, package_feet: null, warranty_months: null, hardware_kit: false, price_check_days: null, cost_updated_at: '2026-01-01T00:00:00Z', msrp_cents: null, hfov_deg: null }
const items: ItemRow[] = [
  { ...base, id: '11111111-1111-4111-8111-111111111111', name: 'Dome camera', category: 'CCTV', measure: 'count', unit_cost_cents: 12000, labour_hours_per_unit: 1.5, labour_class_id: null, manufacturer: 'Acme, Inc', description: 'Line one\nline "two"' },
  { ...base, id: '22222222-2222-4222-8222-222222222222', name: 'Cat6 plenum', category: 'Cable', unit: 'ft', measure: 'length', unit_cost_cents: 18.5, labour_hours_per_unit: 0.01, labour_class_id: 'c-tech', is_active: false },
]

describe('parseItemsCsv', () => {
  it('round-trips its own export without changing or duplicating anything', () => {
    const out = parseItemsCsv(itemsToCsv(items, classes), classes, items)
    expect(out.errors).toEqual([])
    expect(out.rows.map((r) => r.id)).toEqual(items.map((i) => i.id))
    expect(out.rows[1]).toMatchObject({ name: 'Cat6 plenum', unit_cost_cents: 18.5, measure: 'length', labour_class_id: 'c-tech', is_active: false })
    expect(out.rows[0]).toMatchObject({ manufacturer: 'Acme, Inc', description: 'Line one\nline "two"' })
  })

  it("keeps an existing item's other fields when the file leaves those columns out", () => {
    const out = parseItemsCsv(`id,name,unit_cost\n${items[0].id},Dome camera v2,200\n`, classes, items)
    expect(out.errors).toEqual([])
    expect(out.rows[0]).toMatchObject({ id: items[0].id, name: 'Dome camera v2', unit_cost_cents: 20000, labour_hours_per_unit: 1.5, category: 'CCTV' })
  })

  it('gives a new row the same columns as an updated one, so one upsert can carry both', () => {
    const out = parseItemsCsv(`id,name\n${items[0].id},Dome camera\n,New thing\n`, classes, items)
    expect(out.errors).toEqual([])
    expect(Object.keys(out.rows[1]).sort()).toEqual(Object.keys(out.rows[0]).sort())
    // No type or capacity key on any row: the upsert leaves them as saved, and a new item gets the defaults.
    for (const row of out.rows) for (const k of ['device_type', 'device_type_confirmed', 'device_style', 'ports', 'poe_watts', 'supplier_id']) expect(row).not.toHaveProperty(k)
  })

  it('reads a file that has been through Excel', () => {
    const out = parseItemsCsv('﻿name,unit_cost,Labour_Class\r\nCamera,"$1,234.50",technician\r\n,,\r\n\r\n', classes, [])
    expect(out.errors).toEqual([])
    expect(out.rows).toHaveLength(1)
    expect(out.rows[0]).toMatchObject({ name: 'Camera', unit_cost_cents: 123450, labour_class_id: 'c-tech', unit: 'ea', measure: 'count' })
    expect(out.rows[0].id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('reads hours and costs typed with a leading dot, and refuses negative hours', () => {
    const out = parseItemsCsv('name,unit_cost,labour_hours_per_unit\nA,.185,.5\nB,1,-1\n', classes, [])
    expect(out.rows[0]).toMatchObject({ unit_cost_cents: 18.5, labour_hours_per_unit: 0.5 })
    expect(out.errors).toEqual([{ row: 3, message: expect.stringContaining('labour_hours_per_unit') }])
  })

  it('reports every bad row by spreadsheet row number', () => {
    const out = parseItemsCsv('name,unit_cost,labour_class,measure\nA,abc,,\n,5,,\nC,1,Nobody,\nD,1,,sideways\n', classes, [])
    expect(out.errors.map((e) => e.row)).toEqual([2, 3, 4, 5])
    expect(out.errors[0].message).toContain('unit_cost')
    expect(out.errors[1].message).toContain('name')
    expect(out.errors[2].message).toContain('Nobody')
    expect(out.errors[3].message).toContain('measure')
  })

  it('reports the true spreadsheet row after a blank line in the middle (R5)', () => {
    const out = parseItemsCsv('name,unit_cost\nA,1\n\n,,\nB,abc\n', classes, [])
    expect(out.errors).toEqual([{ row: 5, message: expect.stringContaining('unit_cost') }])
  })

  it('rejects a file with no name column', () =>
    expect(parseItemsCsv('title,cost\nA,1\n', classes, []).errors).toEqual([{ row: 1, message: expect.stringContaining('name') }]))

  it('rejects an id that is not a uuid', () => expect(parseItemsCsv('id,name\n42,A\n', classes, []).errors[0]).toMatchObject({ row: 2 }))

  it('rejects the same id twice in one file', () =>
    expect(parseItemsCsv(`id,name\n${items[0].id},A\n${items[0].id},B\n`, classes, items).errors).toEqual([{ row: 3, message: expect.stringContaining('twice') }]))
})
