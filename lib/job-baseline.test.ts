import { expect, it } from 'vitest'
import { acceptedValueCents } from './estimate-data'
import { example, line } from './estimate-fixture'
import { buildJobPayload, buildProjectPayload, crewTextWarnings, PHASES_CHANGED, projectCrewTextWarnings, projectPayloadAsShown, samePayload } from './job-baseline'
import type { EstimateData } from './estimate-data'

it('builds the baseline from base sections only when no alternate is ticked', () => {
  const p = buildJobPayload(example, [])
  expect(p.baseline).toEqual([{ section_id: 's1', material_cost_cents: 253855, labour_cost_cents: 139500, labour_hours: 31,
    overhead_cents: 39336, material_sell_cents: 363013, labour_sell_cents: 230175, sell_cents: 593188,
    labour_material_cost_cents: 0, labour_material_sell_cents: 0 }])
  expect(p.valueCents).toBe(593188)
})
it('adds a ticked alternate as its own row', () => {
  const p = buildJobPayload(example, ['s2'])
  expect(p.baseline.map((b) => b.section_id)).toEqual(['s1', 's2'])
  expect(p.baseline[1]).toMatchObject({ material_cost_cents: 78610, labour_cost_cents: 35100, labour_hours: 7.6, sell_cents: 170327 })
  expect(p.valueCents).toBe(763515)
})
it('always equals the value an acceptance records', () => {
  for (const ids of [[], ['s2']]) expect(buildJobPayload(example, ids).valueCents).toBe(acceptedValueCents(example, ids))
})
it('lists material with drops and waste, in section and line order', () =>
  expect(buildJobPayload(example, []).materials).toEqual([
    { section_id: 's1', item_id: null, description: '', unit: 'ea', quantity: 12, sort_order: 1, device_type: null, cable_kind: null },
    { section_id: 's1', item_id: null, description: '', unit: 'ea', quantity: 1430, sort_order: 2, device_type: null, cable_kind: null }]))
it('breaks an assembly into its parts', () =>
  expect(buildJobPayload(example, ['s2']).materials.slice(2).map((m) => m.quantity)).toEqual([4, 4, 60]))
it('applies the bid-wide material waste', () => {
  const d = { ...example, version: { ...example.version, material_waste_bp: 1000 } }
  expect(buildJobPayload(d, ['s2']).materials.map((m) => m.quantity)).toEqual([13.2, 1430, 4.4, 4.4, 66])
})
it('keeps a deduct line negative and drops a zero line', () => {
  const d = { ...example, lines: example.lines.map((l) => l.id === 'l1' ? { ...l, quantity: -2 } : l.id === 'l2' ? { ...l, quantity: 0, run_count: 0 } : l) }
  expect(buildJobPayload(d, []).materials.map((m) => m.quantity)).toEqual([-2])
})
// Review Focus 3: the check the Accept dialog runs after the job is made
it('tells an unchanged estimate from one edited in between', () => {
  const sent = buildJobPayload(example, ['s2'])
  expect(samePayload(sent, buildJobPayload(structuredClone(example), ['s2']))).toBe(true)
  const edited = { ...example, lines: example.lines.map((l) => l.id === 'l1' ? { ...l, quantity: 13 } : l) }
  expect(samePayload(sent, buildJobPayload(edited, ['s2']))).toBe(false)
})
it('lists crew-visible text that looks like a price', () => {
  const d = { ...example, estimate: { ...example.estimate, title: 'Head office CCTV' },
    sections: example.sections.map((s) => s.id === 's1' ? { ...s, name: 'CCTV +$4,200' } : { ...s, name: 'Alt $ 900' }),
    lines: example.lines.map((l) => l.id === 'l1' ? { ...l, description: 'Allowance $500' } : l.id === 'l2' ? { ...l, description: 'Cat6 23-4 plenum' } : l) }
  expect(crewTextWarnings(d, [])).toEqual(['CCTV +$4,200', 'Allowance $500']) // the unticked alternate is not copied, so not listed
  expect(crewTextWarnings(d, ['s2'])).toEqual(['CCTV +$4,200', 'Alt $ 900', 'Allowance $500'])
  expect(crewTextWarnings(example, ['s2'])).toEqual([])
})
it('lists a material priced per each', () => {
  const d = { ...example, lines: example.lines.map((l) => l.id === 'l1' ? { ...l, description: 'Camera 189.50 ea' } : l) }
  expect(crewTextWarnings(d, [])).toEqual(['Camera 189.50 ea'])
})
it('warns about a price in the scope of work', () => {
  expect(crewTextWarnings(example, [], 'Install 14 dome cameras\n Lump sum $18,400 as quoted \nLevels 1 and 2')).toEqual([...crewTextWarnings(example, []), 'Lump sum $18,400 as quoted'])
  expect(crewTextWarnings(example, [], 'Install 14 dome cameras')).toEqual(crewTextWarnings(example, []))
  expect(crewTextWarnings(example, [])).toEqual(crewTextWarnings(example, [], '')) // the built two-argument call is unchanged
})
const phase = (n: number, data: EstimateData): EstimateData => ({ ...data, estimate: { ...data.estimate, id: 'ph' + n, phase_no: n } })
it('builds one payload per phase, in phase order, each exactly what a single acceptance would send', () => {
  const out = buildProjectPayload([{ data: phase(2, example), alternateIds: ['s2'] }, { data: phase(1, example), alternateIds: [] }])
  expect(out.map((p) => [p.estimate_id, p.value_cents, p.alternate_ids])).toEqual([['ph1', 593188, []], ['ph2', 763515, ['s2']]])
  expect(out[1].baseline).toEqual(buildJobPayload(example, ['s2']).baseline); expect(out[1].materials).toEqual(buildJobPayload(example, ['s2']).materials)
})
// Accept project: what the dialog showed is what is sent, or nothing is
it('sends the phases as shown and refuses a phase added, dropped or repriced since', () => {
  const shown = [{ data: phase(1, example), alternateIds: [] }, { data: phase(3, example), alternateIds: ['s2'] }]
  expect(projectPayloadAsShown(shown, structuredClone(shown))).toEqual(buildProjectPayload(shown))
  const repriced = { ...phase(3, example), lines: example.lines.map((l) => l.id === 'l1' ? { ...l, quantity: 30 } : l) }
  for (const fresh of [[...shown, { data: phase(4, example), alternateIds: [] }], shown.slice(0, 1), [shown[0], { data: repriced, alternateIds: ['s2'] }]])
    expect(() => projectPayloadAsShown(shown, fresh)).toThrow(PHASES_CHANGED)
})
it('warns about a price in any phase\'s scope of work', () =>
  expect(projectCrewTextWarnings([{ data: phase(1, example), alternateIds: [], scope: 'Install 14 dome cameras' },
    { data: phase(2, example), alternateIds: [], scope: 'Install 14 cameras, $4,200 allowance' }])).toEqual(['Install 14 cameras, $4,200 allowance']))
// Review Focus 1: Programming/labour priced as material is counted apart and never sent as job material
it('counts a Programming/labour line apart and leaves it out of the material', () => {
  const d: EstimateData = { ...example, lines: [
    ...example.lines.map((l) => l.id === 'l1' ? { ...l, device_type: 'camera' as const } : l),
    line({ id: 'l4', section_id: 's1', sort_order: 3, description: 'Programming', quantity: 2, unit_cost_cents: 15000, device_type: 'programming_labour' }),
  ] }
  const p = buildJobPayload(d, [])
  expect(p.baseline[0]).toMatchObject({ labour_material_cost_cents: 30000, labour_material_sell_cents: 42900 })
  expect(p.materials.find((m) => m.quantity === 12)).toMatchObject({ device_type: 'camera', cable_kind: null })
  expect(p.materials.map((m) => m.description)).not.toContain('Programming')
  expect(p.materials).toHaveLength(2)
})
