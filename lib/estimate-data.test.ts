import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from './database.types'
import {
  acceptedValueCents, applyEdit, asProgramming, extraLabourEdits, fetchEstimateData, saveEdit, toPricingInput, valueToWrite, VersionLockedError, type MarkRow,
} from './estimate-data'
import { at, example as d, example, line, withTakeoff } from './estimate-fixture'
import { priceEstimate } from './pricing'
import type { Pt } from './takeoff/geometry'


// Resolves every chained query on a table to that table's result, the way PostgREST answers.
function stubDb(results: Record<string, unknown>) {
  const chain = (result: unknown): object => new Proxy(() => {}, {
    get: (_t, p) => (p === 'then' ? (ok: (v: unknown) => void) => ok(result) : () => chain(result)),
  })
  return { from: (table: string) => chain(results[table]), rpc: (fn: string) => chain(results[fn]) } as unknown as SupabaseClient<Database>
}
const unlocked = { data: { locked_at: null }, error: null }
const locked = { data: { locked_at: at }, error: null }

describe('estimate data', () => {
  it('orders sections and lines and attaches components', () => {
    expect(toPricingInput(d).sections.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(toPricingInput(d).sections[0].lines.map((l) => l.id)).toEqual(['l1', 'l2'])
    expect(toPricingInput(d).sections[1].lines[0].components).toHaveLength(3)
    expect(toPricingInput(d).sections[1].lines[0].components.map((c) => c.quantityPer)).toEqual([1, 1, 15])
  })
  it('reproduces the pricing worked example from database-shaped rows', () => {
    const { sections, settings } = toPricingInput(d)
    expect(priceEstimate(sections, settings).totalCents).toBe(623137)
  })
  it('passes the bid waste and difficulty, and a line difficulty, on to pricing', () => {
    const bid = { ...d, version: { ...d.version, material_waste_bp: 500, labour_difficulty: 1.25 } }
    const price = (data: typeof d) => { const { sections, settings } = toPricingInput(data); return priceEstimate(sections, settings).sections[0].lines[0] }
    expect(price(bid)).toMatchObject({ id: 'l1', materialQty: 12.6, labourHours: 22.5 })
    expect(price({ ...bid, lines: bid.lines.map((l) => ({ ...l, labour_difficulty: 2 })) }).labourHours).toBe(36)
  })
  it('marks an alternate accepted only on the current version', () => {
    expect(toPricingInput({ ...d, estimate: { ...d.estimate, accepted_alternate_ids: ['s2'] } }).sections[1].alternateAccepted).toBe(true)
    expect(toPricingInput({ ...d, isCurrent: false, estimate: { ...d.estimate, accepted_alternate_ids: ['s2'] } }).sections[1].alternateAccepted).toBe(false)
  })
  it('applies each kind of edit without mutating its input', () => {
    expect(applyEdit(d, { type: 'line.update', id: 'l1', patch: { quantity: 5 } }).lines.find((l) => l.id === 'l1')!.quantity).toBe(5)
    expect(d.lines.find((l) => l.id === 'l1')!.quantity).toBe(12)
    expect(applyEdit(d, { type: 'section.delete', id: 's2' }).lines.some((l) => l.section_id === 's2')).toBe(false)
    expect(applyEdit(d, { type: 'line.delete', id: 'l3' }).components).toHaveLength(0)
    expect(applyEdit(d, { type: 'rate.update', labourClassId: 'tech', costRateCents: 5000 }).rates.tech).toBe(5000)
  })
  it('applies an add only once, so a confirmed add that is still pending is not doubled', () => {
    const add = { type: 'line.add' as const, line: line({ id: 'l9', section_id: 's1', sort_order: 3 }), components: [] }
    expect(applyEdit(applyEdit(d, add), add).lines.filter((l) => l.id === 'l9')).toHaveLength(1)
  })
  it('treats an update that touched no rows on a locked version as locked', async () => {
    const db = stubDb({ estimate_lines: { data: [], error: null }, estimate_versions: locked })
    await expect(saveEdit(db, d, { type: 'line.update', id: 'l1', patch: { quantity: 5 } })).rejects.toBeInstanceOf(VersionLockedError)
  })
  it('treats an update that touched no rows on an open version as a missing row, not a lock', async () => {
    const db = stubDb({ estimate_lines: { data: [], error: null }, estimate_versions: unlocked })
    const p = saveEdit(db, d, { type: 'line.delete', id: 'l1' })
    await expect(p).rejects.toThrow('This row no longer exists')
    await expect(p).rejects.not.toBeInstanceOf(VersionLockedError)
  })
  it('treats a refused insert or upsert (42501) on a locked version as locked', async () => {
    const db = stubDb({
      estimate_labour_rates: { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } },
      estimate_versions: locked,
    })
    await expect(saveEdit(db, d, { type: 'rate.update', labourClassId: 'tech', costRateCents: 5000 })).rejects.toBeInstanceOf(VersionLockedError)
  })
  it('values an acceptance with and without the alternate', () => {
    expect(acceptedValueCents(d, [])).toBe(593188); expect(acceptedValueCents(d, ['s2'])).toBe(763515)
    expect(acceptedValueCents({ ...d, isCurrent: false }, ['s2'])).toBe(763515) // does not depend on what is stored
  })
  it('loads only a version that belongs to the estimate', async () => {
    // Tiny table fake that honours eq filters and single(), so a missing filter would show.
    const tables: Record<string, Record<string, unknown>[]> = {
      estimates: [{ ...d.estimate }],
      estimate_versions: [{ ...d.version, estimate_labour_rates: [] }, { ...d.version, id: 'v9', estimate_id: 'e2', estimate_labour_rates: [] }],
      estimate_sections: [], estimate_lines: [], takeoff_drawings: [], takeoff_sheet_states: [], takeoff_marks: [],
    }
    const query = (rows: Record<string, unknown>[]): object => ({
      select: () => query(rows), order: () => query(rows), range: () => query(rows),
      eq: (col: string, val: unknown) => query(rows.filter((r) => r[col] === val)),
      single: () => Promise.resolve(rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }),
      then: (ok: (v: unknown) => void) => ok({ data: rows, error: null }),
    })
    const db = { from: (t: string) => query(tables[t]) } as unknown as SupabaseClient<Database>
    await expect(fetchEstimateData(db, 'e1', 'v9')).rejects.toMatchObject({ code: 'PGRST116' })
    expect((await fetchEstimateData(db, 'e1', 'v1')).version.id).toBe('v1')
  })
})

describe('asProgramming', () => {
  it('a line or component whose item is Programming/labour is Programming/labour, as job_bom reads it', () => {
    const l = line({ id: 'p', section_id: d.sections[0].id, sort_order: 1, device_type: null })
    expect(asProgramming({ ...l, item: { device_type: 'programming_labour' } })).toEqual({ ...l, device_type: 'programming_labour' })
    expect(asProgramming({ ...l, device_type: 'camera', item: { device_type: 'programming_labour' } }).device_type).toBe('programming_labour')
    expect(asProgramming({ ...l, item: { device_type: 'camera' } })).toEqual(l)
    expect(asProgramming({ ...l, item: null })).toEqual(l)
    // so the job payload leaves its dollars out of the supervisor's material
    const t = toPricingInput({ ...d, lines: [asProgramming({ ...line({ id: 'q', section_id: d.sections[0].id, sort_order: 99, unit_cost_cents: 100 }), item: { device_type: 'programming_labour' } })] })
    expect(t.sections.flatMap((s) => s.lines).find((x) => x.id === 'q')?.labourAsMaterial).toBe(true)
  })
})

describe('takeoff in the estimate data', () => {
  const mark = (id: string, line_id: string, sheet_id: string, points: Pt[]): MarkRow => ({ id, created_at: at, version_id: 'v1', line_id, sheet_id, points })
  const marksGone = (lockedAt: string | null) => stubDb({ takeoff_marks: { data: [], error: null }, estimate_versions: { data: { locked_at: lockedAt }, error: null } })
  const upsert = vi.fn(() => ({ select: () => Promise.resolve({ data: [{ version_id: 'v1' }], error: null }) }))

  it('a new marker raises its line quantity', () => {
    const d = applyEdit({ ...example, sheets: withTakeoff.sheets }, { type: 'mark.add', mark: mark('m9', 'l1', 'sh1', [[1, 1]]) })
    expect(d.lines.find((l) => l.id === 'l1')!.quantity).toBe(1)
  })
  it('applying the same marker twice counts it once', () => {
    const e = { type: 'mark.add', mark: mark('m9', 'l1', 'sh2', [[1, 1]]) } as const
    expect(applyEdit(applyEdit(withTakeoff, e), e).lines.find((l) => l.id === 'l1')!.quantity).toBe(2)
  })
  it('a second run on another sheet adds its own feet', () =>
    expect(applyEdit(withTakeoff, { type: 'mark.add', mark: mark('m9', 'l2', 'sh2', [[0, 0], [0, 90]]) }).lines.find((l) => l.id === 'l2')!.quantity).toBe(144.72))
  it('removing the last marker leaves quantity 0 and keeps the style', () =>
    expect(applyEdit(withTakeoff, { type: 'mark.delete', id: 'm1' }).lines.find((l) => l.id === 'l1')).toMatchObject({ quantity: 0, takeoff_style: 0 }))
  it('deleting a line takes its marks with it', () => expect(applyEdit(withTakeoff, { type: 'line.delete', id: 'l1' }).marks.map((m) => m.id)).toEqual(['m2']))
  it('deleting a section takes the marks of all its lines', () => { // l1 and l2 sit in the same section of the fixture
    expect(applyEdit(withTakeoff, { type: 'section.delete', id: withTakeoff.lines.find((l) => l.id === 'l1')!.section_id }).marks).toEqual([])
  })
  it('a marker for a line that is gone changes nothing', () => {
    const d = applyEdit(withTakeoff, { type: 'line.delete', id: 'l1' })
    expect(applyEdit(d, { type: 'mark.add', mark: mark('m9', 'l1', 'sh1', [[1, 1]]) })).toBe(d)
  })
  it('setting a scale re-totals the runs on that sheet and keeps its done tick', () => {
    const done = applyEdit(withTakeoff, { type: 'sheet.done', sheetId: 'sh1', done: true })
    const d = applyEdit(done, { type: 'sheet.scale', sheetId: 'sh1', ftPerPt: 0.22222222 })
    expect(d.lines.find((l) => l.id === 'l2')!.quantity).toBe(244.44)
    expect(d.sheetStates.find((s) => s.sheet_id === 'sh1')).toMatchObject({ is_done: true, ft_per_pt: 0.22222222 })
  })
  it('every total follows a marker', () => {
    const { sections, settings } = toPricingInput(applyEdit(withTakeoff, { type: 'mark.add', mark: mark('m9', 'l1', 'sh1', [[2, 2]]) }))
    expect(priceEstimate(sections, settings).sections[0].lines.find((l) => l.id === 'l1')!.materialCostCents).toBe(2 * 18950)
  })
  it('a delete that finds nothing on an open version is already done', async () => {
    await expect(saveEdit(marksGone(null), withTakeoff, { type: 'mark.delete', id: 'm1' })).resolves.toBeUndefined()
  })
  it('a delete on a locked version is refused as locked', async () => {
    await expect(saveEdit(marksGone(at), withTakeoff, { type: 'mark.delete', id: 'm1' })).rejects.toBeInstanceOf(VersionLockedError)
  })
  it('a scale upsert sends only the scale', async () => {
    await saveEdit({ from: () => ({ upsert }) } as unknown as SupabaseClient<Database>, withTakeoff, { type: 'sheet.scale', sheetId: 'sh1', ftPerPt: 0.5 })
    expect(upsert).toHaveBeenCalledWith({ version_id: 'v1', sheet_id: 'sh1', ft_per_pt: 0.5 }, { onConflict: 'version_id,sheet_id' })
  })
})

describe('valueToWrite (the list value cache, written after saves and flushed on leaving)', () => {
  const open = { readOnly: false, saving: false, sell: 500, cached: 400 }
  it('writes the new sell of an open, idle, current version', () => expect(valueToWrite(open)).toBe(500))
  it('writes nothing while a save is still running', () => expect(valueToWrite({ ...open, saving: true })).toBeNull())
  it('writes nothing on a locked or old version', () => expect(valueToWrite({ ...open, readOnly: true })).toBeNull())
  it('writes nothing when the cache already matches', () => expect(valueToWrite({ ...open, cached: 500 })).toBeNull())
  it('writes nothing before the totals exist', () => expect(valueToWrite({ ...open, sell: undefined })).toBeNull())
})

describe('extraLabourEdits', () => {
  const classes: Database['public']['Tables']['labour_classes']['Row'][] = [
    { id: 'c-pm', created_at: at, name: 'Project Manager', cost_rate_cents: 8000, is_active: true, sort_order: 1 },
    { id: 'c-tech', created_at: at, name: 'Lead Tech', cost_rate_cents: 5000, is_active: true, sort_order: 2 },
    { id: 'c-off', created_at: at, name: 'Tech Inactive', cost_rate_cents: 4000, is_active: false, sort_order: 3 },
  ]

  it('adds Additional Labour section and line when no section exists yet', () => {
    const edits = extraLabourEdits(d, { hours: 2, label: 'After-hours cutover', classId: 'c-pm', classes })
    expect(edits).toHaveLength(2)
    expect(edits[0].type).toBe('section.add')
    expect(edits[1].type).toBe('line.add')
    if (edits[0].type === 'section.add' && edits[1].type === 'line.add') {
      expect(edits[0].section.name).toBe('Additional Labor')
      expect(edits[1].line.section_id).toBe(edits[0].section.id)
      expect(edits[1].line.labour_hours_per_unit).toBe(2)
      expect(edits[1].line.description).toBe('After-hours cutover')
      expect(edits[1].line.labour_class_id).toBe('c-pm')
      expect(edits[1].line.sort_order).toBe(1)
    }
  })

  it('reuses an existing non-alternate "additional labour" section (case-insensitive) and increments sort_order', () => {
    const existingSection = { ...d.sections[0], id: 's-add', name: 'additional labour', is_alternate: false, sort_order: 5 }
    const existingLine = line({ id: 'l-add', section_id: 's-add', sort_order: 4 })
    const withAdd = { ...d, sections: [...d.sections, existingSection], lines: [...d.lines, existingLine] }
    const edits = extraLabourEdits(withAdd, { hours: 3, label: '  ', classId: null, classes })
    expect(edits).toHaveLength(1)
    expect(edits[0].type).toBe('line.add')
    if (edits[0].type === 'line.add') {
      expect(edits[0].line.section_id).toBe('s-add')
      expect(edits[0].line.sort_order).toBe(5)
      expect(edits[0].line.description).toBe('Additional Labor')
      expect(edits[0].line.labour_class_id).toBe('c-tech')
    }
  })

  it('reuses an "Additional Labor" section too (the US spelling new sections get)', () => {
    const existingSection = { ...d.sections[0], id: 's-add', name: 'Additional Labor', is_alternate: false, sort_order: 5 }
    const withAdd = { ...d, sections: [...d.sections, existingSection] }
    const edits = extraLabourEdits(withAdd, { hours: 3, label: '', classId: null, classes })
    expect(edits.map((e) => e.type)).toEqual(['line.add'])
  })

  it('returns [] for 0, negative, or NaN hours', () => {
    expect(extraLabourEdits(d, { hours: 0, label: 'x', classId: null, classes })).toEqual([])
    expect(extraLabourEdits(d, { hours: -1, label: 'x', classId: null, classes })).toEqual([])
    expect(extraLabourEdits(d, { hours: Number.NaN, label: 'x', classId: null, classes })).toEqual([])
  })

  it('picks the active Tech class when classId is null', () => {
    const edits = extraLabourEdits(d, { hours: 1, label: 'Extra', classId: null, classes })
    const lineEdit = edits.find((e) => e.type === 'line.add')
    expect(lineEdit?.type).toBe('line.add')
    if (lineEdit?.type === 'line.add') {
      expect(lineEdit.line.labour_class_id).toBe('c-tech')
    }
  })
})
