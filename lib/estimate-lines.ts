// New estimate lines built from the catalogue, shared by the estimate editor's add box and the MCP estimate tools.
// Money-bearing (costs): never import from /my or /field (lib/tech.test.ts).
import type { ComponentRow, LineRow } from '@/lib/estimate-data'
import type { AssemblyRow, ItemRow } from '@/lib/library'

export type LineAt = { versionId: string; sectionId: string; sortOrder: number; quantity: number }

// A free-text or blank line is Other unless the patch says otherwise. Item and assembly lines copy their types as
// they are, null included: confirming the item later fills them (fill-on-confirm trigger).
// Ids are made here and saved as given, so the row on screen and the saved row are the same row.
export function newLine(at: LineAt, patch: Partial<LineRow>): LineRow {
  return {
    id: crypto.randomUUID(), created_at: new Date().toISOString(), version_id: at.versionId, section_id: at.sectionId,
    sort_order: at.sortOrder, item_id: null, assembly_id: null, takeoff_item_id: null, takeoff_style: null, description: '', unit: 'ea',
    measure: 'count', quantity: at.quantity, run_count: null, drop_per_run: null, waste_bp: null, unit_cost_cents: 0,
    labour_hours_per_unit: 0, labour_class_id: null, labour_rate_cents: null, material_markup_bp: null,
    labour_markup_bp: null, labour_difficulty: null, device_type: 'other', cable_kind: null, device_style: null, ...patch,
  }
}

// The customer's special cost replaces the item's cost; markup and labour are unchanged.
export const lineFromItem = (i: ItemRow, at: LineAt, specialCost: number | null): LineRow =>
  newLine(at, {
    item_id: i.id, description: i.name, unit: i.unit, measure: i.measure, unit_cost_cents: specialCost ?? i.unit_cost_cents,
    labour_hours_per_unit: i.labour_hours_per_unit, labour_class_id: i.labour_class_id,
    device_type: i.device_type, cable_kind: i.cable_kind,
  })

// The line itself costs nothing: its parts (one component per assembly item) carry cost and hours.
export function lineFromAssembly(a: AssemblyRow, at: LineAt, costOf: (i: { id: string; unit_cost_cents: number }) => number):
  { line: LineRow; components: ComponentRow[] } {
  const line = newLine(at, { assembly_id: a.id, description: a.name, device_type: a.device_type })
  const components = [...a.assembly_items].sort((x, y) => x.sort_order - y.sort_order).map((ai): ComponentRow => ({
    id: crypto.randomUUID(), created_at: line.created_at, line_id: line.id, item_id: ai.item_id,
    description: ai.items.name, unit: ai.items.unit, quantity_per: ai.quantity, unit_cost_cents: costOf(ai.items),
    labour_hours_per_unit: ai.items.labour_hours_per_unit, labour_class_id: ai.items.labour_class_id, sort_order: ai.sort_order,
    device_type: ai.items.device_type, cable_kind: ai.items.cable_kind,
  }))
  return { line, components }
}
