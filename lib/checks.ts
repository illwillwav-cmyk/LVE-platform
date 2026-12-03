// Bid checks (spec sections 5 and 7): pure, no I/O. Reads the estimate, its priced totals, the catalogue, the rules,
// the house standards, sibling project phases and the dismissals; never writes or changes a value. Office only.
import type { CheckRule, Dismissal } from '@/lib/check-rules'
import { deviceLabel, type CableKind, type DeviceType } from '@/lib/device-types'
import type { ComponentRow, EstimateData, LineRow, SectionRow } from '@/lib/estimate-data'
import type { HouseStandards } from '@/lib/house-standards'
import type { ItemRow } from '@/lib/library'
import { formatBp, formatCents, formatUnitCost } from '@/lib/money'
import { lengthFeet, sumMoney, type EstimateTotals, type LineTotals, type SectionTotals } from '@/lib/pricing'
import { polylineLength } from '@/lib/takeoff/quantity'

export type CatalogueFacts = Pick<ItemRow, 'id' | 'name' | 'unit_cost_cents' | 'device_type' | 'ports' | 'poe_watts' | 'poe_draw_w'
  | 'channels' | 'outputs' | 'amps' | 'doors' | 'includes_storage' | 'self_powered'>
export type Fix =
  | { kind: 'add'; sectionId: string; deviceType: DeviceType; quantity: number }
  | { kind: 'cell'; lineId: string; col: 'quantity' | 'unit_cost_cents' | 'labour_hours_per_unit' | 'labour_class_id' | 'material_markup_bp' }
  | { kind: 'takeoff'; lineId: string }
export interface CheckResult {
  key: string; ruleId: string; starterNo: number | null; severity: 'note' | 'warning'
  sectionId: string | null      // the section, or the alternate's id for a base+alternate scenario, or null (estimate)
  part: string                  // '' or a half dismissed on its own: 'watts', 'amps', 'cant', or 'total' (rule 23's estimate half)
  lineIds: string[]; message: string; shortfall: number; fix: Fix | null; dismissed: boolean
}
export interface CheckInput {
  data: EstimateData; totals: EstimateTotals; items: Record<string, CatalogueFacts>
  rules: CheckRule[]; standards: HouseStandards; siblings: EstimateData[]; dismissals: Dismissal[]
}

// One counted device: an item line, or one component of an assembly line, with its signed quantity.
interface Unit { type: DeviceType; cable: CableKind | null; qty: number; itemId: string | null; lineId: string; sectionId: string }

function units(d: EstimateData, totals: EstimateTotals | null, sectionIds: string[]): Unit[] {
  const ids = new Set(sectionIds)
  const labourQty = new Map(totals?.sections.flatMap((s) => s.lines.map((l) => [l.id, l.labourQty] as const)))
  const comps = componentsByLine(d)
  return d.lines.filter((l) => ids.has(l.section_id)).flatMap((l): Unit[] => {
    const cs = comps.get(l.id) ?? []
    if (cs.length > 0) return cs.map((c) => ({
      type: c.device_type ?? 'other', cable: c.cable_kind, qty: c.quantity_per * l.quantity, itemId: c.item_id, lineId: l.id, sectionId: l.section_id,
    }))
    // Length lines count their pre-waste feet; a sibling has no totals here, so the same sum is made directly.
    const qty = l.measure === 'length' ? labourQty.get(l.id) ?? lengthFeet(l.quantity, l.run_count, l.drop_per_run) : l.quantity
    return [{ type: l.device_type ?? 'other', cable: l.cable_kind, qty, itemId: l.item_id, lineId: l.id, sectionId: l.section_id }]
  })
}

function componentsByLine(d: EstimateData): Map<string, ComponentRow[]> {
  const m = new Map<string, ComponentRow[]>()
  for (const c of d.components) m.set(c.line_id, [...(m.get(c.line_id) ?? []), c])
  return m
}

export function deviceCounts(d: EstimateData, totals: EstimateTotals, sectionIds: string[]): Map<DeviceType, number> {
  const m = new Map<DeviceType, number>()
  for (const u of units(d, totals, sectionIds)) m.set(u.type, (m.get(u.type) ?? 0) + u.qty)
  return m
}

interface Scope { sections: SectionRow[]; target: string; lines: LineRow[]; units: Unit[] }
interface Part { message: string; shortfall: number; fix: Fix | null; lineIds?: string[]; part?: string }
type Eval = (s: Scope, rule: CheckRule) => Part[]
type CellCol = Extract<Fix, { kind: 'cell' }>['col']
type CapField = 'ports' | 'poe_watts' | 'channels' | 'outputs' | 'amps' | 'doors'

// Thrown by cap(): SKIP drops the rule silently (a catalogue item lacks the field); Cant puts the "Can't check" note in its place.
const SKIP = Symbol('skip')
class Cant { constructor(readonly unit: Unit) {} }

const CANT_TEXT: Record<number, string> = { 2: 'PoE', 3: 'NVR channels', 6: 'Lock power', 9: 'controller capacity', 11: 'Patch panel ports' }
const LOCKS: DeviceType[] = ['electric_strike', 'maglock']
// The cable kinds each run-needing device accepts, shared out in this order, each taking the kinds others want least
// first; so a camera drop's Cat6 serves its camera and a bare WAP beside it is reported short.
const RUN_ORDER: [DeviceType, CableKind[]][] = [['camera', ['coax', 'cat_copper']], ['display', ['other', 'coax', 'cat_copper']],
  ['wap', ['cat_copper']], ['card_reader', ['composite_reader']]]
const f = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 })
const round2 = (x: number) => Math.round(x * 100) / 100
const bySort = (a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order

export function runChecks(i: CheckInput): CheckResult[] {
  const { data: d, items, standards: std } = i
  const sorted = [...d.sections].sort(bySort)
  const all = units(d, i.totals, sorted.map((s) => s.id))
  const own = new Set(d.lines.map((l) => l.id))
  const comps = componentsByLine(d)
  const marks = new Map<string, EstimateData['marks']>()
  for (const m of d.marks) marks.set(m.line_id, [...(marks.get(m.line_id) ?? []), m])
  const ftPerPt = new Map(d.sheetStates.map((s) => [s.sheet_id, s.ft_per_pt]))
  // A declined or expired phase will not go ahead, so its gear supplies nothing here.
  const siblings = i.siblings.filter((x) => x.estimate.id !== d.estimate.id && x.estimate.status !== 'declined' && x.estimate.status !== 'expired')
  const sibUnits = siblings.flatMap((x) => units(x, null, x.sections.filter((s) => !s.is_alternate
    || (x.estimate.status === 'accepted' && x.estimate.accepted_alternate_ids.includes(s.id))).map((s) => s.id)))
  const byOthers = new Set([d, ...siblings].flatMap((x) => x.sections.filter((s) => s.door_hardware_by_others).map((s) => s.id)))

  const item = (u: Unit) => (u.itemId ? items[u.itemId] : undefined)
  const n = (us: Unit[], ...types: DeviceType[]) => us.reduce((a, u) => (types.includes(u.type) ? a + u.qty : a), 0)
  const locks = (s: Scope) => s.units.filter((u) => LOCKS.includes(u.type) && !byOthers.has(u.sectionId))
  // Σ field × quantity over the supplying units, one total per field.
  const cap = (s: Scope, pick: (u: Unit) => boolean, ...fields: CapField[]): number[] => {
    const sel = s.units.filter(pick)
    const free = sel.find((u) => !item(u))
    if (free) throw own.has(free.lineId) ? new Cant(free) : SKIP   // a sibling's free-text line can't be fixed from here
    return fields.map((k) => sel.reduce((a, u) => {
      const v = item(u)![k]
      if (v === null) throw SKIP
      return a + v * u.qty
    }, 0))
  }
  // The value, or null when a catalogue item lacks a number (SKIP): only that half of a rule is dropped.
  const optional = (fn: () => number): number | null => {
    try { return fn() } catch (e) { if (e === SKIP) return null; throw e }
  }
  // Σ field × quantity over the demanding units; null when any of them lacks it.
  const demand = (us: Unit[], k: 'poe_draw_w' | 'amps'): number | null => {
    let total = 0
    for (const u of us) {
      const v = item(u)?.[k]
      if (v === null || v === undefined) return null
      total += v * u.qty
    }
    return total
  }
  // Cable runs for the accepted kinds (plan "Readings": what counts as a cable run). A typed total covers every device.
  const runs = (s: Scope, kinds: CableKind[]): number => {
    let total = 0
    for (const l of s.lines) {
      const cs = comps.get(l.id) ?? []
      if (cs.length > 0) {
        if (cs.some((c) => c.device_type === 'cable' && c.cable_kind && kinds.includes(c.cable_kind))) total += l.quantity
      } else if (l.measure === 'length' && l.cable_kind && kinds.includes(l.cable_kind)) {
        if (l.run_count !== null) total += l.run_count
        else if (marks.has(l.id)) total += marks.get(l.id)!.length
        else if (l.quantity > 0) return Infinity
      }
    }
    return total
  }
  const texts = (s: Scope) => s.lines.flatMap((l) => [l.description, items[l.item_id ?? '']?.name ?? '',
    ...(comps.get(l.id) ?? []).flatMap((c) => [c.description, items[c.item_id ?? '']?.name ?? ''])])
  const add = (s: Scope, deviceType: DeviceType, quantity: number): Fix => ({ kind: 'add', sectionId: s.target, deviceType, quantity })
  const cell = (lineId: string, col: CellCol): Fix => ({ kind: 'cell', lineId, col })
  // One run serves one device: the section's runs are shared out in RUN_ORDER.
  const freeRuns = (s: Scope, type: DeviceType): number => {
    const left = new Map(RUN_ORDER.flatMap(([, ks]) => ks).map((k) => [k, runs(s, [k])]))
    for (const [t, ks] of RUN_ORDER) {
      if (t === type) return ks.reduce((a, k) => a + left.get(k)!, 0)
      let need = Math.max(0, n(s.units, t))
      for (const k of ks) {
        const take = Math.min(need, left.get(k)!)
        left.set(k, left.get(k)! - take)
        need -= take
      }
    }
    return 0
  }
  const runless = (s: Scope, label: string, type: DeviceType, ftEach: number, what = 'a cable run'): Part[] => {
    if (s.sections[0].uses_existing_cabling) return []
    const count = n(s.units, type), short = count - freeRuns(s, type)
    return short > 0 ? [{ message: `${label}: ${f(short)} of ${f(count)} without ${what}`, shortfall: short, fix: add(s, 'cable', short * ftEach),
      lineIds: [...new Set(s.units.filter((u) => u.type === type).map((u) => u.lineId))] }] : []
  }
  const when = (cond: boolean, message: string, fix: Fix | null): Part[] => (cond ? [{ message, shortfall: 1, fix }] : [])
  const lineTotals = new Map(i.totals.sections.flatMap((s) => s.lines.map((l) => [l.id, l] as const)))
  const sectionTotals = new Map(i.totals.sections.map((s) => [s.id, s]))
  const money = (s: Scope) => sumMoney(s.sections.map((x) => sectionTotals.get(x.id)).filter((x): x is SectionTotals => !!x))
  // A line rule: the section's matching lines in one result, fix on the first.
  const flagged = (s: Scope, test: (l: LineRow, t: LineTotals | undefined) => boolean, message: string, col: CellCol): Part[] => {
    const hit = s.lines.filter((l) => test(l, lineTotals.get(l.id)))
    return hit.length === 0 ? [] : [{ message, shortfall: hit.length, lineIds: hit.map((l) => l.id), fix: cell(hit[0].id, col) }]
  }
  // Rules 25 and 27: each item line, and each component of an assembly line, against its catalogue cost.
  const priced = (s: Scope, test: (unit: number, catCost: number) => string | null): Part[] => s.lines.flatMap((l) => {
    const cs = comps.get(l.id) ?? []
    const rows = cs.length > 0 ? cs : [l]
    return rows.flatMap((r): Part[] => {
      const catCost = items[r.item_id ?? '']?.unit_cost_cents ?? 0
      const message = catCost > 0 ? test(r.unit_cost_cents, catCost) : null
      return message ? [{ message, shortfall: 1, lineIds: [l.id], fix: cell(l.id, 'unit_cost_cents') }] : []
    })
  })
  const param = (rule: CheckRule, k: string, d: number) => Number((rule.params as Record<string, unknown>)[k] ?? d)
  // A factor of 1 or less would flag every price, so it is read as the default.
  const factor = (rule: CheckRule) => { const k = param(rule, 'factor', 3); return k > 1 ? k : 3 }
  const over25 = (rule: CheckRule, unit: number, catCost: number) => {
    const k = factor(rule)
    return unit > k * catCost || unit < catCost / k
  }

  const starters: Record<number, [('section' | 'estimate' | 'project'), Eval][]> = {
    1: [['section', (s) => runless(s, 'Camera', 'camera', std.cable_ft_per_camera)]],
    2: [['project', (s) => {
      const devices = n(s.units, 'camera', 'wap')
      if (devices <= 0) return []
      const [ports] = cap(s, (u) => u.type === 'poe_switch', 'ports')
      const wattsTotal = optional(() => cap(s, (u) => u.type === 'poe_switch', 'poe_watts')[0]
        + cap(s, (u) => u.type === 'poe_injector', 'poe_watts')[0])
      const portsTotal = ports + n(s.units, 'poe_injector')
      const drawn = wattsTotal === null ? null : demand(s.units.filter((u) => u.type === 'camera' || u.type === 'wap'), 'poe_draw_w')
      const fix = add(s, 'poe_switch', 1)
      return [
        ...(devices > portsTotal ? [{ message: `PoE: ${f(devices)} cameras and WAPs, ${f(portsTotal)} switch ports`, shortfall: devices - portsTotal, fix }] : []),
        // Watts are their own result, so ports and watts never add and each half is dismissed on its own.
        ...(drawn !== null && wattsTotal !== null && drawn > wattsTotal ? [{ message: `PoE: ${f(drawn)} W drawn, ${f(wattsTotal)} W available`,
          shortfall: drawn - wattsTotal, fix, part: 'watts' }] : []),
      ]
    }]],
    3: [['project', (s) => {
      const cams = s.units.filter((u) => u.type === 'camera')
      if (n(cams, 'camera') <= 0) return []
      const need = cams.reduce((a, u) => a + (item(u)?.channels ?? 1) * u.qty, 0)
      const [have] = cap(s, (u) => u.type === 'nvr' || u.type === 'nvr_licence', 'channels')
      return need > have ? [{ message: `NVR channels: ${f(need)} camera channels, ${f(have)} recording channels`,
        shortfall: need - have, fix: add(s, 'nvr_licence', 1) }] : []
    }]],
    4: [['estimate', (s) => {
      const short = n(s.units.filter((u) => !item(u)?.includes_storage), 'nvr') - n(s.units, 'hard_drive')
      return short > 0 ? [{ message: `NVR without a hard drive: ${f(short)}`, shortfall: short, fix: add(s, 'hard_drive', short) }] : []
    }]],
    5: [['section', (s) => {
      if (s.sections[0].door_hardware_by_others) return []
      const lockCount = n(s.units, ...LOCKS)
      const shorts = ([['card_reader', 'card readers'], ['door_contact', 'door contacts'], ['rex', 'REX']] as const)
        .map(([type, label]) => ({ type, label, have: n(s.units, type), short: lockCount - n(s.units, type) }))
        .filter((x) => x.short > 0)
      return shorts.length === 0 ? [] : [{
        message: `Doors: ${shorts.map((x) => `${f(lockCount)} locks, ${f(x.have)} ${x.label}`).join('; ')}`,
        shortfall: shorts.reduce((a, x) => a + x.short, 0), fix: add(s, shorts[0].type, shorts[0].short),
      }]
    }]],
    6: [['estimate', (s) => {
      const powered = locks(s).filter((u) => !item(u)?.self_powered)
      const count = n(powered, ...LOCKS)
      if (count <= 0) return []
      const [amps, outputs] = cap(s, (u) => u.type === 'lock_power_supply' || (u.type === 'access_controller' && !!item(u)?.self_powered),
        'amps', 'outputs')
      const drawn = demand(powered, 'amps')
      const fix = add(s, 'lock_power_supply', 1)
      return [
        // Amps are their own result, so outputs and amps never add and each half is dismissed on its own.
        ...(drawn !== null && drawn > amps ? [{ message: `Lock power: ${f(drawn)} A drawn, ${f(amps)} A available`,
          shortfall: drawn - amps, fix, part: 'amps' }] : []),
        ...(count > outputs ? [{ message: `Lock power: ${f(count)} locks, ${f(outputs)} outputs`, shortfall: count - outputs, fix }] : []),
      ]
    }]],
    7: [['section', (s) => runless(s, 'Card reader', 'card_reader', std.cable_ft_per_reader)]],
    8: [['estimate', (s) => when(n(locks(s), 'maglock') > 0 && n(s.units, 'fire_alarm_interface') <= 0,
      'Maglocks with no fire-alarm interface', add(s, 'fire_alarm_interface', 1))]],
    9: [['project', (s) => {
      const count = n(locks(s), ...LOCKS)
      if (count <= 0) return []
      const [doors] = cap(s, (u) => u.type === 'access_controller', 'doors')
      return count > doors ? [{ message: `Doors: ${f(count)}, controller capacity ${f(doors)}`, shortfall: count - doors, fix: add(s, 'access_controller', 1) }] : []
    }]],
    10: [['section', (s) => runless(s, 'WAP', 'wap', std.cable_ft_per_wap)]],
    11: [['project', (s) => {
      const copper = n(s.units, 'data_drop', 'camera', 'wap')
      if (copper <= 0) return []
      const [ports] = cap(s, (u) => u.type === 'patch_panel', 'ports')
      return copper > ports ? [{ message: `Patch panel ports: ${f(copper)} copper runs, ${f(ports)} ports`, shortfall: copper - ports,
        fix: add(s, 'patch_panel', 1) }] : []
    }]],
    12: [['project', (s) => when(n(s.units, 'poe_switch', 'nvr', 'access_controller', 'intrusion_panel') > 0 && n(s.units, 'ups') <= 0,
      'Head-end gear with no UPS', add(s, 'ups', 1))]],
    13: [['section', (s, rule) => {
      const feet = Number((rule.params as Record<string, unknown>).feet ?? 500)
      return when(n(s.units, 'cable') > feet && n(all, 'cable_support', 'conduit') <= 0,
        `Over ${f(feet)} ft of cable and no cable support or conduit`, null)
    }]],
    14: [['section', (s) => {
      const displays = n(s.units, 'display'), noMount = displays - n(s.units, 'mount')
      return [
        ...(noMount > 0 ? [{ message: `Display: ${f(noMount)} of ${f(displays)} without a mount`, shortfall: noMount, fix: add(s, 'mount', noMount) }] : []),
        ...runless(s, 'Display', 'display', std.cable_ft_per_camera, 'a video cable run'),
      ]
    }]],
    15: [['section', (s) => {
      const groups = new Map<string, LineRow[]>()
      for (const l of [...s.lines].sort(bySort)) {
        const k = l.item_id ? `i:${l.item_id}` : l.assembly_id ? `a:${l.assembly_id}` : null
        if (k) groups.set(k, [...(groups.get(k) ?? []), l])
      }
      const dups = [...groups.values()].filter((g) => g.length > 1)
      if (dups.length === 0) return []
      const extra = dups.flatMap((g) => g.slice(1))
      const names = dups.map((g) => (g[0].item_id ? items[g[0].item_id]?.name : undefined) ?? g[0].description)
      return [{ message: `Same item twice in this section: ${names.join(', ')}`, shortfall: extra.length,
        lineIds: extra.map((l) => l.id), fix: cell(extra[0].id, 'quantity') }]
    }]],
    16: [
      ['estimate', (s) => when(n(s.units, 'card_reader', 'access_controller', 'electric_strike', 'maglock', 'camera', 'nvr') > 0
        && n(s.units, 'programming_labour') <= 0, 'No programming or commissioning labor', add(s, 'programming_labour', 1))],
      ['section', (s) => {
        const priced = s.lines.filter((l) => {
          const cs = comps.get(l.id) ?? []
          return cs.length > 0 ? cs.some((c) => c.device_type === 'programming_labour' && c.unit_cost_cents !== 0)
            : l.device_type === 'programming_labour' && l.unit_cost_cents !== 0
        })
        return priced.length === 0 ? [] : [{ message: 'Labor priced as material: use hours', shortfall: priced.length,
          lineIds: priced.map((l) => l.id), fix: cell(priced[0].id, 'unit_cost_cents') }]
      }],
    ],
    17: [['estimate', (s) => when(s.units.some((u) => u.type === 'cable' && u.cable === 'cat_copper' && u.qty > 0)
      && !texts(s).some((t) => /test|certif|label|patch\s*cord/i.test(t)),
      'Horizontal cable with no testing, labelling or patch cords', null)]],
    18: [['estimate', (s) => when((n(s.units, 'conduit') > 0 || texts(s).some((t) => /penetrat|core drill/i.test(t)))
      && n(s.units, 'firestop') <= 0, 'Conduit or penetrations with no firestop', add(s, 'firestop', 1))]],
    19: [['section', (s, rule) => {
      const max = Number((rule.params as Record<string, unknown>).max_feet ?? 290)
      const long = s.lines.flatMap((l): Part[] => {
        if (l.measure !== 'length' || l.cable_kind !== 'cat_copper') return []
        const ft = Math.max(-Infinity, ...(marks.get(l.id) ?? []).map((m) =>
          polylineLength(m.points) * (ftPerPt.get(m.sheet_id) ?? 0) + (l.drop_per_run ?? 0) + std.service_loop_ft))
        return ft > max ? [{ message: `Cat copper run of ${f(ft)} ft is over ${f(max)} ft`, shortfall: 1, lineIds: [l.id],
          fix: { kind: 'takeoff', lineId: l.id } }] : []
      })
      const unscaled = s.lines.some((l) => l.measure === 'length')
        ? s.lines.filter((l) => l.measure === 'count').flatMap((l) => (marks.get(l.id) ?? []).filter((m) => ftPerPt.get(m.sheet_id) == null))
        : []
      const lineIds = [...new Set(unscaled.map((m) => m.line_id))]
      return [...long, ...(unscaled.length > 0 ? [{ message: `${unscaled.length} count marks on a sheet with no scale`,
        shortfall: unscaled.length, lineIds, fix: { kind: 'takeoff', lineId: lineIds[0] } as Fix }] : [])]
    }]],
    20: [['section', (s) => {
      const device = s.lines.filter((l) => {
        const cs = comps.get(l.id) ?? []
        return (l.device_type ?? 'other') !== 'other' || cs.some((c) => (c.device_type ?? 'other') !== 'other')
      })
      const hours = device.reduce((a, l) => a + l.labour_hours_per_unit
        + (comps.get(l.id) ?? []).reduce((b, c) => b + c.quantity_per * c.labour_hours_per_unit, 0), 0)
      if (device.length === 0 || hours !== 0) return []
      return [{ message: `No hours on ${device.length} device ${device.length === 1 ? 'line' : 'lines'}`, shortfall: device.length,
        lineIds: device.map((l) => l.id), fix: cell(device[0].id, 'labour_hours_per_unit') }]
    }]],
    21: [['section', (s) => flagged(s, (_, t) => !!t?.missingRate, 'Hours but no labor class or rate', 'labour_class_id')]],
    22: [['section', (s) => flagged(s, (_, t) => !!t?.zeroCost, 'Costs nothing', 'unit_cost_cents')]],
    23: [
      ['section', (s) => flagged(s, (_, t) => !!t && (t.costCents >= 0 ? t.sellCents < t.costCents : t.sellCents > t.costCents), 'Sell below cost', 'material_markup_bp')],
      // The estimate half is its own part, so it never merges with an alternate section's own line result.
      ['estimate', (s) => {
        const m = money(s)
        return m.sellCents < m.costCents ? [{ message: 'Sell below cost', shortfall: m.costCents - m.sellCents, fix: null, part: 'total' }] : []
      }],
    ],
    24: [['estimate', (s) => {
      const m = money(s).marginBp
      return m !== null && m < std.margin_floor_bp ? [{ message: `Net margin ${formatBp(m)} is below the ${formatBp(std.margin_floor_bp)} floor`,
        shortfall: std.margin_floor_bp - m, fix: null }] : []
    }]],
    25: [['section', (s, rule) => {
      const k = factor(rule)
      const share = ({ 2: 'a half', 3: 'a third', 4: 'a quarter' } as Record<number, string>)[k] ?? `1/${f(k)}`
      return priced(s, (u, c) => (u > k * c ? `Unit cost ${formatUnitCost(u)} is over ${f(k)}× the catalogue's ${formatUnitCost(c)}`
        : u < c / k ? `Unit cost ${formatUnitCost(u)} is under ${share} of the catalogue's ${formatUnitCost(c)}` : null))
    }]],
    26: [['section', (s, rule) => {
      const max = param(rule, 'max_cents_per_ft', 500), min = param(rule, 'min_feet', 50)
      const cable = (l: LineRow) => l.device_type === 'cable' && l.measure === 'length'
      return [
        ...flagged(s, (l) => cable(l) && l.unit_cost_cents > max, `Cable priced over ${formatCents(max)}/ft`, 'unit_cost_cents'),
        ...flagged(s, (l, t) => cable(l) && !!t && t.labourQty > 0 && t.labourQty < min,
          `Cable quantity under ${f(min)} ft: per box or per foot?`, 'quantity'),
      ]
    }]],
    27: [['section', (s, rule) => {
      const below = param(rule, 'below_pct', 30), rule25 = i.rules.find((r) => r.starter_no === 25 && r.enabled)
      // "Not caught by 25": rule 25's own test with its factor; with rule 25 off, 27 reports the price.
      return priced(s, (u, c) => (!(rule25 && over25(rule25, u, c)) && u < c * (1 - below / 100)
        ? `Unit cost ${Math.round((1 - u / c) * 100)}% below the catalogue's ${formatUnitCost(c)}` : null))
    }]],
  }
  const typed = (rule: CheckRule): Eval => (s) => {
    // Whole devices: 3 cameras at 0.5 mount each need 2 mounts.
    const short = Math.ceil(round2(n(s.units, rule.when_type!) * rule.needs_qty!)) - n(s.units, rule.needs_type!)
    return short > 0 ? [{ message: `Every ${deviceLabel(rule.when_type)} needs ${f(rule.needs_qty!)} ${deviceLabel(rule.needs_type)}: ${f(short)} short`,
      shortfall: short, fix: add(s, rule.needs_type!, short) }] : []
  }

  const out = new Map<string, CheckResult>()
  const put = (rule: CheckRule, sectionId: string | null, p: Part, part = p.part ?? '',
    key = `${rule.id}/${sectionId ?? ''}${part && `/${part}`}`, severity = rule.severity) => {
    const prev = out.get(key)
    if (prev) Object.assign(prev, { message: `${prev.message}; ${p.message}`, shortfall: prev.shortfall + p.shortfall,
      lineIds: [...prev.lineIds, ...(p.lineIds ?? [])] })
    else out.set(key, { key, ruleId: rule.id, starterNo: rule.starter_no, severity, sectionId, part, lineIds: p.lineIds ?? [],
      message: p.message, shortfall: p.shortfall, fix: p.fix, dismissed: false })
  }
  // One scope's parts merged into one per half (by `part`); a Cant becomes the rule's single "Can't check" note.
  const evaluate = (rule: CheckRule, fn: Eval, s: Scope, sectionId: string | null): Map<string, Part> => {
    let parts: Part[]
    try {
      parts = fn(s, rule)
    } catch (e) {
      if (e instanceof Cant && !out.has(`${rule.id}/cant`)) {
        put(rule, sectionId, { message: `Can't check ${CANT_TEXT[rule.starter_no ?? 0]}: a ${deviceLabel(e.unit.type)} line is not from the catalogue`,
          shortfall: 1, lineIds: [e.unit.lineId], fix: cell(e.unit.lineId, 'quantity') }, 'cant', `${rule.id}/cant`, 'note')
      } else if (e !== SKIP && !(e instanceof Cant)) throw e
      return new Map()
    }
    const m = new Map<string, Part>()
    for (const p of parts) {
      if (round2(p.shortfall) <= 0) continue // 3 × 1.1 A against 3.3 A is not short
      const k = p.part ?? '', prev = m.get(k)
      // The same text from two lines (rules 25-27) shows once; each line still counts.
      m.set(k, prev ? { ...prev, message: prev.message.split('; ').includes(p.message) ? prev.message : `${prev.message}; ${p.message}`,
        shortfall: prev.shortfall + p.shortfall, lineIds: [...new Set([...(prev.lineIds ?? []), ...(p.lineIds ?? [])])] } : p)
    }
    return m
  }
  const scope = (sections: SectionRow[], target: string, withSiblings: boolean): Scope => {
    const ids = new Set(sections.map((s) => s.id))
    return { sections, target, lines: d.lines.filter((l) => ids.has(l.section_id)),
      units: [...all.filter((u) => ids.has(u.sectionId)), ...(withSiblings ? sibUnits : [])] }
  }
  const base = sorted.filter((s) => !s.is_alternate)
  const target = (base[0] ?? sorted[0])?.id ?? ''

  for (const rule of i.rules) {
    if (!rule.enabled) continue
    const evals: [string, Eval][] = rule.starter_no === null ? [[rule.scope ?? 'section', typed(rule)]] : starters[rule.starter_no] ?? []
    for (const [kind, fn] of evals) {
      if (kind === 'section') {
        for (const sec of sorted) {
          for (const p of evaluate(rule, fn, scope([sec], sec.id, false), sec.id).values()) put(rule, sec.id, p)
        }
        continue
      }
      // Base, then base plus each alternate; an alternate that changes nothing is dropped.
      // "Nothing" is the same shortfall from the same halves (message with its numbers taken out).
      const shape = (x: Part | null) => x && x.message.replace(/\d[\d.,]*/g, '')
      const bs = evaluate(rule, fn, scope(base, target, kind === 'project'), null)
      for (const b of bs.values()) put(rule, null, b)
      for (const alt of sorted.filter((s) => s.is_alternate)) {
        for (const [k, p] of evaluate(rule, fn, scope([...base, alt], alt.id, kind === 'project'), alt.id)) {
          const b = bs.get(k) ?? null
          if (round2(p.shortfall) !== round2(b?.shortfall ?? 0) || shape(p) !== shape(b))
            put(rule, alt.id, { ...p, message: `${p.message} (with ${alt.name})` })
        }
      }
    }
  }

  const order = new Map(sorted.map((s, k) => [s.id, k]))
  const fed = (lineId: string) => marks.has(lineId)
  return [...out.values()]
    .map((r) => {
      const shortfall = round2(r.shortfall)
      return {
        ...r, shortfall,
        fix: r.fix?.kind === 'cell' && fed(r.fix.lineId) ? { kind: 'takeoff' as const, lineId: r.fix.lineId } : r.fix,
        dismissed: i.dismissals.some((x) => x.rule_id === r.ruleId && x.section_id === r.sectionId && x.part === r.part
          && shortfall <= x.shortfall),
      }
    })
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1)
      || (order.get(a.sectionId ?? '') ?? -1) - (order.get(b.sectionId ?? '') ?? -1))
}

// The cable-per-device Qty hint (spec section 4, house-standard form) for a typed length cable line.
const HINT_DEVICES: Partial<Record<CableKind, [DeviceType, string, keyof HouseStandards][]>> = {
  cat_copper: [['camera', 'camera', 'cable_ft_per_camera'], ['wap', 'WAP', 'cable_ft_per_wap'], ['data_drop', 'data drop', 'cable_ft_per_drop']],
  composite_reader: [['card_reader', 'card reader', 'cable_ft_per_reader']],
}
function hint(d: EstimateData, totals: EstimateTotals, lineId: string, s: HouseStandards): { text: string; feet: number } | null {
  const l = d.lines.find((x) => x.id === lineId)
  if (!l || l.measure !== 'length' || l.device_type !== 'cable' || d.marks.some((m) => m.line_id === lineId)) return null
  const inSection = new Set(d.lines.filter((x) => x.section_id === l.section_id).map((x) => x.id))
  if (d.components.some((c) => inSection.has(c.line_id) && c.device_type === 'cable')) return null
  const counts = deviceCounts(d, totals, [l.section_id])
  const terms = (HINT_DEVICES[l.cable_kind ?? 'other'] ?? []).flatMap(([type, label, field]) => {
    const n = counts.get(type) ?? 0
    return n > 0 ? [{ text: `${f(s[field])} ft per ${label}`, feet: n * s[field] }] : []
  })
  const feet = terms.reduce((a, t) => a + t.feet, 0)
  return feet > 0 ? { text: `Standard: ${terms.map((t) => t.text).join(', ')} = ${f(feet)} ft`, feet } : null
}
export const cableHint = (d: EstimateData, totals: EstimateTotals, lineId: string, s: HouseStandards): string | null =>
  hint(d, totals, lineId, s)?.text ?? null
export const cableHintFeet = (d: EstimateData, totals: EstimateTotals, lineId: string, s: HouseStandards): number | null =>
  hint(d, totals, lineId, s)?.feet ?? null
