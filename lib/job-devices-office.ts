// The office job page's Devices & cable view: per-system tiles, the cable on the material list, the devices table rows
// and the closets with their switches' PoE. Pure; no money (items are read for poe_watts and poe_draw_w only).
import { iconFor } from './device-icons'
import { CABLE_KINDS, type CableKind, type DeviceType } from './device-types'
import type { Device, ExpectedGroup, ExpectedSlot } from './devices'

export const SYSTEMS = ['Cameras', 'Access control', 'Intercom', 'Intrusion', 'Network / cabling', 'AV', 'Other'] as const
export type System = (typeof SYSTEMS)[number]
export const systemOf = (type: DeviceType | null): System => iconFor(type, null).group as System

export type CableMaterial = { id: string; description: string; cable_kind: CableKind | null; quantity: number; unit: string }
export type Poe = { id: string; poe_watts: number | null; poe_draw_w: number | null }

export type Tile = { system: System; type: DeviceType; recorded: number; expected: number; slots: boolean[]; caption: string }
export type Cabling = { lines: string[]; caption: string }
export type DeviceRow = {
  key: string; system: System; type: DeviceType | null; label: string; location: string; closet: string; panel: string
  cableId: string; switchAt: string; device: Device | null
}
export type Switch = { label: string; used: number; budget: number | null; text: string; tone: 'ok' | 'warn' | 'over' }
export type Closet = { name: string; devices: number; cableIds: number; switches: Switch[]; ups: string[] }

const NO_CLOSET = 'No closet'
const fmtNum = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 })

export function officeDevices(a: {
  jobId: string; groups: ExpectedGroup[]; extra: Device[]; siteDevices: Device[]; cable: CableMaterial[]; poe: Poe[]
}): { tiles: Tile[]; cabling: Cabling | null; rows: DeviceRow[]; closets: Closet[] } {
  const byId = new Map(a.siteDevices.map((d) => [d.id, d]))
  const poe = new Map(a.poe.map((p) => [p.id, p]))

  // Tiles: one per system with expected devices, in SYSTEMS order; the caption names up to two of its groups.
  const tiles: Tile[] = []
  for (const system of SYSTEMS) {
    const gs = a.groups.filter((g) => systemOf(g.deviceType) === system && g.slots.length > 0)
    if (gs.length === 0) continue
    const slots = gs.flatMap((g) => g.slots.map((s) => !!s.recorded))
    tiles.push({ system, type: gs[0].deviceType, recorded: slots.filter(Boolean).length, expected: slots.length, slots,
      caption: gs.slice(0, 2).map((g) => g.description).join(' · ') })
  }

  // Cabling: planned length per cable kind ("1,200 ft Cat copper"); other units as typed.
  const byKind = new Map<string, number>()
  for (const m of a.cable) {
    if (!m.cable_kind) continue
    const key = `${m.unit.trim() || 'ft'}|${m.cable_kind}`
    byKind.set(key, (byKind.get(key) ?? 0) + m.quantity)
  }
  const cabling = byKind.size === 0 ? null : {
    lines: [...byKind].map(([key, n]) => {
      const [unit, kind] = key.split('|')
      return `${fmtNum(n)} ${unit} ${CABLE_KINDS.find((k) => k.id === kind)?.label ?? kind}`
    }),
    caption: [...new Set(a.cable.filter((m) => m.cable_kind).map((m) => m.description))].slice(0, 2).join(' · '),
  }

  const switchAt = (d: Device | null) => d ? [d.switch_id ? byId.get(d.switch_id)?.label ?? '' : '', d.switch_port].filter(Boolean).join(' / ') : ''
  const row = (key: string, type: DeviceType | null, s: Pick<ExpectedSlot, 'label' | 'location'> | null, d: Device | null): DeviceRow => ({
    key, system: systemOf(d?.device_type ?? type), type: d?.device_type ?? type, label: d?.label || s?.label || '',
    location: d?.location || s?.location || '', closet: d?.closet.trim() ?? '',
    panel: d ? [d.patch_panel, d.panel_port].filter((x) => x.trim()).join(' / ') : '', cableId: d?.cable_id.trim() ?? '', switchAt: switchAt(d), device: d,
  })
  const rows = [
    ...a.groups.flatMap((g) => g.slots.map((s) => row(s.key, s.deviceType, s, s.recorded))),
    ...a.extra.map((d) => row(d.id, d.device_type, null, d)),
  ]

  // Closets: the job's active devices by closet name ("No closet" last), with each switch in it and its PoE load.
  const onJob = a.siteDevices.filter((d) => d.status === 'active' && d.job_id === a.jobId)
  const names = [...new Set(onJob.map((d) => d.closet.trim() || NO_CLOSET))]
    .sort((x, y) => (x === NO_CLOSET ? 1 : y === NO_CLOSET ? -1 : x.localeCompare(y, undefined, { numeric: true })))
  const active = a.siteDevices.filter((d) => d.status === 'active')
  const closets = names.map((name): Closet => {
    const here = onJob.filter((d) => (d.closet.trim() || NO_CLOSET) === name)
    const switches = here.filter((d) => d.device_type === 'poe_switch').map((sw): Switch => {
      const fed = active.filter((d) => d.switch_id === sw.id)
      const draws = fed.map((d) => (d.item_id ? poe.get(d.item_id)?.poe_draw_w ?? null : null))
      const used = draws.reduce<number>((t, w) => t + (w ?? 0), 0)
      const budget = sw.item_id ? poe.get(sw.item_id)?.poe_watts ?? null : null
      const known = budget !== null && draws.every((w) => w !== null)
      const share = budget ? used / budget : 0
      return { label: sw.label || 'Switch', used, budget, text: known ? `${fmtNum(used)} / ${fmtNum(budget!)} W` : '— W',
        tone: share > 1 ? 'over' : share >= 0.8 ? 'warn' : 'ok' }
    })
    return { name, devices: here.length, cableIds: here.filter((d) => d.cable_id.trim()).length, switches,
      ups: here.filter((d) => d.device_type === 'ups').map((d) => d.label || 'UPS') }
  })
  return { tiles, cabling, rows, closets: names.length === 1 && names[0] === NO_CLOSET ? [] : closets }
}
