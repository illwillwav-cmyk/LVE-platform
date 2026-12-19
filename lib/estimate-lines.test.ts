import { describe, expect, it } from 'vitest'
import { lineFromAssembly, lineFromItem } from './estimate-lines'
import type { AssemblyRow, ItemRow } from './library'

const item = (o: Partial<ItemRow> = {}) => ({
  id: 'i1', name: 'Camera', unit: 'ea', measure: 'count', unit_cost_cents: 10000, labour_hours_per_unit: 1.5,
  labour_class_id: 'tech', device_type: 'camera', cable_kind: null, ...o,
}) as ItemRow
const at = { versionId: 'v1', sectionId: 's1', sortOrder: 3, quantity: 4 }

describe('lineFromItem', () => {
  it('copies the item onto a new line', () => {
    const l = lineFromItem(item({ measure: 'length', unit: 'ft', device_type: 'cable', cable_kind: 'cat_copper' }), at, null)
    expect(l).toMatchObject({
      version_id: 'v1', section_id: 's1', sort_order: 3, quantity: 4, item_id: 'i1', assembly_id: null,
      description: 'Camera', unit: 'ft', measure: 'length', unit_cost_cents: 10000, labour_hours_per_unit: 1.5,
      labour_class_id: 'tech', device_type: 'cable', cable_kind: 'cat_copper',
    })
    expect(l.id).toMatch(/^[0-9a-f-]{36}$/)
  })
  it('uses the special cost when there is one', () => {
    expect(lineFromItem(item(), at, 7500).unit_cost_cents).toBe(7500)
    expect(lineFromItem(item(), at, 0).unit_cost_cents).toBe(0)
  })
})

describe('lineFromAssembly', () => {
  const ai = (id: string, sort_order: number, quantity: number, i: ItemRow) =>
    ({ id, assembly_id: 'a1', item_id: i.id, quantity, sort_order, items: i }) as unknown as AssemblyRow['assembly_items'][number]
  const a = {
    id: 'a1', name: 'Door', device_type: 'access_control',
    assembly_items: [ai('x2', 2, 3, item({ id: 'i2', name: 'Reader', unit_cost_cents: 500 })), ai('x1', 1, 1, item())],
  } as unknown as AssemblyRow
  it('gives one component per part, in order, with costOf applied; the line itself costs nothing', () => {
    const { line, components } = lineFromAssembly(a, at, (i) => (i.id === 'i2' ? 400 : i.unit_cost_cents))
    expect(line).toMatchObject({ assembly_id: 'a1', item_id: null, description: 'Door', device_type: 'access_control',
      unit_cost_cents: 0, labour_hours_per_unit: 0, quantity: 4, section_id: 's1' })
    expect(components.map((c) => [c.item_id, c.quantity_per, c.unit_cost_cents, c.sort_order, c.line_id])).toEqual([
      ['i1', 1, 10000, 1, line.id], ['i2', 3, 400, 2, line.id],
    ])
    expect(components[1]).toMatchObject({ description: 'Reader', labour_hours_per_unit: 1.5, labour_class_id: 'tech', created_at: line.created_at })
  })
})
