import { describe, expect, it } from 'vitest'
import type { CheckRule, Dismissal } from './check-rules'
import { cableHint, cableHintFeet, deviceCounts, runChecks, type CatalogueFacts, type CheckResult } from './checks'
import type { DeviceType } from './device-types'
import { toPricingInput, type ComponentRow, type EstimateData, type LineRow, type MarkRow } from './estimate-data'
import { at, comp, example, line, section } from './estimate-fixture'
import type { HouseStandards } from './house-standards'
import { priceEstimate } from './pricing'

const standards: HouseStandards = {
  cable_ft_per_camera: 150, cable_ft_per_wap: 150, cable_ft_per_drop: 150, cable_ft_per_reader: 150, service_loop_ft: 10,
  default_cable_waste_bp: 1000, default_material_waste_bp: 0, default_material_markup_bp: 3000, margin_floor_bp: 2000,
}
const params: Record<number, Record<string, number>> = {
  13: { feet: 500 }, 19: { max_feet: 290 }, 25: { factor: 3 }, 26: { max_cents_per_ft: 500, min_feet: 50 }, 27: { below_pct: 30 },
}
const starter = (n: number, o: Partial<CheckRule> = {}): CheckRule => ({
  id: `r${n}`, starter_no: n, enabled: true, severity: [8, 13, 17, 18].includes(n) ? 'note' : 'warning', params: params[n] ?? {},
  when_type: null, needs_qty: null, needs_type: null, scope: null, ...o,
})
const rules = Array.from({ length: 19 }, (_, i) => starter(i + 1))

const item = (id: string, device_type: DeviceType, o: Partial<CatalogueFacts> = {}): CatalogueFacts => ({
  id, name: id, unit_cost_cents: 100, device_type, ports: null, poe_watts: null, poe_draw_w: null, channels: null, outputs: null,
  amps: null, doors: null, includes_storage: null, self_powered: null, ...o,
})

let n = 0
const L = (o: Partial<LineRow>): LineRow => line({ id: `x${++n}`, section_id: 's1', sort_order: n, ...o })
const dev = (type: DeviceType, quantity: number, o: Partial<LineRow> = {}) => L({ device_type: type, quantity, ...o })
const cat = (feet: number, o: Partial<LineRow> = {}) =>
  L({ device_type: 'cable', cable_kind: 'cat_copper', measure: 'length', unit: 'ft', quantity: feet, ...o })
const mark = (id: string, line_id: string, sheet_id = 'sh1', points: [number, number][] = [[0, 0], [10, 0]]): MarkRow =>
  ({ id, created_at: at, version_id: 'v1', line_id, sheet_id, points })

const est = (o: Partial<EstimateData>): EstimateData => ({
  ...example, sections: [section('s1', 1, false)], lines: [], components: [], drawings: [], sheets: [], sheetStates: [], marks: [], ...o,
})
const totalsOf = (d: EstimateData) => { const p = toPricingInput(d); return priceEstimate(p.sections, p.settings) }

function run(d: EstimateData, o: { items?: CatalogueFacts[]; rules?: CheckRule[]; siblings?: EstimateData[]; dismissals?: Dismissal[] } = {}) {
  return runChecks({
    data: d, totals: totalsOf(d), items: Object.fromEntries((o.items ?? []).map((i) => [i.id, i])), rules: o.rules ?? rules,
    standards, siblings: o.siblings ?? [], dismissals: o.dismissals ?? [],
  })
}
const only = (rs: CheckResult[], no: number) => rs.filter((r) => r.starterNo === no)
const msgs = (rs: CheckResult[], no: number) => only(rs, no).map((r) => r.message)

describe('deviceCounts', () => {
  it('counts', () => {
    const a = L({ id: 'a1', assembly_id: 'asm', device_type: 'camera', quantity: 12 })
    const comps: ComponentRow[] = [
      comp('c1', 1, 1, 0, 0, null, { line_id: 'a1', device_type: 'camera' }),
      comp('c2', 2, 15, 0, 0, null, { line_id: 'a1', device_type: 'cable', cable_kind: 'cat_copper' }),
    ]
    const d = est({ lines: [a], components: comps })
    const c = deviceCounts(d, totalsOf(d), ['s1'])
    expect(c.get('camera')).toBe(12)
    expect(c.get('cable')).toBe(180)
  })
})

describe('scenarios', () => {
  const cam = item('cam', 'camera')
  const nvr12 = item('nvr12', 'nvr', { channels: 12 })

  it('deducts', () => {
    const d = est({
      sections: [section('s1', 1, false), section('sA', 2, true, { name: 'Alt A' }), section('sB', 3, true, { name: 'Alt B' })],
      lines: [dev('camera', 12, { item_id: 'cam' }), dev('nvr', 1, { item_id: 'nvr12' }),
        dev('camera', -4, { item_id: 'cam', section_id: 'sA' }), dev('camera', 4, { item_id: 'cam', section_id: 'sB' })],
    })
    expect(deviceCounts(d, totalsOf(d), ['s1', 'sA']).get('camera')).toBe(8)
    const rs = run(d, { items: [cam, nvr12] })
    expect(only(rs, 3).map((r) => [r.sectionId, r.message]))
      .toEqual([['sB', 'NVR channels: 16 camera channels, 12 recording channels (with Alt B)']])
    expect(only(rs, 1).filter((r) => r.sectionId === 'sA')).toEqual([])
  })

  it('drops an alternate that equals the base and keeps a worse one', () => {
    const d = est({
      sections: [section('s1', 1, false), section('sA', 2, true, { name: 'Alt A' }), section('sB', 3, true, { name: 'Alt B' })],
      lines: [dev('camera', 14, { item_id: 'cam' }), dev('nvr', 1, { item_id: 'nvr12' }),
        dev('camera', 3, { item_id: 'cam', section_id: 'sA' }), dev('mount', 1, { section_id: 'sB' })],
    })
    expect(only(run(d, { items: [cam, nvr12] }), 3).map((r) => [r.key, r.sectionId, r.message, r.shortfall])).toEqual([
      ['r3/', null, 'NVR channels: 14 camera channels, 12 recording channels', 2],
      ['r3/sA', 'sA', 'NVR channels: 17 camera channels, 12 recording channels (with Alt A)', 5],
    ])
  })

  it('keeps an alternate with the same shortfall from a different half', () => {
    // Base: 4 ports short, watts covered. Alt A: ports covered, 4 W short.
    const d = est({
      sections: [section('s1', 1, false), section('sA', 2, true, { name: 'Alt A' })],
      lines: [dev('camera', 20, { item_id: 'cam6' }), dev('poe_switch', 1, { item_id: 'sw' }),
        dev('camera', 4, { item_id: 'cam1', section_id: 'sA' }), dev('poe_switch', 1, { item_id: 'sw8', section_id: 'sA' })],
    })
    const items = [item('cam6', 'camera', { poe_draw_w: 6 }), item('cam1', 'camera', { poe_draw_w: 1 }),
      item('sw', 'poe_switch', { ports: 16, poe_watts: 120 }), item('sw8', 'poe_switch', { ports: 8, poe_watts: 0 })]
    expect(only(run(d, { items }), 2).map((r) => [r.sectionId, r.message, r.shortfall])).toEqual([
      [null, 'PoE: 20 cameras and WAPs, 16 switch ports', 4],
      ['sA', 'PoE: 124 W drawn, 120 W available (with Alt A)', 4],
    ])
  })

  it('project siblings', () => {
    const nvr16 = item('nvr16', 'nvr', { channels: 16 })
    const d = est({ estimate: { ...example.estimate, parent_estimate_id: 'p1' }, lines: [dev('camera', 8, { item_id: 'cam' })] })
    const sib = (status: EstimateData['estimate']['status'], accepted: string[], inAlternate: boolean) => est({
      estimate: { ...example.estimate, id: 'e2', parent_estimate_id: 'p1', status, accepted_alternate_ids: accepted },
      sections: [section('t1', 1, false), section('t2', 2, true)],
      lines: [L({ section_id: inAlternate ? 't2' : 't1', device_type: 'nvr', item_id: 'nvr16' })],
    })
    const r3 = (s: EstimateData) => msgs(run(d, { items: [cam, nvr16], siblings: [s] }), 3)
    expect(r3(sib('draft', [], false))).toEqual([])
    expect(r3(sib('accepted', ['t2'], true))).toEqual([])
    expect(r3(sib('accepted', [], true))).toEqual(['NVR channels: 8 camera channels, 0 recording channels'])
    expect(r3(sib('sent', ['t2'], true))).toEqual(['NVR channels: 8 camera channels, 0 recording channels'])
    // A declined or expired phase will not go ahead: its NVR records nothing for this one.
    expect(r3(sib('declined', [], false))).toEqual(['NVR channels: 8 camera channels, 0 recording channels'])
    expect(r3(sib('expired', [], false))).toEqual(['NVR channels: 8 camera channels, 0 recording channels'])
  })
})

describe('rules 1-19', () => {
  it('rule 1 and runs', () => {
    const asm = L({ id: 'a2', assembly_id: 'asm', quantity: 12 })
    const comps = [comp('c3', 1, 1, 0, 0, null, { line_id: 'a2', device_type: 'camera' }),
      comp('c4', 2, 15, 0, 0, null, { line_id: 'a2', device_type: 'cable', cable_kind: 'cat_copper' })]
    expect(msgs(run(est({ lines: [asm], components: comps })), 1)).toEqual([])

    const takeoff = cat(500, { id: 'tk', takeoff_style: 1 })
    const marks = Array.from({ length: 12 }, (_, i) => mark(`m${i}`, 'tk'))
    expect(msgs(run(est({ lines: [dev('camera', 12), takeoff], marks })), 1)).toEqual([])
    expect(msgs(run(est({ lines: [dev('camera', 13), takeoff], marks })), 1)).toEqual(['Camera: 1 of 13 without a cable run'])

    expect(msgs(run(est({ lines: [dev('camera', 12), cat(1800)] })), 1)).toEqual([])
    expect(msgs(run(est({ lines: [dev('camera', 12), cat(0)] })), 1)).toEqual(['Camera: 12 of 12 without a cable run'])
    expect(msgs(run(est({ sections: [section('s1', 1, false, { uses_existing_cabling: true })], lines: [dev('camera', 12)] })), 1))
      .toEqual([])
    const [r] = only(run(est({ lines: [dev('camera', 12, { id: 'cam' }), cat(0)] })), 1)
    expect(r.message).toBe('Camera: 12 of 12 without a cable run')
    expect(r.fix).toEqual({ kind: 'add', sectionId: 's1', deviceType: 'cable', quantity: 1800 })
    // The camera lines carry the result, so the grid's triangle shows on them.
    expect(r.lineIds).toEqual(['cam'])
  })

  it('rule 2', () => {
    // The brief's 120 W switch draws exactly 120 W, which "drawn > available" does not flag; 100 W shows both messages.
    const d = est({ lines: [dev('camera', 20, { item_id: 'cam6' }), dev('poe_switch', 1, { item_id: 'sw' })] })
    const items = [item('cam6', 'camera', { poe_draw_w: 6 }), item('sw', 'poe_switch', { ports: 16, poe_watts: 100 })]
    expect(only(run(d, { items }), 2).map((r) => [r.key, r.part, r.message, r.shortfall])).toEqual([
      ['r2/', '', 'PoE: 20 cameras and WAPs, 16 switch ports', 4],
      ['r2//watts', 'watts', 'PoE: 120 W drawn, 100 W available', 20],
    ])
  })

  it('rule 2 dismissal: ports and watts are dismissed on their own', () => {
    const at = (cams: number, ports: number, watts: number, dismissals: [string, number][]) => only(run(
      est({ lines: [dev('camera', cams, { item_id: 'cam6' }), dev('poe_switch', 1, { item_id: 'sw' })] }),
      { items: [item('cam6', 'camera', { poe_draw_w: 6 }), item('sw', 'poe_switch', { ports, poe_watts: watts })],
        dismissals: dismissals.map(([part, shortfall], k) => ({ id: `dm${k}`, rule_id: 'r2', section_id: null, part, shortfall })) }), 2)
      .map((r) => [r.part, r.shortfall, r.dismissed])
    // Dismissed at watts alone, 20 W short; later 2 ports short and 100 W short: both show.
    expect(at(20, 24, 100, [['watts', 20]])).toEqual([['watts', 20, true]])
    expect(at(20, 18, 20, [['watts', 20]])).toEqual([['', 2, false], ['watts', 100, false]])
    // Dismissed at 4 ports and 100 W short; watts grow to 300 W short: the watts show again, the ports stay hidden.
    expect(at(20, 16, 20, [['', 4], ['watts', 100]])).toEqual([['', 4, true], ['watts', 100, true]])
    expect(at(20, 16, 0, [['', 4], ['watts', 100]])).toEqual([['', 4, true], ['watts', 120, false]])
  })

  it('rule 3', () => {
    const d = est({ lines: [dev('camera', 1, { item_id: 'cam4' }), dev('camera', 1), dev('nvr', 1, { item_id: 'nvr4' })] })
    const items = [item('cam4', 'camera', { channels: 4 }), item('nvr4', 'nvr', { channels: 4 })]
    expect(msgs(run(d, { items }), 3)).toEqual(['NVR channels: 5 camera channels, 4 recording channels'])
  })

  it('capacity skips', () => {
    const cams = dev('camera', 20, { item_id: 'cam6' })
    const cam6 = item('cam6', 'camera', { poe_draw_w: 6 })
    expect(msgs(run(est({ lines: [cams, dev('poe_switch', 1, { item_id: 'sw' })] }),
      { items: [cam6, item('sw', 'poe_switch', { poe_watts: 10 })] }), 2)).toEqual([])
    expect(msgs(run(est({ lines: [cams, dev('nvr', 1, { item_id: 'nvr' })] }), { items: [cam6, item('nvr', 'nvr')] }), 3)).toEqual([])
    expect(msgs(run(est({ lines: [dev('electric_strike', 4, { item_id: 'st' }), dev('lock_power_supply', 1, { item_id: 'ps' })] }),
      { items: [item('st', 'electric_strike', { amps: 0.5 }), item('ps', 'lock_power_supply', { outputs: 1 })] }), 6)).toEqual([])

    // An injector with no watts drops only the watts half: the ports half still runs.
    const sw8 = item('sw8', 'poe_switch', { ports: 8, poe_watts: 100 })
    expect(msgs(run(est({ lines: [cams, dev('poe_switch', 1, { item_id: 'sw8' }), dev('poe_injector', 1, { item_id: 'inj' })] }),
      { items: [cam6, sw8, item('inj', 'poe_injector')] }), 2)).toEqual(['PoE: 20 cameras and WAPs, 9 switch ports'])

    const free = dev('nvr', 1, { id: 'free' })
    const [r] = only(run(est({ lines: [cams, free] }), { items: [cam6] }), 3)
    expect(r).toMatchObject({
      key: 'r3/cant', part: 'cant', severity: 'note', message: "Can't check NVR channels: a NVR line is not from the catalogue",
      fix: { kind: 'cell', lineId: 'free', col: 'quantity' },
    })
    expect(only(run(est({ lines: [cams, free] }), { items: [cam6] }), 3)).toHaveLength(1)
  })

  it('rule 4', () => {
    const d = est({ lines: [dev('nvr', 1, { item_id: 'nvr' })] })
    expect(msgs(run(d, { items: [item('nvr', 'nvr')] }), 4)).toEqual(['NVR without a hard drive: 1'])
    expect(msgs(run(d, { items: [item('nvr', 'nvr', { includes_storage: true })] }), 4)).toEqual([])
  })

  it('rule 5', () => {
    const lines = [dev('electric_strike', 4), dev('card_reader', 2), dev('door_contact', 4)]
    const [r] = only(run(est({ lines })), 5)
    expect(r.message).toBe('Doors: 4 locks, 2 card readers; 4 locks, 0 REX')
    expect(r.shortfall).toBe(6)
    expect(r.fix).toEqual({ kind: 'add', sectionId: 's1', deviceType: 'card_reader', quantity: 2 })
    expect(msgs(run(est({ sections: [section('s1', 1, false, { door_hardware_by_others: true })], lines })), 5)).toEqual([])
  })

  it('rule 6', () => {
    const strikes = dev('electric_strike', 4, { item_id: 'st' })
    const st = item('st', 'electric_strike', { amps: 0.5 })
    expect(msgs(run(est({ lines: [strikes, dev('lock_power_supply', 1, { item_id: 'ps' })] }),
      { items: [st, item('ps', 'lock_power_supply', { amps: 1, outputs: 2 })] }), 6))
      .toEqual(['Lock power: 2 A drawn, 1 A available', 'Lock power: 4 locks, 2 outputs'])
    expect(only(run(est({ lines: [strikes, dev('lock_power_supply', 1, { item_id: 'ps' })] }),
      { items: [st, item('ps', 'lock_power_supply', { amps: 1, outputs: 2 })] }), 6).map((r) => [r.part, r.shortfall]))
      .toEqual([['amps', 1], ['', 2]])
    // Dismissed at amps alone, 1 A short; outputs then go short: the outputs show.
    expect(only(run(est({ lines: [strikes, dev('lock_power_supply', 1, { item_id: 'ps' })] }),
      { items: [st, item('ps', 'lock_power_supply', { amps: 1, outputs: 2 })],
        dismissals: [{ id: 'dm', rule_id: 'r6', section_id: null, part: 'amps', shortfall: 1 }] }), 6).map((r) => [r.part, r.dismissed]))
      .toEqual([['amps', true], ['', false]])
    expect(msgs(run(est({ lines: [strikes, dev('access_controller', 1, { item_id: 'ac' })] }),
      { items: [st, item('ac', 'access_controller', { self_powered: true, amps: 2, outputs: 4, doors: 4 })] }), 6)).toEqual([])
    expect(msgs(run(est({ lines: [strikes] }), { items: [{ ...st, self_powered: true }] }), 6)).toEqual([])
  })

  it('rules 6 and 9: no float shortfall', () => {
    // 3 × 1.1 A is 3.3000000000000003 A in floating point: exactly sized, so no result.
    expect(msgs(run(est({ lines: [dev('electric_strike', 3, { item_id: 'st' }), dev('lock_power_supply', 1, { item_id: 'ps' })] }),
      { items: [item('st', 'electric_strike', { amps: 1.1 }), item('ps', 'lock_power_supply', { amps: 3.3, outputs: 4 })] }), 6)).toEqual([])
  })

  it('door hardware by others: rules 6, 8 and 9', () => {
    const lines = [dev('maglock', 4, { item_id: 'mg' })]
    const items = [item('mg', 'maglock', { amps: 0.5 })]
    const fired = (byOthers: boolean) => [6, 8, 9].flatMap((no) => msgs(run(est({
      sections: [section('s1', 1, false, { door_hardware_by_others: byOthers })], lines }), { items }), no))
    expect(fired(true)).toEqual([])
    expect(fired(false)).toEqual(['Lock power: 2 A drawn, 0 A available', 'Lock power: 4 locks, 0 outputs',
      'Maglocks with no fire-alarm interface', 'Doors: 4, controller capacity 0'])
  })

  it('one run serves one device', () => {
    const fires = (no: number, lines: LineRow[]) => msgs(run(est({ lines })), no)
    const tenRuns = cat(1500, { run_count: 10 })
    expect([1, 10].flatMap((no) => fires(no, [dev('camera', 10), dev('wap', 10), tenRuns]))).toEqual(['WAP: 10 of 10 without a cable run'])
    expect([1, 10].flatMap((no) => fires(no, [dev('camera', 10), dev('wap', 10), tenRuns, cat(1500, { run_count: 10 })]))).toEqual([])
    // Cameras take the coax, leaving the Cat copper for the WAPs.
    expect([1, 10].flatMap((no) => fires(no, [dev('camera', 10), dev('wap', 10), tenRuns, cat(1500, { run_count: 10, cable_kind: 'coax' })])))
      .toEqual([])
  })

  it('rules 7-15, 17, 18', () => {
    const fires = (no: number, lines: LineRow[], items: CatalogueFacts[] = []) => msgs(run(est({ lines }), { items }), no)
    expect(fires(7, [dev('card_reader', 2)])).toEqual(['Card reader: 2 of 2 without a cable run'])
    expect(fires(7, [dev('card_reader', 2), cat(300, { cable_kind: 'composite_reader' })])).toEqual([])

    const [r8] = only(run(est({ lines: [dev('maglock', 1)] })), 8)
    expect([r8.message, r8.severity]).toEqual(['Maglocks with no fire-alarm interface', 'note'])
    expect(fires(8, [dev('maglock', 1), dev('fire_alarm_interface', 1)])).toEqual([])

    expect(fires(9, [dev('electric_strike', 4), dev('access_controller', 1, { item_id: 'ac' })], [item('ac', 'access_controller', { doors: 2 })]))
      .toEqual(['Doors: 4, controller capacity 2'])
    expect(fires(9, [dev('electric_strike', 4), dev('access_controller', 1, { item_id: 'ac' })], [item('ac', 'access_controller', { doors: 4 })]))
      .toEqual([])

    expect(fires(10, [dev('wap', 3)])).toEqual(['WAP: 3 of 3 without a cable run'])
    expect(fires(10, [dev('wap', 3), cat(450)])).toEqual([])

    expect(fires(11, [dev('data_drop', 24), dev('patch_panel', 1, { item_id: 'pp' })], [item('pp', 'patch_panel', { ports: 12 })]))
      .toEqual(['Patch panel ports: 24 copper runs, 12 ports'])
    expect(fires(11, [dev('data_drop', 24), dev('patch_panel', 1, { item_id: 'pp' })], [item('pp', 'patch_panel', { ports: 24 })]))
      .toEqual([])

    expect(fires(12, [dev('poe_switch', 1)])).toEqual(['Head-end gear with no UPS'])
    expect(fires(12, [dev('poe_switch', 1), dev('ups', 1)])).toEqual([])

    expect(fires(13, [cat(600)])).toEqual(['Over 500 ft of cable and no cable support or conduit'])
    expect(fires(13, [cat(600), dev('cable_support', 10)])).toEqual([])

    expect(fires(14, [dev('display', 2)]))
      .toEqual(['Display: 2 of 2 without a mount; Display: 2 of 2 without a video cable run'])
    expect(fires(14, [dev('display', 2), dev('mount', 2), cat(200, { cable_kind: 'coax' })])).toEqual([])

    const twice = [dev('camera', 1, { item_id: 'cam' }), dev('camera', 2, { id: 'second', item_id: 'cam' })]
    const [r15] = only(run(est({ lines: twice }), { items: [item('cam', 'camera', { name: 'Dome camera' })] }), 15)
    expect([r15.message, r15.fix]).toEqual(['Same item twice in this section: Dome camera',
      { kind: 'cell', lineId: 'second', col: 'quantity' }])
    expect(only(run(est({ lines: twice, marks: [mark('mq', 'second')] })), 15)[0].fix).toEqual({ kind: 'takeoff', lineId: 'second' })
    expect(fires(15, [twice[0], { ...twice[1], section_id: 's2' }])).toEqual([])

    expect(fires(17, [cat(1000)])).toEqual(['Horizontal cable with no testing, labelling or patch cords'])
    expect(fires(17, [cat(1000), L({ description: 'Certification and labelling' })])).toEqual([])

    expect(fires(18, [dev('conduit', 100)])).toEqual(['Conduit or penetrations with no firestop'])
    expect(fires(18, [L({ description: 'Core drill 4 in' })])).toEqual(['Conduit or penetrations with no firestop'])
    expect(fires(18, [dev('conduit', 100), dev('firestop', 1)])).toEqual([])
  })

  it('rule 16', () => {
    expect(msgs(run(est({ lines: [dev('camera', 1)] })), 16)).toEqual(['No programming or commissioning labor'])
    const prog = dev('programming_labour', 1, { id: 'prog', unit_cost_cents: 50000 })
    const rs = only(run(est({ lines: [dev('camera', 1), prog] })), 16)
    expect(rs.map((r) => [r.message, r.sectionId, r.fix])).toEqual([
      ['Labor priced as material: use hours', 's1', { kind: 'cell', lineId: 'prog', col: 'unit_cost_cents' }],
    ])
  })

  it('rule 19', () => {
    const sheetStates = [{ version_id: 'v1', sheet_id: 'sh1', ft_per_pt: 2.5, is_done: false },
      { version_id: 'v1', sheet_id: 'sh2', ft_per_pt: null, is_done: false }]
    const run19 = (drop: number) => msgs(run(est({
      sheetStates, lines: [cat(285, { id: 'run', takeoff_style: 1, drop_per_run: drop })],
      marks: [mark('m1', 'run', 'sh1', [[0, 0], [100, 0]])],
    }), { rules: [starter(19)] }), 19)
    expect(run19(25)).toEqual([])
    expect(run19(35)).toEqual(['Cat copper run of 295 ft is over 290 ft'])

    const d = est({
      sheetStates, lines: [cat(100), dev('camera', 2, { id: 'counted', takeoff_style: 0 })],
      marks: [mark('c1', 'counted', 'sh2', [[1, 1]]), mark('c2', 'counted', 'sh2', [[2, 2]])],
    })
    const [r] = only(run(d, { rules: [starter(19)] }), 19)
    expect([r.message, r.fix]).toEqual(['2 count marks on a sheet with no scale', { kind: 'takeoff', lineId: 'counted' }])
  })
})

describe('rules 20-27', () => {
  const one = (no: number, lines: LineRow[], o: { items?: CatalogueFacts[]; components?: ComponentRow[] } = {}) =>
    only(run(est({ lines, components: o.components ?? [] }), { items: o.items, rules: [starter(no)] }), no)
  const fires = (no: number, lines: LineRow[], o: { items?: CatalogueFacts[]; components?: ComponentRow[] } = {}) =>
    one(no, lines, o).map((r) => r.message)

  it('rule 20', () => {
    const [r] = one(20, [dev('camera', 1, { id: 'cam' }), dev('mount', 1, { id: 'mnt' }), L({ id: 'oth' })])
    expect([r.message, r.lineIds, r.shortfall, r.fix]).toEqual(['No hours on 2 device lines', ['cam', 'mnt'], 2,
      { kind: 'cell', lineId: 'cam', col: 'labour_hours_per_unit' }])
    expect(fires(20, [dev('camera', 1, { labour_hours_per_unit: 1 }), dev('mount', 1)])).toEqual([])
    expect(fires(20, [L({ labour_hours_per_unit: 0 }), L({ device_type: 'other' })])).toEqual([])
    // Hours carried by an assembly's components count.
    const asm = dev('camera', 1, { id: 'asm', assembly_id: 'a' })
    expect(fires(20, [asm], { components: [comp('k', 1, 1, 0, 0.5, null, { line_id: 'asm', device_type: 'camera' })] })).toEqual([])
  })

  it('rule 21', () => {
    const [r] = one(21, [dev('camera', 1, { id: 'bad', labour_hours_per_unit: 1, labour_class_id: 'nope' }),
      dev('camera', 1, { labour_hours_per_unit: 1, labour_class_id: 'tech' })])
    expect([r.message, r.lineIds, r.fix]).toEqual(['Hours but no labor class or rate', ['bad'], { kind: 'cell', lineId: 'bad', col: 'labour_class_id' }])
  })

  it('rule 22', () => {
    const [r] = one(22, [dev('camera', 1, { id: 'free' }), dev('camera', 1, { unit_cost_cents: 100 })])
    expect([r.message, r.lineIds, r.fix]).toEqual(['Costs nothing', ['free'], { kind: 'cell', lineId: 'free', col: 'unit_cost_cents' }])
    const fed = only(run(est({ lines: [dev('camera', 1, { id: 'fed' })], marks: [mark('mf', 'fed')] }), { rules: [starter(22)] }), 22)
    expect(fed[0].fix).toEqual({ kind: 'takeoff', lineId: 'fed' })
  })

  it('rule 23', () => {
    const rs = one(23, [dev('camera', 1, { id: 'cheap', unit_cost_cents: 100, material_markup_bp: -5000 }),
      dev('camera', 1, { unit_cost_cents: 100 })])
    // 55 + 143 cents sell against 200 cost: the estimate is below cost too.
    expect(rs.map((r) => [r.key, r.message, r.lineIds, r.fix])).toEqual([
      ['r23//total', 'Sell below cost', [], null],
      ['r23/s1', 'Sell below cost', ['cheap'], { kind: 'cell', lineId: 'cheap', col: 'material_markup_bp' }],
    ])
    // Estimate scope: the base is fine, base plus Alt A sells below cost.
    const d = est({
      sections: [section('s1', 1, false), section('sA', 2, true, { name: 'Alt A' })],
      lines: [dev('camera', 1, { unit_cost_cents: 100 }), dev('camera', 1, { id: 'alt', section_id: 'sA', unit_cost_cents: 1000, material_markup_bp: -5000 })],
    })
    expect(only(run(d, { rules: [starter(23)] }), 23).map((r) => [r.key, r.message])).toEqual([
      ['r23/sA', 'Sell below cost'],
      ['r23/sA/total', 'Sell below cost (with Alt A)'],
    ])
    // A deduct with normal markup credits more than it cost: not below cost. A negative markup on it is.
    const deduct = (markup: number) => only(run(est({
      sections: [section('s1', 1, false), section('sA', 2, true, { name: 'Alt A deduct' })],
      lines: [dev('camera', 10, { unit_cost_cents: 10000 }),
        dev('camera', -4, { id: 'ded', section_id: 'sA', unit_cost_cents: 10000, material_markup_bp: markup })],
    }), { rules: [starter(23)] }), 23).map((r) => [r.key, r.lineIds])
    expect(deduct(3000)).toEqual([])
    expect(deduct(-5000)).toEqual([['r23/sA', ['ded']]])
  })

  it('rule 24', () => {
    expect(fires(24, [dev('camera', 1, { unit_cost_cents: 100, material_markup_bp: 1000 })])).toEqual(['Net margin 9.09% is below the 20.00% floor'])
    expect(fires(24, [dev('camera', 1, { unit_cost_cents: 100 })])).toEqual([])
    expect(fires(24, [])).toEqual([])
  })

  it('rules 25 and 27', () => {
    const c = item('c', 'camera')
    const at = (unit: number) => [dev('camera', 1, { item_id: 'c', unit_cost_cents: unit })]
    expect(fires(25, at(400), { items: [c] })).toEqual(["Unit cost $4.00 is over 3× the catalogue's $1.00"])
    expect(fires(25, at(30), { items: [c] })).toEqual(["Unit cost $0.30 is under a third of the catalogue's $1.00"])
    expect(fires(25, at(100), { items: [c] })).toEqual([])
    expect(fires(25, at(400), { items: [{ ...c, unit_cost_cents: 0 }] })).toEqual([])
    // A factor of 1 or less is read as 3, not as "flag every price".
    for (const factor of [0, 0.5, 1]) {
      expect(msgs(run(est({ lines: at(100) }), { items: [c], rules: [starter(25, { params: { factor } })] }), 25)).toEqual([])
      expect(msgs(run(est({ lines: at(400) }), { items: [c], rules: [starter(25, { params: { factor } })] }), 25))
        .toEqual(["Unit cost $4.00 is over 3× the catalogue's $1.00"])
    }
    expect(fires(27, at(60), { items: [c] })).toEqual(["Unit cost 40% below the catalogue's $1.00"])
    expect(fires(27, at(80), { items: [c] })).toEqual([])
    // Rule 25 catches a third of the price, so 27 stays quiet; with 25 turned off, 27 reports it.
    const both = (rule25: CheckRule) => msgs(run(est({ lines: at(30) }), { items: [c], rules: [rule25, starter(27)] }), 27)
    expect(both(starter(25))).toEqual([])
    expect(both(starter(25, { enabled: false }))).toEqual(["Unit cost 70% below the catalogue's $1.00"])
    // A component is checked against its own item; the result points at its line (the grid opens that line's contents).
    const [r] = one(25, [dev('camera', 1, { id: 'asm', assembly_id: 'a' })],
      { items: [c], components: [comp('k', 1, 1, 400, 0, null, { line_id: 'asm', item_id: 'c' })] })
    expect([r.message, r.lineIds, r.fix]).toEqual(["Unit cost $4.00 is over 3× the catalogue's $1.00", ['asm'],
      { kind: 'cell', lineId: 'asm', col: 'unit_cost_cents' }])
  })

  it('rule 26', () => {
    const [r] = one(26, [cat(1000, { id: 'dear', unit_cost_cents: 600 })])
    expect([r.message, r.fix]).toEqual(['Cable priced over $5.00/ft', { kind: 'cell', lineId: 'dear', col: 'unit_cost_cents' }])
    const [q] = one(26, [cat(30, { id: 'box', unit_cost_cents: 20 })])
    expect([q.message, q.fix]).toEqual(['Cable quantity under 50 ft: per box or per foot?', { kind: 'cell', lineId: 'box', col: 'quantity' }])
    expect(fires(26, [cat(1000, { unit_cost_cents: 20 }), cat(0, { unit_cost_cents: 20 })])).toEqual([])
  })
})

describe('cableHint', () => {
  it('cable per device', () => {
    const typed = cat(0, { id: 'cat6' })
    const d = est({ lines: [dev('camera', 12), typed] })
    expect(cableHint(d, totalsOf(d), 'cat6', standards)).toBe('Standard: 150 ft per camera = 1,800 ft')
    expect(cableHintFeet(d, totalsOf(d), 'cat6', standards)).toBe(1800)

    const both = est({ lines: [dev('camera', 12), dev('wap', 8), typed] })
    expect(cableHint(both, totalsOf(both), 'cat6', standards)).toBe('Standard: 150 ft per camera, 150 ft per WAP = 3,000 ft')

    const reader = est({ lines: [dev('card_reader', 2), dev('camera', 4), cat(0, { id: 'comp', cable_kind: 'composite_reader' })] })
    expect(cableHint(reader, totalsOf(reader), 'comp', standards)).toBe('Standard: 150 ft per card reader = 300 ft')

    const fed = est({ lines: [dev('camera', 12), typed], marks: [mark('m', 'cat6')] })
    expect(cableHint(fed, totalsOf(fed), 'cat6', standards)).toBeNull()
    const drop = est({
      lines: [L({ id: 'drop', assembly_id: 'camera-drop', device_type: 'camera', quantity: 12 }), typed],
      components: [comp('k1', 1, 1, 0, 0, null, { line_id: 'drop', device_type: 'camera' }),
        comp('k2', 2, 150, 0, 0, null, { line_id: 'drop', device_type: 'cable', cable_kind: 'cat_copper' })],
    })
    expect(cableHint(drop, totalsOf(drop), 'cat6', standards)).toBeNull()
    expect(cableHintFeet(drop, totalsOf(drop), 'cat6', standards)).toBeNull()
    const none = est({ lines: [typed] })
    expect(cableHint(none, totalsOf(none), 'cat6', standards)).toBeNull()
    const coax = est({ lines: [dev('camera', 12), cat(0, { id: 'cx', cable_kind: 'coax' })] })
    expect(cableHint(coax, totalsOf(coax), 'cx', standards)).toBeNull()
    expect(cableHint(d, totalsOf(d), 'missing', standards)).toBeNull()
  })
})

describe('results', () => {
  it('dismissals', () => {
    const at8 = (cameras: number, section_id: string) =>
      only(run(est({ lines: [dev('camera', cameras)] }), { dismissals: [{ id: 'dm', rule_id: 'r1', section_id, part: '', shortfall: 8 }] }), 1)[0]
    expect(at8(8, 's1').dismissed).toBe(true)
    expect(at8(20, 's1').dismissed).toBe(false)
    expect(at8(8, 's2').dismissed).toBe(false)
  })

  it('disabled rule', () => {
    expect(run(est({ lines: [dev('camera', 12)] }), { rules: [starter(1, { enabled: false })] })).toEqual([])
  })

  it('typed rule', () => {
    const typed: CheckRule = { ...starter(0), id: 't1', starter_no: null, when_type: 'camera', needs_qty: 1, needs_type: 'mount', scope: 'section' }
    const rs = run(est({ lines: [dev('camera', 3), dev('mount', 1)] }), { rules: [typed] })
    expect(rs.map((r) => [r.message, r.fix])).toEqual([
      ['Every Camera needs 1 Mount: 2 short', { kind: 'add', sectionId: 's1', deviceType: 'mount', quantity: 2 }],
    ])
    // Half a mount per camera: 3 cameras need 2 whole mounts.
    const half = run(est({ lines: [dev('camera', 3), dev('mount', 1)] }), { rules: [{ ...typed, needs_qty: 0.5 }] })
    expect(half.map((r) => [r.message, r.fix])).toEqual([
      ['Every Camera needs 0.5 Mount: 1 short', { kind: 'add', sectionId: 's1', deviceType: 'mount', quantity: 1 }],
    ])
  })

  it('warnings come first', () => {
    const rs = run(est({ lines: [dev('maglock', 1), dev('card_reader', 1), dev('rex', 1), dev('door_contact', 1)] }))
    expect(rs.map((r) => r.severity)).toEqual([...rs.map((r) => r.severity)].sort((a, b) => (a === b ? 0 : a === 'warning' ? -1 : 1)))
    expect(rs.some((r) => r.severity === 'note')).toBe(true)
  })
})
