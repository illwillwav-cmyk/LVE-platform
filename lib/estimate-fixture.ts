import type { ComponentRow, EstimateData, LineRow, SectionRow, SheetRow } from './estimate-data'

// The rows below are Task 3's worked example (lines A, B, C) in database shape.
export const at = '2026-11-13T00:00:00Z'
export const line = (o: Partial<LineRow> & Pick<LineRow, 'id' | 'section_id' | 'sort_order'>): LineRow => ({
  version_id: 'v1', created_at: at, item_id: null, assembly_id: null, takeoff_item_id: null, takeoff_style: null, description: '', unit: 'ea',
  measure: 'count', quantity: 1, run_count: null, drop_per_run: null, waste_bp: null, unit_cost_cents: 0,
  labour_hours_per_unit: 0, labour_class_id: null, labour_rate_cents: null, material_markup_bp: null, labour_markup_bp: null,
  labour_difficulty: null, device_type: null, cable_kind: null, device_style: null, ...o,
})
export const comp = (id: string, sort_order: number, quantity_per: number, unit_cost_cents: number, labour_hours_per_unit: number,
  labour_class_id: string | null, o: Partial<ComponentRow> = {}): ComponentRow => ({
  id, created_at: at, line_id: 'l3', item_id: null, description: '', unit: 'ea', sort_order,
  quantity_per, unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type: null, cable_kind: null, ...o,
})
export const section = (id: string, sort_order: number, is_alternate: boolean, o: Partial<SectionRow> = {}): SectionRow =>
  ({ id, version_id: 'v1', created_at: at, name: id, sort_order, is_alternate, kind: null, uses_existing_cabling: false,
    door_hardware_by_others: false, ...o })

export const example: EstimateData = {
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
  sections: [section('s2', 2, true), section('s1', 1, false)],
  lines: [
    line({ id: 'l3', section_id: 's2', sort_order: 1, assembly_id: 'asm', quantity: 4 }),
    line({ id: 'l2', section_id: 's1', sort_order: 2, measure: 'length', quantity: 1000, run_count: 20, drop_per_run: 15,
      unit_cost_cents: 18.5, labour_hours_per_unit: 0.01, labour_class_id: 'tech' }),
    line({ id: 'l1', section_id: 's1', sort_order: 1, quantity: 12, unit_cost_cents: 18950, labour_hours_per_unit: 1.5 }),
  ],
  components: [comp('k3', 3, 15, 18.5, 0.01, 'lead'), comp('k1', 1, 1, 18950, 1.5, null), comp('k2', 2, 1, 425, 0.25, null)],
  drawings: [],
  sheets: [],
  sheetStates: [],
  marks: [],
}

// Task 4's SQL worked example in the browser: a marker on l1 and a run of 1100 units on l2 at 1/8 inch to the foot.
const sheet = (id: string, page_no: number): SheetRow => ({
  id, created_at: at, drawing_id: 'd1', page_no, name: `E-${page_no}`, rotation: 0, page_box: [0, 0, 3456, 2592], page_rotate: 0,
  user_unit: 1, images: { tile: 1024, levels: [{ scale: 2048 / 3456, width: 2048, height: 1536 }] },
})
export const withTakeoff: EstimateData = {
  ...example,
  lines: example.lines.map((l) =>
    l.id === 'l1' ? { ...l, quantity: 1, takeoff_style: 0 } : l.id === 'l2' ? { ...l, quantity: 122.22, takeoff_style: 1 } : l),
  drawings: [{ id: 'd1', created_at: at, estimate_id: 'e1', file_name: 'set.pdf', size_bytes: 1000, page_count: 3 }],
  sheets: [sheet('sh1', 1), sheet('sh2', 2)],
  sheetStates: [
    { version_id: 'v1', sheet_id: 'sh1', ft_per_pt: 0.11111111, is_done: false },
    { version_id: 'v1', sheet_id: 'sh2', ft_per_pt: 0.25, is_done: false },
  ],
  marks: [
    { id: 'm1', created_at: at, version_id: 'v1', line_id: 'l1', sheet_id: 'sh1', points: [[500, 500]] },
    { id: 'm2', created_at: at, version_id: 'v1', line_id: 'l2', sheet_id: 'sh1', points: [[0, 0], [300, 400], [300, 1000]] },
  ],
}
