import { toPricingInput, type ComponentRow, type EstimateData, type LineRow, type SectionRow } from '@/lib/estimate-data'
import { toOrderText } from '@/lib/package-feet'
import { priceEstimate, roundCents } from '@/lib/pricing'

// What the BOM shows for a catalogue item (a row of `items`).
export interface BomPart { manufacturer: string; part_number: string; name: string; unit: string; package_feet?: number | null; vendor?: string }
export interface BomRow {
  vendor: string; manufacturer: string; partNumber: string; description: string; unit: string
  quantity: number; unitCostCents: number; extendedCents: number
  usedIn: string[] // section names, in estimate order
  toOrder?: string // cable sold by the box or reel, in feet: "3 boxes (3,000 ft)"
}
// What job_bom returns (the supervisor's BOM read): the job's accepted version, material fields only.
export type BomRead = {
  company_name: string; estimate_number: number | null; title: string; customer: { name: string; company_name: string } | null
  accepted_at: string | null; accepted_alternate_ids: string[]; version_no: number; cable_waste_bp: number; material_waste_bp: number
  sections: Pick<SectionRow, 'id' | 'name' | 'sort_order' | 'is_alternate'>[]
  lines: Pick<LineRow, 'id' | 'section_id' | 'sort_order' | 'item_id' | 'description' | 'unit' | 'measure' | 'quantity' | 'run_count'
    | 'drop_per_run' | 'waste_bp' | 'unit_cost_cents'>[]
  components: Pick<ComponentRow, 'id' | 'line_id' | 'item_id' | 'description' | 'unit' | 'quantity_per' | 'unit_cost_cents' | 'sort_order'>[]
}

// The read as EstimateData for buildBom and buildBomWorkbook: labour 0 or null and markups 0, which no material figure
// reads; ids and dates the read does not carry are blank.
export function bomDataFromRead(r: BomRead): EstimateData {
  return {
    estimate: {
      id: '', created_at: '', estimate_number: r.estimate_number, is_template: false, title: r.title, customer_id: null, property_id: null,
      estimator_id: '', status: 'accepted', bid_due_date: null, current_version_id: '', accepted_alternate_ids: r.accepted_alternate_ids,
      accepted_at: r.accepted_at, value_cents: 0, is_project: false, parent_estimate_id: null, phase_no: null, customer: r.customer, property: null,
      jobber_quote_id: null, jobber_quote_number: null, jobber_quote_url: null, jobber_pushed_at: null, change_order_job_id: null, change_order_no: null, co_approved_by: null, co_approval_method: null, co_approval_note: '', co_approved_at: null, co_recorded_by: null, copied_from: null, reminders_on: true,
    },
    version: {
      id: '', estimate_id: '', created_at: '', version_no: r.version_no, material_markup_bp: 0, labour_markup_bp: 0, overhead_bp: 0, tax_bp: 0,
      cable_waste_bp: r.cable_waste_bp, material_waste_bp: r.material_waste_bp, labour_difficulty: 1, tax_labour: false,
      default_labour_class_id: null, locked_at: null,
    },
    isCurrent: true,
    versions: [],
    rates: {},
    sections: r.sections.map((s) => ({ ...s, version_id: '', created_at: '', kind: null, uses_existing_cabling: false, door_hardware_by_others: false })),
    lines: r.lines.map((l) => ({
      ...l, version_id: '', created_at: '', assembly_id: null, takeoff_item_id: null, takeoff_style: null, labour_hours_per_unit: 0,
      labour_class_id: null, labour_rate_cents: null, material_markup_bp: null, labour_markup_bp: null, labour_difficulty: null,
      device_type: null, cable_kind: null, device_style: null,
    })),
    components: r.components.map((c) => ({ ...c, created_at: '', labour_hours_per_unit: 0, labour_class_id: null, device_type: null, cable_kind: null })),
    drawings: [], sheets: [], sheetStates: [], marks: [],
  }
}

// Trip charges and mobilization are billed on the estimate but are never parts to buy: the BOM leaves them out. Whole
// words, so a "Height Strip" camera kit or a "TRIPPLITE" UPS stays on.
const NOT_A_PART = /\b(?:de)?mobili[sz]ation\b|\btrip\s+(?:charge|fee)s?\b/i
export const isTripOrMobilization = (name: string) => NOT_A_PART.test(name)

export interface Bom {
  rows: BomRow[]
  totalCents: number            // sum of the rows
  estimateMaterialCents: number // lib/pricing.ts material cost of the same sections
}

// Bill of materials for the base sections plus the accepted alternates of the version in `d`: one row per part, quantities
// from lib/pricing.ts (run drops and waste included), assembly lines exploded into their components. No I/O.
// The estimate rounds each line to the cent and the BOM rounds each merged part (quantity × unit cost, as a buyer reads it),
// so the two totals can differ by under half a cent per line; both are returned and the sheet states any difference.
export function buildBom(d: EstimateData, items: Record<string, BomPart>): Bom {
  const { sections, settings } = toPricingInput(d)
  const totals = priceEstimate(sections, settings)
  const merged = new Map<string, BomRow>()
  const parts = new Map<string, BomPart>() // the catalogue item behind each merged row
  const notInFeet = new Set<string>() // rows with an estimate line not in feet, e.g. one still priced by the box after Switch to per foot
  let leftOutCents = 0 // trip charges and mobilization, taken off the estimate figure too so the two still compare

  sections.forEach((s, i) => {
    if (s.isAlternate && !s.alternateAccepted) return
    const sectionName = d.sections.find((x) => x.id === s.id)!.name || 'Untitled section'
    // The "Add extra labor" hours (lib/estimate-data.ts extraLabourEdits) are $0 lines there: labor, not parts.
    const extraLabour = !s.isAlternate && /^additional labou?r$/.test(sectionName.trim().toLowerCase())
    for (const t of totals.sections[i].lines) {
      const comps = d.components.filter((c) => c.line_id === t.id)
      const sources = comps.length
        ? comps.map((c) => ({ ...c, quantity: c.quantity_per * t.materialQty }))
        : [{ ...d.lines.find((l) => l.id === t.id)!, quantity: t.materialQty }]
      for (const p of sources) {
        const part = p.item_id ? items[p.item_id] : undefined
        if (extraLabour && !part && p.unit_cost_cents === 0) continue
        // Programming/labour is not a part to buy (job_bom leaves it out too); the line's own type is judged only with no components.
        if (p.device_type === 'programming_labour' || isTripOrMobilization(part?.name ?? p.description)) { leftOutCents += roundCents(p.quantity * p.unit_cost_cents); continue }
        // Same catalogue item at the same cost, or an identical one-off; never the two together.
        const key = JSON.stringify(part ? [p.item_id, p.unit_cost_cents] : [null, p.unit_cost_cents, p.description, p.unit])
        const row = merged.get(key) ?? {
          vendor: part?.vendor?.trim() ?? '', manufacturer: part?.manufacturer ?? '', partNumber: part?.part_number ?? '', description: part?.name ?? p.description,
          unit: part?.unit ?? p.unit, quantity: 0, unitCostCents: p.unit_cost_cents, extendedCents: 0, usedIn: [],
        }
        row.quantity += p.quantity
        if (!row.usedIn.includes(sectionName)) row.usedIn.push(sectionName)
        merged.set(key, row)
        if (part) parts.set(key, part)
        if (p.unit !== 'ft') notInFeet.add(key)
      }
    }
  })

  const rows = [...merged]
    .map(([key, r]) => {
      const quantity = Number(r.quantity.toFixed(6)) // drop float noise from the sum
      const part = parts.get(key)
      const toOrder = part?.package_feet && !notInFeet.has(key) ? toOrderText(quantity, part.package_feet) : ''
      return { ...r, quantity, extendedCents: roundCents(quantity * r.unitCostCents), ...(toOrder && { toOrder }) }
    })
    .sort((a, b) => (a.vendor ? 0 : 1) - (b.vendor ? 0 : 1) || a.vendor.localeCompare(b.vendor)
      || a.manufacturer.localeCompare(b.manufacturer) || a.partNumber.localeCompare(b.partNumber)
      || a.description.localeCompare(b.description) || a.unitCostCents - b.unitCostCents)
  return { rows, totalCents: rows.reduce((a, r) => a + r.extendedCents, 0), estimateMaterialCents: totals.selected.materialCostCents - leftOutCents }
}
