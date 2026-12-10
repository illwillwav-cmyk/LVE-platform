import Papa from 'papaparse'
import type { ItemRow } from '@/lib/library'
import { parseNumber, parseUnitCostToCents } from '@/lib/money'

export const ITEM_CSV_COLUMNS = ['id', 'name', 'category', 'manufacturer', 'part_number', 'unit', 'measure',
  'unit_cost', 'labour_hours_per_unit', 'labour_class', 'description', 'active'] as const
// The type, capacity, vendor and box size columns are not in the file, so the import never sends them: an existing item keeps what is
// saved now (not what this tab cached), and a new one gets the database defaults (no type, unconfirmed, no numbers).
const NOT_IN_CSV = ['device_type', 'device_type_confirmed', 'device_style', 'cable_kind', 'ports', 'poe_watts', 'poe_draw_w', 'channels',
  'outputs', 'amps', 'doors', 'includes_storage', 'self_powered', 'supplier_id', 'package_feet', 'warranty_months', 'hardware_kit',
  'price_check_days', 'cost_updated_at', 'msrp_cents', 'hfov_deg'] as const
export type ItemUpsert = Omit<ItemRow, 'created_at' | 'jobber_id' | (typeof NOT_IN_CSV)[number]>
type ClassRef = { id: string; name: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BOOLS: Record<string, boolean> = { true: true, yes: true, y: true, '1': true, false: false, no: false, n: false, '0': false }

export function itemsToCsv(items: ItemRow[], labourClasses: ClassRef[]): string {
  const names = new Map(labourClasses.map((c) => [c.id, c.name]))
  const rows = items.map((i) => [
    i.id, i.name, i.category, i.manufacturer, i.part_number, i.unit, i.measure,
    // plain dollars, no $ or grouping, so Excel keeps it a number; 4-decimal cents give at most 6 decimals
    Number((i.unit_cost_cents / 100).toFixed(6)),
    i.labour_hours_per_unit,
    i.labour_class_id ? (names.get(i.labour_class_id) ?? '') : '',
    i.description, i.is_active,
  ])
  // shortcut: no formula-injection escaping (it would corrupt negative numbers); fine for a trusted internal price list.
  return Papa.unparse({ fields: [...ITEM_CSV_COLUMNS], data: rows }, { newline: '\r\n' })
}

export function parseItemsCsv(text: string, labourClasses: ClassRef[], existing: ItemRow[]) {
  const errors: { row: number; message: string }[] = []
  const rows: ItemUpsert[] = []
  // No skipEmptyLines (R5): index i is always spreadsheet row i + 1, so blank lines cannot shift error numbers.
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { header: false })
  const lines = parsed.data

  const headers = (lines[0] ?? []).map((h) => h.trim().toLowerCase())
  if (!headers.includes('name')) return { rows, errors: [{ row: 1, message: 'The file needs a "name" column' }] }
  const dup = headers.find((h, i) => h && headers.indexOf(h) !== i)
  if (dup) return { rows, errors: [{ row: 1, message: `Column "${dup}" appears twice` }] }
  for (const e of parsed.errors) if (e.type === 'Quotes') errors.push({ row: (e.row ?? 0) + 1, message: e.message })

  const byId = new Map(existing.map((e) => [e.id.toLowerCase(), e]))
  const classByName = new Map(labourClasses.map((c) => [c.name.trim().toLowerCase(), c.id]))
  const seen = new Set<string>()
  const has = (col: string) => headers.includes(col)

  lines.slice(1).forEach((cells, k) => {
    const row = k + 2
    if (cells.every((c) => !c.trim())) return
    const get = (col: string) => (cells[headers.indexOf(col)] ?? '').trim()
    const bad: string[] = []

    if (cells.slice(headers.length).some((c) => c.trim())) bad.push('has more cells than the header has columns')
    let id = has('id') ? get('id').toLowerCase() : ''
    if (id && !UUID.test(id)) bad.push(`id "${get('id')}" is not a uuid`)
    else if (id && seen.has(id)) bad.push(`id ${id} appears twice in the file`)
    if (id) seen.add(id)
    id ||= crypto.randomUUID()
    const cur = byId.get(id)
    // Every row in one upsert must carry the same keys, or PostgREST sends NULL for a missing NOT NULL column.
    const item = (cur ? { ...cur } : { id, name: '', description: '', category: '', manufacturer: '', part_number: '', unit: 'ea',
      measure: 'count', unit_cost_cents: 0, labour_hours_per_unit: 0, labour_class_id: null, is_active: true }) as ItemUpsert & Partial<ItemRow>
    delete item.created_at // the database owns these two; leaving them out keeps them on update
    delete item.jobber_id
    for (const k of NOT_IN_CSV) delete item[k]
    item.id = id

    const setText = (col: 'name' | 'category' | 'manufacturer' | 'part_number' | 'description', def = '') => {
      if (has(col)) item[col] = get(col) || def
    }
    for (const col of ['name', 'category', 'manufacturer', 'part_number', 'description'] as const) setText(col)
    if (has('unit')) item.unit = get('unit') || 'ea'
    if (!item.name) bad.push('name is required')

    if (has('measure')) {
      const m = get('measure').toLowerCase() || 'count'
      if (m === 'count' || m === 'length') item.measure = m
      else bad.push(`measure "${get('measure')}" must be count or length`)
    }
    if (has('unit_cost')) {
      const c = get('unit_cost') ? parseUnitCostToCents(get('unit_cost')) : 0
      if (c === null) bad.push(`unit_cost "${get('unit_cost')}" is not a number`)
      else item.unit_cost_cents = c
    }
    if (has('labour_hours_per_unit')) {
      const h = get('labour_hours_per_unit')
      const n = parseNumber(h)
      if (!h) item.labour_hours_per_unit = 0
      else if (n !== null && n >= 0) item.labour_hours_per_unit = n
      else bad.push(`labour_hours_per_unit "${h}" is not a number`)
    }
    if (has('labour_class')) {
      const name = get('labour_class')
      const cid = name ? classByName.get(name.toLowerCase()) : null
      if (cid === undefined) bad.push(`labour_class "${name}" is not a labor class`)
      else item.labour_class_id = cid
    }
    if (has('active')) {
      const a = get('active') ? BOOLS[get('active').toLowerCase()] : true
      if (a === undefined) bad.push(`active "${get('active')}" must be true or false`)
      else item.is_active = a
    }

    if (bad.length) errors.push({ row, message: bad.join('; ') })
    else rows.push(item)
  })
  return { rows, errors: errors.sort((a, b) => a.row - b.row) }
}
