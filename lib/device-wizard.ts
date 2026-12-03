// Crew-safe: the guided device wizard's tiles, questions and smart defaults (no AI: prefilled from what LVE already
// knows about the job and the site). Imports device types, device rules and the device form only, never money.
import { blankDeviceForm, type DeviceForm } from './device-form'
import { DEVICE_TYPES, type DeviceType } from './device-types'
import { nextLabel, nextPort, RECORDABLE, type Device, type ExpectedGroup, type ExpectedSlot } from './devices'

export type Question =
  | 'where' | 'model' | 'serial' | 'mac' | 'ip' | 'nvr' | 'mount' | 'switch' | 'patch' | 'vlan' | 'hostname'
  | 'door' | 'controller' | 'lock' | 'notes' | 'login' | 'photo'

const HEAD_END: ReadonlySet<DeviceType> = new Set<DeviceType>(['poe_switch', 'nvr', 'access_controller'])
export const isHeadEnd = (t: DeviceType | null) => !!t && HEAD_END.has(t)

// One question per slide, per type (spec section 1). Label and location ('where') are always first and required.
export function questionsFor(type: DeviceType | null): Question[] {
  if (type === 'camera') return ['where', 'model', 'serial', 'mac', 'ip', 'nvr', 'mount', 'switch', 'patch', 'photo']
  if (type === 'card_reader') return ['where', 'door', 'model', 'controller', 'lock', 'serial', 'photo']
  if (type === 'wap') return ['where', 'model', 'serial', 'mac', 'ip', 'switch', 'vlan', 'photo']
  if (isHeadEnd(type)) return ['where', 'model', 'serial', 'mac', 'ip', 'hostname', 'notes', 'login', 'photo']
  return ['where', 'model', 'serial', 'notes', 'photo']
}

// The form fields a slide owns: Skip empties them, so a guessed value is never saved for a step the tech skipped.
export const QUESTION_FIELDS: Record<Question, (keyof DeviceForm)[]> = {
  where: ['label', 'location', 'closet'], model: ['manufacturer', 'model'], serial: ['serial'], mac: ['mac'],
  ip: ['ip', 'gateway'], nvr: ['nvr_id', 'nvr_channel'], mount: ['mount_height', 'lens'],
  switch: ['closet', 'switch_id', 'switch_port'], patch: ['patch_panel', 'panel_port', 'cable_id'], vlan: ['vlan'],
  hostname: ['hostname'], door: ['door'], controller: ['controller_id', 'reader_port'], lock: [], notes: ['notes'],
  login: ['login_ref'], photo: [],
}

const typeLabel = (t: DeviceType) => DEVICE_TYPES.find((d) => d.id === t)?.label ?? t

// What the tech picks on slide 1. slot: a slot from the prints, or one of a material line's expected devices.
export interface WizardPick { deviceType: DeviceType; slot?: ExpectedSlot }
export interface WizardTile { key: string; title: string; detail: string; pick: WizardPick }

// Slide 1's tiles, in the spec's order: the prints' open slots ("Camera 3 of 12 – Lobby"), then this job's material
// lines with devices still to record, then every recordable type and Other.
export function wizardTiles(groups: ExpectedGroup[]): WizardTile[] {
  const tiles: WizardTile[] = []
  const typed = new Set<DeviceType>(groups.map((g) => g.deviceType))
  for (const g of groups) {
    if (g.onPrints === null) continue
    g.slots.forEach((s, i) => {
      if (s.recorded || !s.slotId) return
      tiles.push({
        key: `slot:${s.key}`, title: `${typeLabel(s.deviceType)} ${i + 1} of ${g.slots.length}${s.location ? ` – ${s.location}` : ''}`,
        detail: [s.label, [s.manufacturer, s.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '), pick: { deviceType: s.deviceType, slot: s },
      })
    })
  }
  for (const g of groups) {
    if (g.onPrints !== null || !g.materialId) continue
    const open = g.slots.filter((s) => !s.recorded)
    if (open.length === 0) continue
    tiles.push({ key: `material:${g.materialId}`, title: g.description, detail: `${open.length} of ${g.slots.length} still to record`,
      pick: { deviceType: g.deviceType, slot: open[0] } })
  }
  const order = [...typed, ...DEVICE_TYPES.map((t) => t.id).filter((t) => RECORDABLE.has(t) && !typed.has(t)), 'other' as const]
  for (const t of order) tiles.push({ key: `type:${t}`, title: typeLabel(t), detail: '', pick: { deviceType: t } })
  return tiles
}

const newest = (ds: Device[]) => [...ds].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
const host = (ip: string | null) => (ip ?? '').trim().split('/')[0]

// The next address after `from` in its last octet that no device at the site has. Keeps a /mask if `from` had one.
// shortcut: counts only the last octet (a /24), up to .254; upgrade if a site ever runs cameras across a /23.
export function nextFreeIp(from: string | null, used: (string | null)[]): string {
  const m = (from ?? '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/\d{1,2})?$/)
  if (!m) return ''
  const taken = new Set(used.map(host))
  for (let n = Number(m[4]) + 1; n <= 254; n++) {
    const ip = `${m[1]}.${m[2]}.${m[3]}.${n}`
    if (!taken.has(ip)) return ip + (m[5] ?? '')
  }
  return ''
}

// The channel after the highest one on that NVR (1 on an empty NVR); '' past 512.
export function nextFreeChannel(nvrId: string, devices: Device[]): string {
  const max = Math.max(0, ...devices.filter((d) => d.nvr_id === nvrId && d.nvr_channel !== null).map((d) => d.nvr_channel!))
  return max < 512 ? String(max + 1) : ''
}

// What a switch hands the next device on it: the port after its highest, and the VLAN and gateway of the newest
// device on it that has each.
export function onSwitch(switchId: string, devices: Device[]): { port: string; vlan: string; gateway: string } {
  const on = devices.filter((d) => d.switch_id === switchId)
  return {
    port: nextPort(on.map((d) => d.switch_port)),
    vlan: newest(on.filter((d) => d.vlan !== null))?.vlan?.toString() ?? '',
    gateway: newest(on.filter((d) => !!d.gateway))?.gateway ?? '',
  }
}

// The first slide's prefilled form: model from the slot or material line, label and location from the slot, and from
// the newest device of this type at the site the same closet, NVR, switch, controller, mount and lens, with the next
// free IP, channel and ports. Checked against every active device at the site, so nothing repeats.
export function wizardStart(pick: WizardPick, siteDevices: Device[]): DeviceForm {
  const active = siteDevices.filter((d) => d.status === 'active')
  const t = pick.deviceType
  const last = newest(active.filter((d) => d.device_type === t))
  const s = pick.slot
  const fromLine = !!(s?.manufacturer || s?.model)
  const f: DeviceForm = {
    ...blankDeviceForm(), device_type: t,
    label: s?.label || nextLabel(t, active.map((d) => d.label)), location: s?.location ?? '',
    manufacturer: fromLine ? s!.manufacturer : last?.manufacturer ?? '', model: fromLine ? s!.model : last?.model ?? '',
    closet: last?.closet ?? '', mount_height: last?.mount_height ?? '', lens: last?.lens ?? '',
    ip: nextFreeIp(last?.ip ?? null, active.map((d) => d.ip)),
  }
  if (t === 'camera' && last?.nvr_id) Object.assign(f, { nvr_id: last.nvr_id, nvr_channel: nextFreeChannel(last.nvr_id, active) })
  if (t === 'card_reader' && last?.controller_id) {
    Object.assign(f, { controller_id: last.controller_id, reader_port: nextPort(active.filter((d) => d.controller_id === last.controller_id).map((d) => d.reader_port)) })
  }
  if (last?.switch_id) {
    const sw = onSwitch(last.switch_id, active)
    Object.assign(f, { switch_id: last.switch_id, switch_port: sw.port, vlan: sw.vlan, gateway: sw.gateway })
  }
  return f
}

// "Add another like this": the next open slot of the saved device's group (the slot's label and location), else the
// same type; everything else comes again from wizardStart, which now counts the saved device.
export function nextPickLike(saved: Device, groups: ExpectedGroup[]): WizardPick {
  const t = (saved.device_type ?? 'other') as DeviceType
  const group = groups.find((g) => g.slots.some((s) => s.recorded?.id === saved.id))
  const open = group?.slots.find((s) => !s.recorded)
  return open ? { deviceType: open.deviceType, slot: open } : { deviceType: t }
}

// Card readers' lock slide has no columns of its own: it becomes one line of the config notes.
export interface LockAnswers { lock: string; rex: '' | 'yes' | 'no'; dps: '' | 'yes' | 'no' }
export function lockLine(a: LockAnswers): string {
  const yn = (v: string) => (v === 'yes' ? 'yes' : 'no')
  return [a.lock && `Lock: ${a.lock}`, a.rex && `REX: ${yn(a.rex)}`, a.dps && `Door contact: ${yn(a.dps)}`].filter(Boolean).join('. ')
}

// "Expected left: 4 cameras, 1 card reader": the job's open slots by type, in the expected list's order.
export function expectedLeft(groups: ExpectedGroup[]): string {
  const left = new Map<DeviceType, number>()
  for (const g of groups) for (const s of g.slots) if (!s.recorded) left.set(s.deviceType, (left.get(s.deviceType) ?? 0) + 1)
  return [...left].map(([t, n]) => `${n} ${n === 1 ? lower(typeLabel(t)) : plural(lower(typeLabel(t)))}`).join(', ')
}
// "Camera" -> "camera", "PoE switch" and "NVR" stay as they are
const lower = (label: string) => (/^[A-Z][a-z]+(\s|$)/.test(label) ? label[0].toLowerCase() + label.slice(1) : label)
const plural = (label: string) => (/(s|x|ch|sh)$/.test(label) ? `${label}es` : `${label}s`)
