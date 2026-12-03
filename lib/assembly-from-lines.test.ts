import { describe, expect, it } from 'vitest'
import { addTag, badParts, buildParts, normalizeTag, partsPayload, perSet } from '@/lib/assembly-from-lines'
import { comp, line } from '@/lib/estimate-fixture'

const items = [
  { id: 'cam', name: 'Camera', unit: 'ea', unit_cost_cents: 20000 },
  { id: 'mount', name: 'Mount', unit: 'ea', unit_cost_cents: 1500 },
  { id: 'cable', name: 'Cable', unit: 'ft', unit_cost_cents: 10 },
]
const l = (id: string, sort_order: number, o: Parameters<typeof line>[0] extends infer T ? Partial<T> : never) =>
  line({ id, section_id: 's1', sort_order, ...o })

describe('perSet', () => {
  it('divides by the sets the lines make', () => {
    expect(perSet(4, 4)).toBe(1)
    expect(perSet(3, 2)).toBe(1.5)
  })
  it('rounds to 3 decimals', () => {
    expect(perSet(1, 3)).toBe(0.333)
    expect(perSet(2, 3)).toBe(0.667)
    expect(perSet(1.0005, 1)).toBe(1.001)
  })
  it('needs more than 0 sets', () => {
    expect(() => perSet(1, 0)).toThrow()
    expect(() => perSet(1, -1)).toThrow()
    expect(() => perSet(1, Number.NaN)).toThrow()
  })
})

describe('buildParts', () => {
  it('4 cameras + 4 mounts + a free-text line, 4 sets: 1 + 1 + a new item', () => {
    const lines = [
      l('a', 1, { item_id: 'cam', description: 'Camera', quantity: 4, unit_cost_cents: 18000 }),
      l('b', 2, { item_id: 'mount', description: 'Mount', quantity: 4, unit_cost_cents: 1500 }),
      l('c', 3, { description: ' Misc hardware ', unit: 'lot', quantity: 1, unit_cost_cents: 2500, labour_hours_per_unit: 0.5, device_type: 'other' }),
    ]
    const parts = buildParts(lines, [], items, 4)
    expect(parts.map((p) => [p.name, p.quantity, p.itemId])).toEqual([['Camera', 1, 'cam'], ['Mount', 1, 'mount'], ['Misc hardware', 0.25, null]])
    expect(parts[0]).toMatchObject({ estimateCost: 18000, catalogueCost: 20000 }) // a hand-typed cost is shown, the catalogue's kept
    expect(parts[2].newItem).toMatchObject({ name: 'Misc hardware', unit: 'lot', unit_cost_cents: 2500, labour_hours_per_unit: 0.5, device_type: 'other' })
    expect(partsPayload(parts)).toEqual([
      { item_id: 'cam', quantity: 1 }, { item_id: 'mount', quantity: 1 },
      { new_item: parts[2].newItem, quantity: 0.25 },
    ])
  })
  it('3 lines of one item with 2 sets make 1.5', () => {
    const lines = [1, 2, 3].map((n) => l(`x${n}`, n, { item_id: 'cam', quantity: 1 }))
    expect(buildParts(lines, [], items, 2).map((p) => p.quantity)).toEqual([1.5])
  })
  it('expands an assembly line into its parts × the line quantity, and merges a repeated item', () => {
    const lines = [
      l('asm', 1, { assembly_id: 'a1', description: 'Drop', quantity: 3 }),
      l('cam', 2, { item_id: 'cam', quantity: 2 }),
    ]
    const components = [
      comp('c1', 1, 1, 20000, 1, null, { line_id: 'asm', item_id: 'cam' }),
      comp('c2', 2, 50, 10, 0, null, { line_id: 'asm', item_id: 'cable' }),
      comp('c3', 3, 2, 99, 0, null, { line_id: 'asm', description: 'Anchors', unit: 'bag' }),
    ]
    const parts = buildParts(lines, components, items, 1)
    expect(parts.map((p) => [p.name, p.total, p.itemId])).toEqual([['Camera', 5, 'cam'], ['Cable', 150, 'cable'], ['Anchors', 6, null]])
  })
  it('a length line carries its priced footage: quantity + runs × drop per run, divided by sets', () => {
    const lines = [l('cab', 1, { item_id: 'cable', measure: 'length', unit: 'ft', quantity: 1000, run_count: 20, drop_per_run: 15 })]
    expect(buildParts(lines, [], items, 20).map((p) => [p.total, p.quantity])).toEqual([[1300, 65]])
  })
  it('a free-text part in feet inside an assembly line stays a length item in ft', () => {
    const components = [
      comp('c1', 1, 50, 10, 0, null, { line_id: 'asm', description: 'Cat6 plenum', unit: 'ft' }),
      comp('c2', 2, 2, 99, 0, null, { line_id: 'asm', description: 'Anchors', unit: 'bag' }),
    ]
    const parts = buildParts([l('asm', 1, { assembly_id: 'a1', description: 'Drop', quantity: 2 })], components, items, 1)
    expect(parts.map((p) => [p.newItem?.unit, p.newItem?.measure])).toEqual([['ft', 'length'], ['bag', 'count']])
  })
  it('merges two free-text lines of the same name and unit', () => {
    const lines = [l('a', 1, { description: 'Misc', quantity: 1 }), l('b', 2, { description: 'misc ', quantity: 2 }), l('c', 3, { description: 'Misc', unit: 'lot', quantity: 1 })]
    expect(buildParts(lines, [], items, 1).map((p) => [p.name, p.total])).toEqual([['Misc', 3], ['Misc', 1]])
  })
  it('flags a part that holds nothing or has no name', () => {
    const parts = buildParts([l('a', 1, { item_id: 'cam', quantity: 1 }), l('b', 2, { description: '', quantity: 1 }), l('c', 3, { item_id: 'mount', quantity: -1 })], [], items, 4000)
    expect(badParts(parts).map((p) => p.key)).toEqual(['cam', 'new:|ea', 'mount'])
  })
})

describe('tags', () => {
  it('normalises', () => expect(normalizeTag('  Exterior   Wall ')).toBe('exterior wall'))
  it('adds, ignoring repeats and blanks', () => {
    expect(addTag([], 'Exterior')).toEqual({ tags: ['exterior'], error: null })
    expect(addTag(['exterior'], ' EXTERIOR ')).toEqual({ tags: ['exterior'], error: null })
    expect(addTag(['exterior'], '  ')).toEqual({ tags: ['exterior'], error: null })
  })
  it('refuses a tag over 40 characters and a 21st tag', () => {
    expect(addTag([], 'a'.repeat(41)).error).toMatch(/40/)
    expect(addTag(Array.from({ length: 20 }, (_, i) => `t${i}`), 'one more').error).toMatch(/20/)
  })
})
