import { describe, expect, it } from 'vitest'
import { bomDataFromRead, buildBom, type BomPart, type BomRead } from './bom'
import type { EstimateData } from './estimate-data'
import { comp, example, line } from './estimate-fixture'

const items: Record<string, BomPart> = {
  cam: { manufacturer: 'Axis', part_number: 'P3265', name: 'Dome camera', unit: 'ea' },
  cable: { manufacturer: 'Belden', part_number: '2412', name: 'Cat6 plenum', unit: 'ft' },
}
// The worked example with catalogue links: s1 (base) holds 12 cameras and a cable run; s2 (alternate) holds an assembly
// line of 4, each one camera, one one-off mount and 15 ft of cable.
const accepted = (alternates: string[]): EstimateData => ({
  ...example,
  estimate: { ...example.estimate, status: 'accepted', accepted_at: '2026-11-14T01:00:00Z', accepted_alternate_ids: alternates },
  lines: example.lines.map((l) => ({ ...l, item_id: { l1: 'cam', l2: 'cable' }[l.id] ?? null })),
  components: example.components.map((c) => ({
    ...c, item_id: { k1: 'cam', k3: 'cable' }[c.id] ?? null, ...(c.id === 'k2' ? { description: 'Mount' } : {}),
  })),
})
// One base section of one-off or catalogue lines.
const flat = (lines: Parameters<typeof line>[0][]): EstimateData => ({
  ...example,
  sections: example.sections.filter((s) => s.id === 's1'),
  lines: lines.map(line),
  components: [],
})
const l = (id: string, o: Partial<Parameters<typeof line>[0]>) => ({ id, section_id: 's1', sort_order: 1, ...o })

describe('buildBom', () => {
  it('leaves out an alternate that was not accepted, and carries run drops and cable waste into the quantity', () => {
    const bom = buildBom(accepted([]), items)
    expect(bom.rows).toEqual([
      { vendor: '', manufacturer: 'Axis', partNumber: 'P3265', description: 'Dome camera', unit: 'ea', quantity: 12, unitCostCents: 18950, extendedCents: 227400, usedIn: ['s1'] },
      // (1000 ft + 20 runs × 15 ft) × 1.10 waste
      { vendor: '', manufacturer: 'Belden', partNumber: '2412', description: 'Cat6 plenum', unit: 'ft', quantity: 1430, unitCostCents: 18.5, extendedCents: 26455, usedIn: ['s1'] },
    ])
    expect(bom.totalCents).toBe(253855)
    expect(bom.estimateMaterialCents).toBe(253855)
  })

  it('explodes an accepted alternate\'s assembly line into its components and merges them with the same parts elsewhere', () => {
    const bom = buildBom(accepted(['s2']), items)
    expect(bom.rows.map((r) => [r.description, r.quantity, r.extendedCents, r.usedIn])).toEqual([
      ['Mount', 4, 1700, ['s2']], // a one-off has no manufacturer, so it sorts first
      ['Dome camera', 16, 303200, ['s1', 's2']],
      ['Cat6 plenum', 1490, 27565, ['s1', 's2']],
    ])
    expect(bom.totalCents).toBe(332465)
    expect(bom.estimateMaterialCents).toBe(332465)
  })

  it('applies the bid\'s material waste, or the line\'s own, to the quantity', () => {
    const d = flat([l('a', { description: 'Box', quantity: 10, unit_cost_cents: 100 }), l('b', { description: 'Plate', quantity: 10, unit_cost_cents: 100, waste_bp: 2000 })])
    const bom = buildBom({ ...d, version: { ...d.version, material_waste_bp: 1000 } }, {})
    expect(bom.rows.map((r) => [r.description, r.quantity])).toEqual([['Box', 11], ['Plate', 12]])
  })

  it('merges one-off lines only when description, unit and unit cost all match', () => {
    const bom = buildBom(flat([
      l('a', { description: 'Zip ties', unit: 'bag', quantity: 2, unit_cost_cents: 500 }),
      l('b', { description: 'Zip ties', unit: 'bag', quantity: 3, unit_cost_cents: 500 }),
      l('c', { description: 'Zip ties', unit: 'ea', quantity: 1, unit_cost_cents: 500 }),
      l('d', { description: 'Zip ties', unit: 'bag', quantity: 1, unit_cost_cents: 600 }),
    ]), {})
    expect(bom.rows.map((r) => [r.unit, r.unitCostCents, r.quantity])).toEqual(expect.arrayContaining([['bag', 500, 5], ['ea', 500, 1], ['bag', 600, 1]]))
    expect(bom.rows).toHaveLength(3)
  })

  it('never lists a trip charge or mobilization, and leaves their cost out of the estimate figure it compares with', () => {
    const bom = buildBom(flat([
      l('a', { description: 'Mobilization / Trip Fee', unit: 'ea', quantity: 1, unit_cost_cents: 15000 }),
      l('b', { description: 'Trip Charge', unit: 'ea', quantity: 2, unit_cost_cents: 9500 }),
      l('c', { description: 'Demobilization', unit: 'ea', quantity: 1, unit_cost_cents: 5000 }),
      l('d', { description: '2MP Pinhole Height Strip Camera Kit', unit: 'ea', quantity: 1, unit_cost_cents: 30000 }),
      l('e', { description: 'SMART1500LCD TRIPPLITE', unit: 'ea', quantity: 1, unit_cost_cents: 40000 }),
      l('f', { item_id: 'trip', description: 'anything', unit: 'ea', quantity: 1, unit_cost_cents: 7000 }),
    ]), { trip: { manufacturer: '', part_number: '', name: 'Trip Charge', unit: 'ea' } })
    expect(bom.rows.map((r) => r.description).sort()).toEqual(['2MP Pinhole Height Strip Camera Kit', 'SMART1500LCD TRIPPLITE'])
    expect(bom.totalCents).toBe(70000)
    expect(bom.estimateMaterialCents).toBe(70000)
  })

  it('never lists a Programming/labour line or component, like job_bom, and leaves its cost out of the estimate figure', () => {
    const d = flat([
      l('a', { description: 'Access control programming', unit: 'ea', quantity: 1, unit_cost_cents: 120000, device_type: 'programming_labour' }),
      l('b', { description: 'Reader', unit: 'ea', quantity: 2, unit_cost_cents: 30000 }),
      l('c', { description: 'Door kit', unit: 'ea', quantity: 1, unit_cost_cents: 0 }),
    ])
    const bom = buildBom({ ...d, components: [
      comp('k1', 1, 1, 5000, 0, null, { line_id: 'c', description: 'Strike' }),
      comp('k2', 2, 1, 40000, 0, null, { line_id: 'c', description: 'Door programming', device_type: 'programming_labour' }),
    ] }, {})
    expect(bom.rows.map((r) => r.description).sort()).toEqual(['Reader', 'Strike'])
    expect(bom.totalCents).toBe(65000)
    expect(bom.estimateMaterialCents).toBe(65000)
  })

  it('never lists the $0 hours in the Additional Labor section (either spelling); a $0 part elsewhere, or a priced part there, stays', () => {
    const d = flat([
      l('a', { description: 'Cable hooks', unit: 'ea', quantity: 85, unit_cost_cents: 0, labour_hours_per_unit: 0.15 }),
      l('b', { section_id: 'x1', description: 'Service Call', unit: 'ea', quantity: 1, unit_cost_cents: 0, labour_hours_per_unit: 3 }),
      l('c', { section_id: 'x2', description: 'Additional Labour', unit: 'ea', quantity: 1, unit_cost_cents: 0, labour_hours_per_unit: 2 }),
      l('d', { section_id: 'x2', description: 'Lift rental', unit: 'ea', quantity: 1, unit_cost_cents: 25000 }),
    ])
    const extra = (id: string, name: string, sort_order: number) => ({ ...d.sections[0], id, name, sort_order })
    const bom = buildBom({ ...d, sections: [...d.sections, extra('x1', 'Additional Labor', 8), extra('x2', ' additional labour ', 9)] }, items)
    expect(bom.rows.map((r) => r.description)).toEqual(['Cable hooks', 'Lift rental'])
    expect(bom.totalCents).toBe(bom.estimateMaterialCents)
  })

  it('keeps one catalogue item at two unit costs as two rows, and does not merge it with a one-off of the same name', () => {
    const bom = buildBom(flat([
      l('a', { item_id: 'cam', quantity: 1, unit_cost_cents: 18950 }),
      l('b', { item_id: 'cam', quantity: 2, unit_cost_cents: 19900 }),
      l('c', { description: 'Dome camera', quantity: 4, unit_cost_cents: 18950 }),
    ]), items)
    expect(bom.rows.map((r) => [r.partNumber, r.quantity, r.unitCostCents])).toEqual([['', 4, 18950], ['P3265', 1, 18950], ['P3265', 2, 19900]])
  })

  it('lists a part that costs nothing, and a catalogue item missing from the lookup under the line\'s own words', () => {
    const bom = buildBom(flat([l('a', { item_id: 'gone', description: 'Programming', unit: 'hr', quantity: 3 })]), items)
    expect(bom.rows).toEqual([
      { vendor: '', manufacturer: '', partNumber: '', description: 'Programming', unit: 'hr', quantity: 3, unitCostCents: 0, extendedCents: 0, usedIn: ['s1'] },
    ])
  })

  it('sorts by manufacturer, then part number, then name', () => {
    const parts: Record<string, BomPart> = {
      a: { manufacturer: 'Belden', part_number: '9', name: 'A', unit: 'ea' },
      b: { manufacturer: 'Axis', part_number: '2', name: 'B', unit: 'ea' },
      c: { manufacturer: 'Axis', part_number: '1', name: 'Z', unit: 'ea' },
      d: { manufacturer: 'Axis', part_number: '1', name: 'C', unit: 'ea' },
    }
    const bom = buildBom(flat(Object.keys(parts).map((id) => l(id, { item_id: id }))), parts)
    expect(bom.rows.map((r) => r.description)).toEqual(['C', 'Z', 'B', 'A'])
  })

  // Pins the reconciliation rule: the estimate rounds each LINE to the cent, the BOM rounds each merged PART, so with
  // fractional-cent unit costs the two totals can differ, by under half a cent per line. Both totals are returned.
  it('differs from the estimate\'s material cost only by per-line rounding', () => {
    const bom = buildBom(flat([
      l('a', { item_id: 'cable', measure: 'count', quantity: 1, unit_cost_cents: 18.5 }),
      l('b', { item_id: 'cable', measure: 'count', quantity: 1, unit_cost_cents: 18.5 }),
    ]), items)
    expect(bom.rows.map((r) => [r.quantity, r.extendedCents])).toEqual([[2, 37]])
    expect(bom.totalCents).toBe(37)
    expect(bom.estimateMaterialCents).toBe(38) // 19 + 19
  })

  // What job_bom returns for `d`: the material fields only, labour dropped.
  const readOf = (d: EstimateData): BomRead => ({
    company_name: 'Acme', estimate_number: d.estimate.estimate_number, title: d.estimate.title, customer: d.estimate.customer,
    accepted_at: d.estimate.accepted_at, accepted_alternate_ids: d.estimate.accepted_alternate_ids, version_no: d.version.version_no,
    cable_waste_bp: d.version.cable_waste_bp, material_waste_bp: d.version.material_waste_bp,
    sections: d.sections.map(({ id, name, sort_order, is_alternate }) => ({ id, name, sort_order, is_alternate })),
    lines: d.lines.map(({ id, section_id, sort_order, item_id, description, unit, measure, quantity, run_count, drop_per_run, waste_bp, unit_cost_cents }) =>
      ({ id, section_id, sort_order, item_id, description, unit, measure, quantity, run_count, drop_per_run, waste_bp, unit_cost_cents })),
    components: d.components.map(({ id, line_id, item_id, description, unit, quantity_per, unit_cost_cents, sort_order }) =>
      ({ id, line_id, item_id, description, unit, quantity_per, unit_cost_cents, sort_order })),
  })

  it('says how many boxes to order for cable sold by the box, in feet only', () => {
    const boxed = { ...items, cable: { ...items.cable, package_feet: 1000 }, cam: { ...items.cam, package_feet: 1000 } }
    const d = accepted([])
    const bom = buildBom({ ...d, lines: d.lines.map((x) => (x.id === 'l2' ? { ...x, unit: 'ft' } : x)) }, boxed) // a cable line is in feet
    expect(bom.rows.map((r) => [r.description, r.quantity, r.toOrder])).toEqual([
      ['Dome camera', 12, undefined], // not in feet, so no box count
      ['Cat6 plenum', 1430, '2 boxes (2,000 ft)'],
    ])
  })

  it('gives no box count for a line still priced by the box after the item was switched to per foot', () => {
    const boxed = { ...items, cable: { ...items.cable, package_feet: 1000 } }
    const bom = buildBom(flat([l('a', { item_id: 'cable', measure: 'count', unit: 'ea', quantity: 3, unit_cost_cents: 18500 })]), boxed)
    expect(bom.rows.map((r) => [r.quantity, r.toOrder])).toEqual([[3, undefined]])
  })

  it("a supervisor's BOM is the office's BOM", () => {
    expect(buildBom(bomDataFromRead(readOf(example)), items)).toEqual(buildBom(example, items))
    const withAlternate = accepted(['s2'])
    expect(buildBom(bomDataFromRead(readOf(withAlternate)), items)).toEqual(buildBom(withAlternate, items))
    const d = bomDataFromRead(readOf(withAlternate))
    expect([d.version.labour_markup_bp, d.version.material_markup_bp, d.version.overhead_bp, d.version.tax_bp, d.lines[0].labour_hours_per_unit, d.isCurrent, d.estimate.status])
      .toEqual([0, 0, 0, 0, 0, true, 'accepted'])
  })
})
