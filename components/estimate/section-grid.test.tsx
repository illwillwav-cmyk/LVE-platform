import { describe, expect, it } from 'vitest'
import { gridColumnDefs } from '@/components/data-grid'
import { buildColumns, buildRows, cellEdit } from '@/components/estimate/section-grid'
import { toPricingInput } from '@/lib/estimate-data'
import { example } from '@/lib/estimate-fixture'
import { priceEstimate } from '@/lib/pricing'

const totals = (() => {
  const { sections, settings } = toPricingInput(example)
  return priceEstimate(sections, settings).sections.flatMap((s) => s.lines)
})()
const rows = (sectionId: string, collapsed = new Set<string>()) => buildRows({
  lines: example.lines.filter((l) => l.section_id === sectionId).sort((a, b) => a.sort_order - b.sort_order),
  data: example, totals, classes: [], library: { items: [], assemblies: [] } as never, collapsed,
})

describe('assembly parts as sub-lines', () => {
  it('shows an assembly with its parts under it, in their order, open by default', () => {
    const r = rows('s2')
    expect(r.map((x) => x.id)).toEqual(['l3', 'part:k1', 'part:k2', 'part:k3'])
    expect(r[0]).toMatchObject({ isAssembly: true, open: true, part: null })
    expect(r[3].part?.id).toBe('k3')
  })

  it("gives a part's qty as qty per × the assembly's qty", () => {
    const k3 = rows('s2').find((x) => x.id === 'part:k3')!
    expect(k3).toMatchObject({ quantity: 60, quantity_per: 15, unit_cost_cents: 18.5, labour_hours_per_unit: 0.01 })
  })

  it('hides the parts of a collapsed assembly', () => {
    const r = rows('s2', new Set(['l3']))
    expect(r.map((x) => x.id)).toEqual(['l3'])
    expect(r[0].open).toBe(false)
  })

  it('gives a plain line no part rows', () => {
    expect(rows('s1').map((x) => x.id)).toEqual(['l1', 'l2'])
  })

  it("edits a part's qty per, cost and hours as the component, and a line as the line", () => {
    const [line, k1] = rows('s2')
    expect(cellEdit(k1, 'quantity_per', 2)).toEqual({ type: 'component.update', id: 'k1', patch: { quantity_per: 2 } })
    expect(cellEdit(k1, 'unit_cost_cents', 500)).toEqual({ type: 'component.update', id: 'k1', patch: { unit_cost_cents: 500 } })
    expect(cellEdit(line, 'quantity', 5)).toEqual({ type: 'line.update', id: 'l3', patch: { quantity: 5 } })
    expect(cellEdit(line, 'labour_class_id', '')).toEqual({ type: 'line.update', id: 'l3', patch: { labour_class_id: null } })
  })

  it('lets a part edit only qty per, unit cost and labour, and nothing on a locked version', () => {
    const k1 = rows('s2')[1]
    const editable = (readOnly: boolean) => gridColumnDefs(buildColumns([]), readOnly, false)
      .filter((c) => (typeof c.editable === 'function' ? c.editable({ data: k1 } as never) : c.editable ?? true))
      .map((c) => c.colId ?? c.field)
    expect(editable(false)).toEqual(['quantity_per', 'unit_cost_cents', 'labour_hours_per_unit'])
    expect(editable(true)).toEqual([])
  })

  it("leaves a line's editable cells as they were: no Qty per", () => {
    const [l1, l2] = rows('s1')
    const editable = (row: typeof l1) => gridColumnDefs(buildColumns([]), false, false)
      .filter((c) => (typeof c.editable === 'function' ? c.editable({ data: row } as never) : c.editable ?? true))
      .map((c) => c.colId ?? c.field)
    const common = ['description', 'quantity', 'unit', 'unit_cost_cents', 'labour_hours_per_unit', 'labour_class_id', 'labour_rate_cents',
      'labour_difficulty', 'material_markup_bp', 'labour_markup_bp']
    expect(editable(l1)).toEqual([...common, 'waste_bp'])
    expect(editable(l2)).toEqual([...common, 'run_count', 'drop_per_run', 'waste_bp'])
    const assembly = rows('s2')[0]
    expect(editable(assembly)).toEqual(['description', 'quantity', 'unit', 'labour_rate_cents', 'labour_difficulty', 'material_markup_bp',
      'labour_markup_bp', 'waste_bp'])
  })

  it("prices parts with the line's waste and difficulty, so they add up to the assembly", () => {
    const data = { ...example, lines: example.lines.map((l) => (l.id === 'l3' ? { ...l, quantity: 7, waste_bp: 750, labour_difficulty: 1.3 } : l)) }
    const { sections, settings } = toPricingInput(data)
    const t = priceEstimate(sections, settings).sections.flatMap((s) => s.lines)
    const [line, ...parts] = buildRows({ lines: data.lines.filter((l) => l.section_id === 's2'), data, totals: t, classes: [],
      library: { items: [], assemblies: [] } as never, collapsed: new Set() })
    const sum = (f: (r: (typeof parts)[number]) => number) => parts.reduce((a, r) => a + f(r), 0)
    expect(Math.abs(sum((r) => r.ext!.materialCostCents) - line.t.materialCostCents)).toBeLessThanOrEqual(parts.length * 0.5)
    expect(sum((r) => r.ext!.labourHours)).toBeCloseTo(line.t.labourHours, 3)
    expect(line.t.materialCostCents).toBeGreaterThan(sum((r) => r.quantity * r.unit_cost_cents)) // waste is in it
  })
})
