import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { toPricingInput, type ComponentRow, type EstimateData, type LineRow, type SectionRow } from './estimate-data'
import { buildBom } from './bom'
import { buildBomWorkbook, buildEstimateWorkbook } from './estimate-xlsx'
import { priceEstimate } from './pricing'

// Task 3's worked example in database shape: S1 "CCTV" (lines A, B) and alternate S2 "Extra cameras" (assembly line C).
const at = '2026-11-13T00:00:00Z'
const line = (o: Partial<LineRow> & Pick<LineRow, 'id' | 'section_id' | 'sort_order'>): LineRow => ({
  version_id: 'v1', created_at: at, item_id: null, assembly_id: null, takeoff_item_id: null, takeoff_style: null, description: '', unit: 'ea',
  measure: 'count', quantity: 1, run_count: null, drop_per_run: null, waste_bp: null, unit_cost_cents: 0,
  labour_hours_per_unit: 0, labour_class_id: null, labour_rate_cents: null, material_markup_bp: null, labour_markup_bp: null,
  labour_difficulty: null, device_type: null, cable_kind: null, device_style: null, ...o,
})
const comp = (id: string, sort_order: number, quantity_per: number, unit_cost_cents: number, labour_hours_per_unit: number,
  labour_class_id: string | null): ComponentRow => ({
  id, created_at: at, line_id: 'l3', item_id: null, description: '', unit: 'ea', sort_order,
  quantity_per, unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type: null, cable_kind: null,
})
const section = (id: string, name: string, sort_order: number, is_alternate: boolean): SectionRow =>
  ({ id, version_id: 'v1', created_at: at, name, sort_order, is_alternate, kind: null, uses_existing_cabling: false, door_hardware_by_others: false })

const d: EstimateData = {
  estimate: {
    id: 'e1', created_at: at, estimate_number: 1001, is_template: false, title: 'Test', customer_id: 'c1', property_id: null,
    estimator_id: 'u1', status: 'draft', bid_due_date: null, current_version_id: 'v1', accepted_alternate_ids: [],
    accepted_at: null, value_cents: 0, is_project: false, parent_estimate_id: null, phase_no: null, jobber_quote_id: null, jobber_quote_number: null, jobber_quote_url: null, jobber_pushed_at: null, change_order_job_id: null, change_order_no: null, co_approved_by: null, co_approval_method: null, co_approval_note: '', co_approved_at: null, co_recorded_by: null, copied_from: null, reminders_on: true,
    customer: { name: 'C', company_name: '' }, property: null,
  },
  version: {
    id: 'v1', estimate_id: 'e1', created_at: at, version_no: 1, material_markup_bp: 3000, labour_markup_bp: 5000,
    overhead_bp: 1000, tax_bp: 825, cable_waste_bp: 1000, material_waste_bp: 0, labour_difficulty: 1, tax_labour: false, default_labour_class_id: 'tech', locked_at: null,
  },
  isCurrent: true,
  versions: [{ id: 'v1', version_no: 1, locked_at: null }],
  rates: { tech: 4500, lead: 6000 },
  sections: [section('s2', 'Extra cameras', 2, true), section('s1', 'CCTV', 1, false)],
  lines: [
    line({ id: 'l3', section_id: 's2', sort_order: 1, assembly_id: 'asm', quantity: 4 }),
    line({ id: 'l2', section_id: 's1', sort_order: 2, measure: 'length', quantity: 1000, run_count: 20, drop_per_run: 15,
      unit_cost_cents: 18.5, labour_hours_per_unit: 0.01, labour_class_id: 'tech' }),
    line({ id: 'l1', section_id: 's1', sort_order: 1, quantity: 12, unit_cost_cents: 18950, labour_hours_per_unit: 1.5 }),
  ],
  components: [comp('k3', 3, 15, 18.5, 0.01, 'lead'), comp('k1', 1, 1, 18950, 1.5, null), comp('k2', 2, 1, 425, 0.25, null)],
  drawings: [], sheets: [], sheetStates: [], marks: [],
}
const price = (x: EstimateData) => { const { sections, settings } = toPricingInput(x); return priceEstimate(sections, settings) }
const load = async (x: EstimateData) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await buildEstimateWorkbook(x, price(x))) as unknown as ExcelJS.Buffer); return wb }
const findRowNum = (s: ExcelJS.Worksheet, label: string) => {
  const r = s.getRows(1, s.rowCount)!.find((r) => r.getCell(1).value === label)
  if (!r) throw new Error(`no row ${label}`)
  return r.number
}
const findRow = (s: ExcelJS.Worksheet, label: string) => s.getRow(findRowNum(s, label)).values as unknown[]

describe('estimate workbook', () => {
  it('writes a branded Summary sheet and Lines sheet with job info and real numbers', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildEstimateWorkbook(d, price(d), { companyName: 'Your Company', jobNumber: 'J-1001' })) as unknown as ExcelJS.Buffer)
    const s = wb.getWorksheet('Summary')!
    expect(findRow(s, 'Estimate')[2]).toBe('E-1001 (v1)')
    expect(findRow(s, 'Estimate')[6]).toBe('J-1001')
    const sumHead = findRowNum(s, 'Section')
    expect(s.getRow(sumHead).values).toEqual([, 'Section', 'Material cost', 'Labor cost', 'Hours', 'Overhead', 'Sell', 'Gross margin', 'Net margin'])
    expect(s.getRow(sumHead + 1).values).toEqual([, 'CCTV', 2538.55, 1395, 31, 393.36, 5931.88, 0.3369, 0.2706])
    expect(s.getRow(sumHead + 1).getCell(6).numFmt).toBe('$#,##0.00')
    expect(s.getRow(sumHead + 1).getCell(7).numFmt).toBe('0.00%')
    expect(findRow(s, 'Base total')[6]).toBe(5931.88)
    expect(findRow(s, 'Alternate: Extra cameras')[6]).toBe(1703.27)
    expect(findRow(s, 'Tax')[6]).toBe(299.49)
    expect(findRow(s, 'Total')[6]).toBe(6231.37)

    const l = wb.getWorksheet('Lines')!
    const lineHead = findRowNum(l, 'Section')
    expect(l.getRow(lineHead).values).toEqual([, 'Section', 'Description', 'Qty', 'Unit', 'Unit cost', 'Hrs/unit', 'Material cost', 'Labor hrs', 'Labor cost', 'Sell', 'Gross margin', 'Net margin', 'Waste %', 'Difficulty'])
    expect(l.rowCount - lineHead).toBe(3)
    expect(l.getRow(lineHead + 1).getCell(10).value).toBe(4588.32)
  })

  it('shows on each line the waste and difficulty it was priced with: its own, else the bid\'s', async () => {
    const x: EstimateData = {
      ...d,
      version: { ...d.version, material_waste_bp: 500, labour_difficulty: 1.25 },
      lines: d.lines.map((l) => (l.id === 'l3' ? { ...l, waste_bp: 250, labour_difficulty: 2 } : l)),
    }
    const l = (await load(x)).getWorksheet('Lines')!
    const head = findRowNum(l, 'Section')
    const cells = (offset: number) => [l.getRow(head + offset).getCell(13).value, l.getRow(head + offset).getCell(14).value]
    expect(cells(1)).toEqual([0.05, 1.25]) // count line: the bid's material waste
    expect(cells(2)).toEqual([0.1, 1.25]) // length line: the bid's cable waste
    expect(cells(3)).toEqual([0.025, 2]) // its own overrides
    expect(l.getRow(head + 1).getCell(13).numFmt).toBe('0.00%')
  })

  it('has no formulas, and keeps user text starting = + - @ as text', async () => {
    const evil = ['=HYPERLINK("http://x","y")', '+1', '-2', '@SUM(A1)']
    const x: EstimateData = {
      ...d,
      sections: [section('s1', evil[0], 1, false)],
      lines: [line({ id: 'l1', section_id: 's1', sort_order: 1, description: evil[1], unit: evil[3], quantity: 2, unit_cost_cents: 100 })],
      components: [],
    }
    const wb = await load(x)
    const sumFirst = findRowNum(wb.getWorksheet('Summary')!, 'Section') + 1
    const lineFirst = findRowNum(wb.getWorksheet('Lines')!, 'Section') + 1
    for (const [sheet, rowNum, col, text] of [
      ['Summary', sumFirst, 1, evil[0]],
      ['Lines', lineFirst, 1, evil[0]],
      ['Lines', lineFirst, 2, evil[1]],
      ['Lines', lineFirst, 4, evil[3]],
    ] as const) {
      const c = wb.getWorksheet(sheet)!.getRow(rowNum).getCell(col)
      expect(c.type).toBe(ExcelJS.ValueType.String)
      expect(c.value).toBe(text)
    }
    expect(wb.getWorksheet('Lines')!.getRow(lineFirst).getCell(3).type).toBe(ExcelJS.ValueType.Number)
    wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => expect(c.type).not.toBe(ExcelJS.ValueType.Formula))))
  })

  it('writes a branded BOM divided by vendor with per-vendor sheets, job info, subtotals and reconciliation note', async () => {
    const x: EstimateData = {
      ...d,
      estimate: { ...d.estimate, title: '=Lobby', status: 'accepted', accepted_at: '2026-11-14T01:23:45Z', customer: { name: 'Pat', company_name: 'Acme' } },
      sections: [section('s1', 'CCTV', 1, false)],
      lines: [
        line({ id: 'a', section_id: 's1', sort_order: 1, item_id: 'cable', unit: 'ft', unit_cost_cents: 18.5 }),
        line({ id: 'b', section_id: 's1', sort_order: 2, item_id: 'cable', unit: 'ft', unit_cost_cents: 18.5 }),
        line({ id: 'c', section_id: 's1', sort_order: 3, description: '+Mount', quantity: 1.25, unit_cost_cents: 425 }),
      ],
      components: [],
    }
    const bom = buildBom(x, { cable: { manufacturer: 'Belden', part_number: '2412', name: 'Cat6', unit: 'ft', package_feet: 1000, vendor: 'Wesco' } })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildBomWorkbook(x, bom, { companyName: 'Your Company', jobNumber: 'J-1002' })) as unknown as ExcelJS.Buffer)

    const ws = wb.getWorksheet('BOM')!
    expect(findRow(ws, 'Estimate')[2]).toBe('E-1001 (v1)')
    expect(findRow(ws, 'Project / Title')[2]).toBe('=Lobby')
    expect(findRow(ws, 'Customer')[2]).toBe('Acme (Pat)')
    expect(findRow(ws, 'Subtotal — Wesco')[8]).toBe(0.37)
    expect(ws.getRows(1, ws.rowCount)!.find((r) => r.getCell(3).value === '2412')!.getCell(10).value).toBe('1 box (1,000 ft)')
    expect(findRow(ws, 'Subtotal — Unassigned Vendor')[8]).toBe(5.31)
    expect(findRow(ws, 'Total')[8]).toBe(5.68)
    expect(ws.getRow(findRowNum(ws, 'Total')).getCell(8).numFmt).toBe('$#,##0.00')
    expect(ws.getRow(ws.rowCount).getCell(1).value).toBe(
      "The estimate's material cost is $5.69: $0.01 more than this total, because the estimate rounds each line to the cent and this list rounds each part.",
    )

    // Separate branded per-vendor tabs exist
    expect(wb.getWorksheet('Wesco')).toBeDefined()
    expect(wb.getWorksheet('Unassigned Vendor')).toBeDefined()
    expect(findRow(wb.getWorksheet('Wesco')!, 'Wesco Total')[7]).toBe(0.37)
    expect(findRow(wb.getWorksheet('Unassigned Vendor')!, 'Unassigned Vendor Total')[7]).toBe(5.31)

    // Zero Excel formulas across all tabs
    wb.eachSheet((s) => s.eachRow((r) => r.eachCell((c) => expect(c.type).not.toBe(ExcelJS.ValueType.Formula))))
  })

  it('says so on the BOM sheet when its total matches the estimate', async () => {
    const x: EstimateData = { ...d, sections: [section('s1', 'CCTV', 1, false)], lines: d.lines.filter((l) => l.id === 'l1'), components: [] }
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildBomWorkbook(x, buildBom(x, {}), 'Acme')) as unknown as ExcelJS.Buffer)
    const ws = wb.getWorksheet('BOM')!
    expect(ws.getRow(ws.rowCount).getCell(1).value).toBe("Matches the estimate's material cost of $2,274.00.")
  })
})
