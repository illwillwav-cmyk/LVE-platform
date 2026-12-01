// The only place the job payload (frozen budget and material list) is built. Office only: it prices the estimate.
import type { Database } from '@/lib/database.types'
import { toPricingInput, type EstimateData } from '@/lib/estimate-data'
import { priceLike } from '@/lib/crew-text'
import { roundToScale } from '@/lib/money'
import { labourAsMaterialMoney, priceEstimate } from '@/lib/pricing'

// Types, not interfaces, so the rows pass as the RPC's Json arguments.
export type BaselineRow = {
  section_id: string; material_cost_cents: number; labour_cost_cents: number; labour_hours: number
  overhead_cents: number; material_sell_cents: number; labour_sell_cents: number; sell_cents: number
  labour_material_cost_cents: number; labour_material_sell_cents: number   // Programming/labour priced as material
}
type Enums = Database['public']['Enums']
export type MaterialRow = {
  section_id: string; item_id: string | null; description: string; unit: string; quantity: number; sort_order: number
  device_type: Enums['device_type'] | null; cable_kind: Enums['cable_kind'] | null
}

// The baseline is one row per accepted section (base sections plus the given alternates), straight from lib/pricing.ts.
// The material list is what to bring: one row per line, an assembly broken into its parts, drops and waste included.
// Programming/labour is not material to bring: it is counted apart in the baseline and left out of the list.
export function buildJobPayload(d: EstimateData, acceptedAlternateIds: string[]): { baseline: BaselineRow[]; materials: MaterialRow[]; valueCents: number } {
  const { sections, settings } = toPricingInput(d)
  const priced = priceEstimate(sections, settings).sections.filter((s) => !s.isAlternate || acceptedAlternateIds.includes(s.id))
  const labourAsMaterial = (sectionId: string, k: 'materialCostCents' | 'materialSellCents') =>
    sections.find((s) => s.id === sectionId)!.lines.reduce((a, l) => a + labourAsMaterialMoney(l, settings)[k], 0)
  const baseline = priced.map((s): BaselineRow => ({
    section_id: s.id, material_cost_cents: s.materialCostCents, labour_cost_cents: s.labourCostCents, labour_hours: s.labourHours,
    overhead_cents: s.overheadCents, material_sell_cents: s.materialSellCents, labour_sell_cents: s.labourSellCents, sell_cents: s.sellCents,
    labour_material_cost_cents: labourAsMaterial(s.id, 'materialCostCents'),
    labour_material_sell_cents: labourAsMaterial(s.id, 'materialSellCents'),
  }))
  const materials = priced
    .flatMap((s) => s.lines.flatMap((t) => {
      const parts = d.components.filter((c) => c.line_id === t.id).sort((a, b) => a.sort_order - b.sort_order)
      const rows = parts.length
        ? parts.map((c) => ({ ...c, quantity: roundToScale(t.materialQty * c.quantity_per, 4) }))
        : [{ ...d.lines.find((l) => l.id === t.id)!, quantity: t.materialQty }]
      return rows.filter((r) => r.device_type !== 'programming_labour').map((r) => ({ section_id: s.id, item_id: r.item_id,
        description: r.description, unit: r.unit, quantity: r.quantity, device_type: r.device_type, cable_kind: r.cable_kind }))
    }))
    .filter((m) => m.quantity !== 0) // a deduct (negative) stays
    .map((m, i): MaterialRow => ({ ...m, sort_order: i + 1 }))
  return { baseline, materials, valueCents: baseline.reduce((a, b) => a + b.sell_cents, 0) }
}
export type JobPayload = ReturnType<typeof buildJobPayload>

// What accept_project_to_jobs takes: one element per phase, in phase_no order, each exactly what accepting that phase
// alone would send (buildJobPayload); nothing is priced here. A type, so it passes as the RPC's Json argument.
export type ProjectPhasePayload = { estimate_id: string; alternate_ids: string[]; value_cents: number; baseline: BaselineRow[]; materials: MaterialRow[] }
export function buildProjectPayload(phases: { data: EstimateData; alternateIds: string[] }[]): ProjectPhasePayload[] {
  return [...phases].sort((a, b) => (a.data.estimate.phase_no ?? 0) - (b.data.estimate.phase_no ?? 0)).map(({ data, alternateIds }) => {
    const p = buildJobPayload(data, alternateIds)
    return { estimate_id: data.estimate.id, alternate_ids: alternateIds, value_cents: p.valueCents, baseline: p.baseline, materials: p.materials }
  })
}

// What Accept project sends: each phase as it is now, refused unless it is exactly what the dialog showed (same phases,
// same ticks, same numbers), so a phase added or repriced by someone else meanwhile is never accepted unseen.
// The message is the database's own for the same mismatch, so refusal() words it.
export const PHASES_CHANGED = "phases do not match the project's open phases"
type PhaseChoice = { data: EstimateData; alternateIds: string[] }
export function projectPayloadAsShown(shown: PhaseChoice[], fresh: PhaseChoice[]): ProjectPhasePayload[] {
  const sent = buildProjectPayload(fresh)
  if (JSON.stringify(sent) !== JSON.stringify(buildProjectPayload(shown))) throw new Error(PHASES_CHANGED)
  return sent
}
// crewTextWarnings over every phase, each with its proposal's scope text (required: the scope becomes the job's scope of work).
export const projectCrewTextWarnings = (phases: (PhaseChoice & { scope: string })[]) =>
  [...new Set(phases.flatMap((p) => crewTextWarnings(p.data, p.alternateIds, p.scope)))]

// Every field of every row, in order (buildJobPayload writes the keys in one order).
export const samePayload = (a: JobPayload, b: JobPayload) => JSON.stringify(a) === JSON.stringify(b)

// The estimate text the crew will see on the job that looks like a price: the title, the accepted section names
// (they become task titles), the material descriptions, then each line of the proposal's scope text (it becomes the
// job's scope of work; lines, so the warning shows the sentence with the figure, not a page of scope); each once, in that order.
export function crewTextWarnings(d: EstimateData, acceptedAlternateIds: string[], scopeText = ''): string[] {
  const { baseline, materials } = buildJobPayload(d, acceptedAlternateIds)
  const texts = [
    d.estimate.title,
    ...baseline.map((b) => d.sections.find((s) => s.id === b.section_id)!.name),
    ...materials.map((m) => m.description),
    ...scopeText.split('\n').map((l) => l.trim()),
  ]
  return [...new Set(texts.filter(priceLike))]
}
