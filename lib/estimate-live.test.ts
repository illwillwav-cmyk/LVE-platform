import { describe, expect, it } from 'vitest'
import { applyEdit, type EstimateData, type EstimateEdit } from './estimate-data'
import { mergeChange, ownWrite, OwnWrites, rowKey, type Change } from './estimate-live'
import { example as d, line, section } from './estimate-fixture'

const l1 = d.lines.find((l) => l.id === 'l1')!
const upd = (table: Change['table'], row: object): Change => ({ table, eventType: 'UPDATE', new: row as Record<string, unknown>, old: {} })
const ins = (table: Change['table'], row: object): Change => ({ table, eventType: 'INSERT', new: row as Record<string, unknown>, old: {} })
const del = (table: Change['table'], old: object): Change => ({ table, eventType: 'DELETE', new: {}, old: old as Record<string, unknown> })
const qty = (x: EstimateData | 'reload', id = 'l1') => (x as EstimateData).lines.find((l) => l.id === id)?.quantity

describe('mergeChange', () => {
  it('updates a line in place from the full row', () => {
    const out = mergeChange(d, upd('estimate_lines', { ...l1, quantity: 7, description: 'Dome' })) as EstimateData
    expect(qty(out)).toBe(7)
    expect(out.lines.find((l) => l.id === 'l1')!.description).toBe('Dome')
    expect(qty(d)).toBe(12) // input untouched
  })
  it('ignores rows of another version', () => {
    expect(mergeChange(d, upd('estimate_lines', { ...l1, version_id: 'v2', quantity: 7 }))).toBe(d)
    expect(mergeChange(d, ins('estimate_sections', section('s9', 9, false, { version_id: 'v2' })))).toBe(d)
    expect(mergeChange(d, upd('estimate_versions', { ...d.version, id: 'v2', tax_bp: 1 }))).toBe(d)
  })
  it('adds a new line, and treats an insert of a line already there (an own add coming back) as nothing', () => {
    const l9 = line({ id: 'l9', section_id: 's1', sort_order: 3 })
    const out = mergeChange(d, ins('estimate_lines', l9)) as EstimateData
    expect(out.lines.map((l) => l.id)).toContain('l9')
    expect(mergeChange(out, ins('estimate_lines', { ...l9, quantity: 99 }))).toBe(out)
  })
  it('deletes a line with its components and marks; a delete of a row not on screen changes nothing', () => {
    const out = mergeChange(d, del('estimate_lines', { id: 'l3' })) as EstimateData
    expect(out.lines.some((l) => l.id === 'l3')).toBe(false)
    expect(out.components).toHaveLength(0)
    expect(mergeChange(d, del('estimate_lines', { id: 'elsewhere' }))).toBe(d)
    expect(mergeChange(d, del('estimate_line_components', { id: 'elsewhere' }))).toBe(d)
  })
  it('deletes a section with its lines', () => {
    const out = mergeChange(d, del('estimate_sections', { id: 's1' })) as EstimateData
    expect(out.sections.map((s) => s.id)).toEqual(['s2'])
    expect(out.lines.some((l) => l.section_id === 's1')).toBe(false)
  })
  it('merges components only for lines on screen', () => {
    const c = d.components[0]
    expect((mergeChange(d, upd('estimate_line_components', { ...c, quantity_per: 3 })) as EstimateData).components[0].quantity_per).toBe(3)
    expect(mergeChange(d, ins('estimate_line_components', { ...c, id: 'cx', line_id: 'other' }))).toBe(d)
    expect((mergeChange(d, del('estimate_line_components', { id: c.id })) as EstimateData).components).toHaveLength(2)
  })
  it('merges settings, a lock, rates and the header', () => {
    const locked = mergeChange(d, upd('estimate_versions', { ...d.version, tax_bp: 900, locked_at: '2026-12-02T00:00:00Z' })) as EstimateData
    expect(locked.version.tax_bp).toBe(900)
    expect(locked.versions[0].locked_at).toBe('2026-12-02T00:00:00Z')
    expect((mergeChange(d, ins('estimate_labour_rates', { version_id: 'v1', labour_class_id: 'lead', cost_rate_cents: 6000 })) as EstimateData).rates.lead).toBe(6000)
    expect((mergeChange(d, del('estimate_labour_rates', { version_id: 'v1', labour_class_id: 'tech' })) as EstimateData).rates).not.toHaveProperty('tech')
    const titled = mergeChange(d, upd('estimates', { ...d.estimate, customer: undefined, property: undefined, title: 'New' })) as EstimateData
    expect(titled.estimate.title).toBe('New')
  })
  it('asks for a reload when another version became current, the customer changed, or the estimate went', () => {
    const { customer: _c, property: _p, ...row } = d.estimate
    void _c; void _p
    expect(mergeChange(d, upd('estimates', { ...row, current_version_id: 'v2' }))).toBe('reload')
    expect(mergeChange(d, upd('estimates', { ...row, customer_id: 'c2' }))).toBe('reload')
    expect(mergeChange(d, upd('estimates', { ...row, customer_id: 'c2' }), new Set(['customer_id']))).not.toBe('reload')
    expect(mergeChange(d, del('estimates', { id: 'e1' }))).toBe('reload')
  })
  it('keeps a Programming/labour line so when the change carries the type it was copied with', () => {
    const prog = { ...d, lines: d.lines.map((l) => (l.id === 'l1' ? { ...l, device_type: 'programming_labour' as const } : l)) }
    const out = mergeChange(prog, upd('estimate_lines', { ...l1, device_type: 'other', quantity: 3 })) as EstimateData
    expect(out.lines.find((l) => l.id === 'l1')!.device_type).toBe('programming_labour')
  })
  it('leaves protected fields as they are', () => {
    const out = mergeChange(d, upd('estimate_lines', { ...l1, quantity: 7, description: 'Dome' }), new Set(['quantity'])) as EstimateData
    expect(qty(out)).toBe(12)
    expect(out.lines.find((l) => l.id === 'l1')!.description).toBe('Dome')
  })
})

describe('own echo', () => {
  // The editor's cache: a save folds its edit in on success; Realtime then sends the row back.
  function session() {
    const own = new OwnWrites()
    let cache = d
    return {
      own,
      get cache() { return cache },
      save(e: EstimateEdit, now = 0) { own.add(ownWrite(cache, e), now); cache = applyEdit(cache, e) },
      hear(c: Change, now = 0) {
        const { echo, protect } = own.take(rowKey(c.table, c.new), now)
        const next = mergeChange(cache, c, protect)
        if (next !== 'reload') cache = next
        return echo
      },
    }
  }

  it('two quick edits of one cell never flicker back to the first', () => {
    const s = session()
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 5 } })
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 6 } })
    expect(s.hear(upd('estimate_lines', { ...l1, quantity: 5 }))).toBe(true)
    expect(qty(s.cache)).toBe(6)
    expect(s.hear(upd('estimate_lines', { ...l1, quantity: 6 }))).toBe(true)
    expect(qty(s.cache)).toBe(6)
  })
  it('a remote edit after one’s own echo is shown', () => {
    const s = session()
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 5 } })
    s.hear(upd('estimate_lines', { ...l1, quantity: 5 }))
    expect(s.hear(upd('estimate_lines', { ...l1, quantity: 8 }))).toBe(false)
    expect(qty(s.cache)).toBe(8)
  })
  it('another field changed by someone else while an own save is coming is merged', () => {
    const s = session()
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 5 } })
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 6 } })
    s.hear(upd('estimate_lines', { ...l1, quantity: 5, description: 'Theirs' }))
    expect(s.cache.lines.find((l) => l.id === 'l1')!.description).toBe('Theirs')
    expect(qty(s.cache)).toBe(6)
  })
  it('the last change of a row always lands in full, so the screen ends where the database is', () => {
    const s = session()
    s.save({ type: 'line.update', id: 'l1', patch: { quantity: 5 } })
    s.hear(upd('estimate_lines', { ...l1, quantity: 9 })) // someone else's, taken as the echo
    s.hear(upd('estimate_lines', { ...l1, quantity: 9 }))
    expect(qty(s.cache)).toBe(9)
  })
  it('forgets a failed save and an echo that never came', () => {
    const own = new OwnWrites()
    const w = own.add(ownWrite(d, { type: 'line.update', id: 'l1', patch: { quantity: 5 } }), 0)
    own.remove(w)
    expect(own.take('estimate_lines:l1', 0).echo).toBe(false)
    own.add(ownWrite(d, { type: 'line.update', id: 'l1', patch: { quantity: 5 } }), 0)
    expect(own.take('estimate_lines:l1', 11_000).echo).toBe(false)
  })
  it('own adds and deletes come back as no-ops', () => {
    const s = session()
    const l9 = line({ id: 'l9', section_id: 's1', sort_order: 3 })
    s.save({ type: 'line.add', line: l9, components: [] })
    const before = s.cache
    s.hear(ins('estimate_lines', l9))
    expect(s.cache).toBe(before)
    s.save({ type: 'line.delete', id: 'l9' })
    const after = s.cache
    s.hear(del('estimate_lines', { id: 'l9' }))
    expect(s.cache).toBe(after)
  })
  it('names the row of each kind of own save', () => {
    expect(ownWrite(d, { type: 'rate.update', labourClassId: 'tech', costRateCents: 1 })).toEqual({ key: 'estimate_labour_rates:v1:tech', fields: ['cost_rate_cents'] })
    expect(ownWrite(d, { type: 'settings.update', patch: { tax_bp: 1 } })).toEqual({ key: 'estimate_versions:v1', fields: ['tax_bp'] })
    expect(ownWrite(d, { type: 'line.delete', id: 'l1' })).toBeNull()
    expect(rowKey('estimate_labour_rates', { version_id: 'v1', labour_class_id: 'tech' })).toBe('estimate_labour_rates:v1:tech')
  })
})
