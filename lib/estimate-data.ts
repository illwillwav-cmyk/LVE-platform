import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'
import { priceEstimate, type EstimateSettings, type EstimateTotals, type Money, type SectionInput } from '@/lib/pricing'
import type { Pt } from '@/lib/takeoff/geometry'
import { takeoffQuantity } from '@/lib/takeoff/quantity'

type Row<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']
export type LineRow = Row<'estimate_lines'>
export type SectionRow = Row<'estimate_sections'>
export type ComponentRow = Row<'estimate_line_components'>
export type VersionRow = Row<'estimate_versions'>
export type EstimateRow = Row<'estimates'>
export type DrawingRow = Row<'takeoff_drawings'>
export type SheetRow = Row<'takeoff_sheets'>
export type SheetStateRow = Row<'takeoff_sheet_states'>
export type MarkRow = Omit<Row<'takeoff_marks'>, 'points'> & { points: Pt[] }

export interface EstimateData {
  estimate: EstimateRow & { customer: { name: string; company_name: string } | null; property: Row<'properties'> | null }
  version: VersionRow
  isCurrent: boolean
  versions: { id: string; version_no: number; locked_at: string | null }[]
  rates: Record<string, number>
  sections: SectionRow[]
  lines: LineRow[]
  components: ComponentRow[]
  drawings: DrawingRow[] // of the estimate, oldest first
  sheets: SheetRow[] // of those drawings, by drawing then page
  sheetStates: SheetStateRow[] // of this version
  marks: MarkRow[] // of this version
}

export const estimateKey = (estimateId: string, versionId?: string) => ['estimate', estimateId, versionId ?? 'current'] as const

export class VersionLockedError extends Error {
  constructor() {
    super('This version is locked')
  }
}

const check = <T>({ data, error }: { data: T | null; error: PostgrestError | null }): T => {
  if (error) throw error
  return data as T
}

export async function fetchEstimateData(db: SupabaseClient<Database>, estimateId: string, versionId?: string): Promise<EstimateData> {
  const [estimate, versions] = await Promise.all([
    db.from('estimates').select('*, customer:customers(name, company_name), property:properties(*)').eq('id', estimateId).single().then(check),
    db.from('estimate_versions').select('id, version_no, locked_at').eq('estimate_id', estimateId).order('version_no').then(check),
  ])
  const vid = versionId ?? estimate.current_version_id
  if (!vid) throw new Error('This estimate has no version')
  const [version, sections, lineRows, drawingRows, sheetStates, marks] = await Promise.all([
    // Only a version of this estimate: a ?version= from another estimate fails to load.
    db.from('estimate_versions').select('*, estimate_labour_rates(*)').eq('id', vid).eq('estimate_id', estimateId).single().then(check),
    db.from('estimate_sections').select('*').eq('version_id', vid).then(check),
    // Components come embedded in their line, so paging the lines pages them too.
    // With each item's type: see asProgramming.
    fetchAll((from, to) => db.from('estimate_lines').select('*, item:items(device_type), estimate_line_components(*, item:items(device_type))')
      .eq('version_id', vid).order('id').range(from, to)),
    db.from('takeoff_drawings').select('*, takeoff_sheets(*)').eq('estimate_id', estimateId)
      .order('created_at').order('id').order('page_no', { referencedTable: 'takeoff_sheets' }).then(check),
    fetchAll((from, to) => db.from('takeoff_sheet_states').select('*').eq('version_id', vid).order('sheet_id').range(from, to)),
    fetchAll((from, to) => db.from('takeoff_marks').select('*').eq('version_id', vid).order('id').range(from, to)),
  ])
  const { estimate_labour_rates: rates, ...versionRow } = version
  return {
    estimate,
    version: versionRow,
    isCurrent: vid === estimate.current_version_id,
    versions,
    rates: Object.fromEntries(rates.map((r) => [r.labour_class_id, r.cost_rate_cents])),
    sections,
    lines: lineRows.map(({ estimate_line_components: _components, ...l }) => (void _components, asProgramming(l))),
    components: lineRows.flatMap((l) => l.estimate_line_components.map(asProgramming)),
    drawings: drawingRows.map(({ takeoff_sheets: _sheets, ...dr }) => (void _sheets, dr)),
    sheets: drawingRows.flatMap((dr) => dr.takeoff_sheets),
    sheetStates,
    marks: marks as MarkRow[], // points is always [[x, y], ...]: the table's check and the app's writes keep it so
  }
}

// A line or component whose item is Programming/labour is Programming/labour, whatever type it was copied with (an
// item confirmed after a version was locked): so pricing, the job payload and job_bom agree on the labour dollars.
export function asProgramming<T extends { device_type: LineRow['device_type']; item: { device_type: LineRow['device_type'] } | null }>(
  { item, ...r }: T): Omit<T, 'item'> {
  return item?.device_type === 'programming_labour' ? { ...r, device_type: 'programming_labour' } : r
}

const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order

// Reads only what pricing needs, so a batch read (lib/dashboard.ts) can price versions it hasn't fully loaded.
export type PricingData = Pick<EstimateData, 'version' | 'isCurrent' | 'rates' | 'sections' | 'lines' | 'components'> & {
  estimate: Pick<EstimateRow, 'accepted_alternate_ids'>
}

export function toPricingInput(d: PricingData): { sections: SectionInput[]; settings: EstimateSettings } {
  const v = d.version
  return {
    settings: {
      materialMarkupBp: v.material_markup_bp, labourMarkupBp: v.labour_markup_bp, overheadBp: v.overhead_bp,
      taxBp: v.tax_bp, taxLabour: v.tax_labour, cableWasteBp: v.cable_waste_bp,
      materialWasteBp: v.material_waste_bp, labourDifficulty: v.labour_difficulty,
      defaultLabourClassId: v.default_labour_class_id, labourRatesCents: d.rates,
    },
    sections: [...d.sections].sort(bySort).map((s) => ({
      id: s.id,
      isAlternate: s.is_alternate,
      alternateAccepted: d.isCurrent && d.estimate.accepted_alternate_ids.includes(s.id),
      lines: d.lines.filter((l) => l.section_id === s.id).sort(bySort).map((l) => ({
        id: l.id, measure: l.measure, quantity: l.quantity,
        runCount: l.run_count, dropPerRun: l.drop_per_run, wasteBp: l.waste_bp,
        unitCostCents: l.unit_cost_cents, labourHoursPerUnit: l.labour_hours_per_unit, labourClassId: l.labour_class_id,
        labourRateCents: l.labour_rate_cents, materialMarkupBp: l.material_markup_bp, labourMarkupBp: l.labour_markup_bp,
        labourDifficulty: l.labour_difficulty, labourAsMaterial: l.device_type === 'programming_labour',
        components: d.components.filter((c) => c.line_id === l.id).sort(bySort).map((c) => ({
          quantityPer: c.quantity_per, unitCostCents: c.unit_cost_cents,
          labourHoursPerUnit: c.labour_hours_per_unit, labourClassId: c.labour_class_id,
          labourAsMaterial: c.device_type === 'programming_labour',
        })),
      })),
    })),
  }
}

// Sell before tax of the base sections plus the given alternates: the value an acceptance records.
export function acceptedValueCents(d: EstimateData, acceptedAlternateIds: string[]): number {
  const { sections, settings } = toPricingInput(d)
  return priceEstimate(sections.map((s) => ({ ...s, alternateAccepted: acceptedAlternateIds.includes(s.id) })), settings).selected.sellCents
}

export type EstimateEdit =
  | { type: 'line.add'; line: LineRow; components: ComponentRow[] } // components non-empty ⇒ saved with add_assembly_line
  | { type: 'line.update'; id: string; patch: Partial<LineRow> }
  | { type: 'line.delete'; id: string }
  | { type: 'component.update'; id: string; patch: Partial<ComponentRow> }
  | { type: 'section.add'; section: SectionRow }
  | { type: 'section.update'; id: string; patch: Partial<SectionRow> }
  | { type: 'section.delete'; id: string }
  | { type: 'settings.update'; patch: Partial<VersionRow> }
  | { type: 'rate.update'; labourClassId: string; costRateCents: number }
  | { type: 'estimate.update'; patch: Partial<EstimateRow> } // header fields: title, customer, site, bid due date, estimator
  | { type: 'mark.add'; mark: MarkRow }
  | { type: 'mark.update'; id: string; points: Pt[] }
  | { type: 'mark.delete'; id: string }
  | { type: 'sheet.scale'; sheetId: string; ftPerPt: number }
  | { type: 'sheet.done'; sheetId: string; done: boolean }
  | { type: 'sheet.rotate'; id: string; rotation: 0 | 90 | 180 | 270 }

const patchById = <T extends { id: string }>(rows: T[], id: string, patch: Partial<T>) =>
  rows.map((r) => (r.id === id ? { ...r, ...patch } : r))

// The database keeps a takeoff-fed line's quantity equal to its marks; this mirrors it on screen (takeoff_quantity in SQL).
function retotal(d: EstimateData, lineIds: Set<string>): EstimateData {
  const ftPerPt = Object.fromEntries(d.sheetStates.map((s) => [s.sheet_id, s.ft_per_pt]))
  return {
    ...d,
    lines: d.lines.map((l) => (lineIds.has(l.id)
      ? { ...l, quantity: takeoffQuantity(l.measure, d.marks.filter((m) => m.line_id === l.id), ftPerPt) } : l)),
  }
}

function setSheetState(d: EstimateData, sheetId: string, patch: Partial<SheetStateRow>): EstimateData {
  const has = d.sheetStates.some((s) => s.sheet_id === sheetId)
  return {
    ...d,
    sheetStates: has
      ? d.sheetStates.map((s) => (s.sheet_id === sheetId ? { ...s, ...patch } : s))
      : [...d.sheetStates, { version_id: d.version.id, sheet_id: sheetId, ft_per_pt: null, is_done: false, ...patch }],
  }
}

// Pure and idempotent: an add whose row is already there changes nothing.
export function applyEdit(d: EstimateData, e: EstimateEdit): EstimateData {
  switch (e.type) {
    case 'line.add':
      return d.lines.some((l) => l.id === e.line.id) ? d : { ...d, lines: [...d.lines, e.line], components: [...d.components, ...e.components] }
    case 'line.update':
      return { ...d, lines: patchById(d.lines, e.id, e.patch) }
    case 'line.delete':
      return {
        ...d,
        lines: d.lines.filter((l) => l.id !== e.id),
        components: d.components.filter((c) => c.line_id !== e.id),
        marks: d.marks.filter((m) => m.line_id !== e.id),
      }
    case 'component.update':
      return { ...d, components: patchById(d.components, e.id, e.patch) }
    case 'section.add':
      return d.sections.some((s) => s.id === e.section.id) ? d : { ...d, sections: [...d.sections, e.section] }
    case 'section.update':
      return { ...d, sections: patchById(d.sections, e.id, e.patch) }
    case 'section.delete': {
      const gone = new Set(d.lines.filter((l) => l.section_id === e.id).map((l) => l.id))
      return {
        ...d,
        sections: d.sections.filter((s) => s.id !== e.id),
        lines: d.lines.filter((l) => !gone.has(l.id)),
        components: d.components.filter((c) => !gone.has(c.line_id)),
        marks: d.marks.filter((m) => !gone.has(m.line_id)),
      }
    }
    case 'settings.update':
      return { ...d, version: { ...d.version, ...e.patch } }
    case 'rate.update':
      return { ...d, rates: { ...d.rates, [e.labourClassId]: e.costRateCents } }
    case 'estimate.update':
      return { ...d, estimate: { ...d.estimate, ...e.patch } }
    case 'mark.add':
      if (d.marks.some((m) => m.id === e.mark.id) || !d.lines.some((l) => l.id === e.mark.line_id)) return d
      return retotal({ ...d, marks: [...d.marks, e.mark] }, new Set([e.mark.line_id]))
    case 'mark.update': {
      const mark = d.marks.find((m) => m.id === e.id)
      if (!mark) return d
      return retotal({ ...d, marks: patchById(d.marks, e.id, { points: e.points }) }, new Set([mark.line_id]))
    }
    case 'mark.delete': {
      const mark = d.marks.find((m) => m.id === e.id)
      if (!mark) return d
      return retotal({ ...d, marks: d.marks.filter((m) => m.id !== e.id) }, new Set([mark.line_id]))
    }
    case 'sheet.scale': {
      const length = new Set(d.lines.filter((l) => l.measure === 'length').map((l) => l.id))
      const fed = d.marks.filter((m) => m.sheet_id === e.sheetId && length.has(m.line_id)).map((m) => m.line_id)
      return retotal(setSheetState(d, e.sheetId, { ft_per_pt: e.ftPerPt }), new Set(fed))
    }
    case 'sheet.done':
      return setSheetState(d, e.sheetId, { is_done: e.done })
    case 'sheet.rotate':
      return { ...d, sheets: patchById(d.sheets, e.id, { rotation: e.rotation }) }
  }
}

// estimates.value_cents caches the selected sell for lists. It may be written only for the current, unlocked
// version, once every save has finished, and only when it differs: the sell to write, or null.
export function valueToWrite(s: { readOnly: boolean; saving: boolean; sell: number | undefined; cached: number | undefined }): number | null {
  return s.readOnly || s.saving || s.sell === undefined || s.sell === s.cached ? null : s.sell
}

// A locked version shows up two ways: an insert or upsert is refused with 42501, and an update or
// delete is filtered out by RLS and changes no rows without an error. Either way the version's own
// locked_at decides (ruling R2-AMENDED): zero rows on an open version means the row is gone.
class RowGoneError extends Error {
  constructor() {
    super('This row no longer exists')
  }
}

async function refused(db: SupabaseClient<Database>, versionId: string): Promise<Error> {
  const { data, error } = await db.from('estimate_versions').select('locked_at').eq('id', versionId).single()
  if (error) return error
  return data.locked_at ? new VersionLockedError() : new RowGoneError()
}

async function write(db: SupabaseClient<Database>, d: EstimateData, q: PromiseLike<{ data: unknown[] | null; error: PostgrestError | null }>) {
  const { data, error } = await q
  if (error && error.code !== '42501') throw error
  if (error || !data?.length) throw await refused(db, d.version.id)
}

export async function saveEdit(db: SupabaseClient<Database>, d: EstimateData, e: EstimateEdit): Promise<void> {
  switch (e.type) {
    case 'line.add':
      if (e.components.length === 0) return write(db, d, db.from('estimate_lines').insert(e.line).select('id'))
      {
        const { error } = await db.rpc('add_assembly_line', { p_line: e.line, p_components: e.components })
        if (error?.code === '42501') throw await refused(db, d.version.id)
        if (error) throw error
      }
      return
    case 'line.update':
      return write(db, d, db.from('estimate_lines').update(e.patch).eq('id', e.id).select('id'))
    case 'line.delete':
      return write(db, d, db.from('estimate_lines').delete().eq('id', e.id).select('id'))
    case 'component.update':
      return write(db, d, db.from('estimate_line_components').update(e.patch).eq('id', e.id).select('id'))
    case 'section.add':
      return write(db, d, db.from('estimate_sections').insert(e.section).select('id'))
    case 'section.update':
      return write(db, d, db.from('estimate_sections').update(e.patch).eq('id', e.id).select('id'))
    case 'section.delete':
      return write(db, d, db.from('estimate_sections').delete().eq('id', e.id).select('id'))
    case 'settings.update':
      return write(db, d, db.from('estimate_versions').update(e.patch).eq('id', d.version.id).select('id'))
    case 'rate.update':
      // Upsert (ruling R2): a class with no rate row on this version gets one.
      return write(db, d,
        db.from('estimate_labour_rates')
          .upsert({ version_id: d.version.id, labour_class_id: e.labourClassId, cost_rate_cents: e.costRateCents })
          .select('version_id'),
      )
    case 'estimate.update': {
      // The estimate row is not part of a version, so no rows back is a plain failure, not a lock.
      const { data, error } = await db.from('estimates').update(e.patch).eq('id', d.estimate.id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not saved')
      return
    }
    case 'mark.add':
      return write(db, d, db.from('takeoff_marks').insert(e.mark).select('id'))
    case 'mark.update':
      return write(db, d, db.from('takeoff_marks').update({ points: e.points }).eq('id', e.id).select('id'))
    case 'mark.delete':
      // Zero rows on an open version: someone else already removed it, which is what this edit wanted.
      return write(db, d, db.from('takeoff_marks').delete().eq('id', e.id).select('id'))
        .catch((err) => { if (!(err instanceof RowGoneError)) throw err })
    case 'sheet.scale':
      return write(db, d, db.from('takeoff_sheet_states')
        .upsert({ version_id: d.version.id, sheet_id: e.sheetId, ft_per_pt: e.ftPerPt }, { onConflict: 'version_id,sheet_id' }).select('version_id'))
    case 'sheet.done':
      return write(db, d, db.from('takeoff_sheet_states')
        .upsert({ version_id: d.version.id, sheet_id: e.sheetId, is_done: e.done }, { onConflict: 'version_id,sheet_id' }).select('version_id'))
    case 'sheet.rotate': {
      // A sheet belongs to the drawing, not the version (allowed on a locked one), so no rows back is a plain failure.
      const { data, error } = await db.from('takeoff_sheets').update({ rotation: e.rotation }).eq('id', e.id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not saved')
    }
  }
}

// The Summary tab and the Summary sheet show these rows, so the two cannot drift apart. Tax and Total have no breakdown (m is null).
export interface SummaryRow { label: string; m: Money | null; sellCents: number }
export function summaryRows(d: EstimateData, totals: EstimateTotals): SummaryRow[] {
  const named = [...d.sections].sort(bySort).map((s) => ({ s, t: totals.sections.find((t) => t.id === s.id)! }))
  const name = (s: SectionRow) => s.name || 'Untitled section'
  const accepted = (s: SectionRow) => (d.isCurrent && d.estimate.accepted_alternate_ids.includes(s.id) ? ' (accepted)' : '')
  return [
    ...named.filter(({ s }) => !s.is_alternate).map(({ s, t }) => ({ label: name(s), m: t, sellCents: t.sellCents })),
    { label: 'Base total', m: totals.base, sellCents: totals.base.sellCents },
    ...named.filter(({ s }) => s.is_alternate).map(({ s, t }) => ({ label: `Alternate: ${name(s)}${accepted(s)}`, m: t, sellCents: t.sellCents })),
    { label: 'Tax', m: null, sellCents: totals.taxCents },
    { label: 'Total', m: null, sellCents: totals.totalCents },
  ]
}

export type LabourClassRow = Database['public']['Tables']['labour_classes']['Row']

export function extraLabourEdits(
  data: EstimateData,
  a: { hours: number; label: string; classId: string | null; classes: LabourClassRow[] },
): EstimateEdit[] {
  if (!Number.isFinite(a.hours) || a.hours <= 0) return []
  const activeClasses = a.classes.filter((c) => c.is_active)
  const defaultClass = activeClasses.find((c) => /tech/i.test(c.name)) ?? activeClasses[0] ?? null
  const chosenClassId = a.classId || defaultClass?.id || null
  const sections = [...data.sections].sort((x, y) => x.sort_order - y.sort_order)
  const existing = sections.find((s) => !s.is_alternate && /^additional labou?r$/.test(s.name.trim().toLowerCase()))   // labour: sections named before the US spelling
  const sectionId = existing?.id ?? crypto.randomUUID()
  const edits: EstimateEdit[] = []
  if (!existing) {
    const section: SectionRow = {
      id: sectionId, created_at: new Date().toISOString(), version_id: data.version.id, name: 'Additional Labor',
      sort_order: (sections.at(-1)?.sort_order ?? 0) + 1, is_alternate: false, kind: 'other', uses_existing_cabling: false,
      door_hardware_by_others: false,
    }
    edits.push({ type: 'section.add', section })
  }
  const sectionLines = data.lines.filter((l) => l.section_id === sectionId)
  const nextSort = sectionLines.reduce((m, l) => Math.max(m, l.sort_order), 0) + 1
  const line: LineRow = {
    id: crypto.randomUUID(), created_at: new Date().toISOString(), version_id: data.version.id, section_id: sectionId,
    sort_order: nextSort, item_id: null, assembly_id: null, takeoff_item_id: null, takeoff_style: null,
    description: a.label.trim() || 'Additional Labor', unit: 'ea', measure: 'count',
    quantity: 1, run_count: null, drop_per_run: null, waste_bp: null, unit_cost_cents: 0,
    labour_hours_per_unit: a.hours, labour_class_id: chosenClassId, labour_rate_cents: null,
    material_markup_bp: null, labour_markup_bp: null, labour_difficulty: null, device_type: 'other', cable_kind: null, device_style: null,
  }
  edits.push({ type: 'line.add', line, components: [] })
  return edits
}
