// Device types, cable kinds and section kinds: labels, and the name-based guess the office confirms once.
// Crew-safe: imports only database types.
import type { Database } from '@/lib/database.types'

export type DeviceType = Database['public']['Enums']['device_type']
export type CableKind = Database['public']['Enums']['cable_kind']
export type SectionKind = Database['public']['Enums']['section_kind']

// Spec section 5 wording and order (the enum's order).
export const DEVICE_TYPES: { id: DeviceType; label: string }[] = [
  { id: 'camera', label: 'Camera' },
  { id: 'card_reader', label: 'Card reader' },
  { id: 'electric_strike', label: 'Electric strike' },
  { id: 'maglock', label: 'Maglock' },
  { id: 'lock_power_supply', label: 'Lock power supply' },
  { id: 'rex', label: 'REX' },
  { id: 'door_contact', label: 'Door contact' },
  { id: 'access_controller', label: 'Access controller' },
  { id: 'fire_alarm_interface', label: 'Fire-alarm interface' },
  { id: 'wap', label: 'WAP' },
  { id: 'data_drop', label: 'Data drop' },
  { id: 'cable', label: 'Cable' },
  { id: 'poe_switch', label: 'PoE switch' },
  { id: 'poe_injector', label: 'PoE injector' },
  { id: 'camera_power_supply', label: 'Camera power supply' },
  { id: 'nvr', label: 'NVR' },
  { id: 'nvr_licence', label: 'NVR licence' },
  { id: 'hard_drive', label: 'Hard drive' },
  { id: 'patch_panel', label: 'Patch panel' },
  { id: 'ups', label: 'UPS' },
  { id: 'cable_support', label: 'Cable support (J-hook, tray)' },
  { id: 'conduit', label: 'Conduit' },
  { id: 'firestop', label: 'Firestop' },
  { id: 'display', label: 'Display' },
  { id: 'mount', label: 'Mount' },
  { id: 'intrusion_panel', label: 'Intrusion panel' },
  { id: 'keypad', label: 'Keypad' },
  { id: 'motion_pir', label: 'Motion/PIR' },
  { id: 'glass_break', label: 'Glass-break' },
  { id: 'siren', label: 'Siren' },
  { id: 'intercom', label: 'Intercom/door station' },
  { id: 'gate_operator', label: 'Gate operator' },
  { id: 'speaker', label: 'Speaker' },
  { id: 'amplifier', label: 'Amplifier' },
  { id: 'media_converter', label: 'Media converter' },
  { id: 'enclosure', label: 'Enclosure/back box' },
  { id: 'programming_labour', label: 'Programming/labor' },
  { id: 'other', label: 'Other' },
]

// A style refines a type (device icons spec). Picked by hand, never guessed; only these types have styles.
export type DeviceStyle = Database['public']['Enums']['device_style']
export const STYLES_FOR: Partial<Record<DeviceType, readonly DeviceStyle[]>> = {
  camera: ['dome', 'bullet', 'turret', 'ptz', 'fisheye', 'multisensor', 'lpr', 'box'],
  card_reader: ['reader_standard', 'reader_keypad'],
}
export const STYLE_LABEL: Record<DeviceStyle, string> = {
  dome: 'Dome', bullet: 'Bullet', turret: 'Turret', ptz: 'PTZ', fisheye: 'Fisheye 360', multisensor: 'Multi-sensor', lpr: 'LPR',
  box: 'Box', reader_standard: 'Standard reader', reader_keypad: 'Keypad reader',
}
// The style kept when the type changes: only one that fits the new type (the database refuses the rest).
export const fittingStyle = (type: DeviceType | null, style: DeviceStyle | null): DeviceStyle | null =>
  style && type && STYLES_FOR[type]?.includes(style) ? style : null

export const CABLE_KINDS: { id: CableKind; label: string }[] = [
  { id: 'cat_copper', label: 'Cat copper' },
  { id: 'fiber', label: 'Fiber' },
  { id: 'composite_reader', label: 'Composite/reader' },
  { id: 'coax', label: 'Coax' },
  { id: 'speaker', label: 'Speaker' },
  { id: 'other', label: 'Other' },
]

export const SECTION_KINDS: { id: SectionKind; label: string }[] = [
  { id: 'cameras', label: 'Cameras' },
  { id: 'access_control', label: 'Access control' },
  { id: 'data_wap', label: 'Data / WAP' },
  { id: 'intrusion_av_intercom', label: 'Intrusion/AV/intercom' },
  { id: 'head_end', label: 'Head-end' },
  { id: 'other', label: 'Other' },
]

const deviceLabels = Object.fromEntries(DEVICE_TYPES.map((t) => [t.id, t.label])) as Record<DeviceType, string>
export const deviceLabel = (t: DeviceType | null) => deviceLabels[t ?? 'other']

// First match wins, so the more specific patterns come first (a lock power supply is not a lock).
const typeGuesses: [RegExp, DeviceType][] = [
  [/programming|commission|labor|labour/, 'programming_labour'],
  [/nvr.*licen|licen.*(channel|camera)/, 'nvr_licence'],
  [/poe.*inject|injector/, 'poe_injector'],
  [/poe.*switch|switch.*poe|network switch/, 'poe_switch'],
  [/camera.*power|cctv.*power/, 'camera_power_supply'],
  [/lock.*power|access.*power|power supply.*lock/, 'lock_power_supply'],
  [/\bups\b|battery backup/, 'ups'],
  [/\bnvr\b|recorder/, 'nvr'],
  [/hard drive|\bhdd\b|surveillance drive/, 'hard_drive'],
  [/patch panel/, 'patch_panel'],
  [/fire.?alarm|\bfai\b|fa relay/, 'fire_alarm_interface'],
  [/maglock|mag lock|electromagnetic lock/, 'maglock'],
  [/strike/, 'electric_strike'],
  [/\brex\b|request.to.exit|exit button|motion.*exit/, 'rex'],
  [/door contact|door position|\bdps\b/, 'door_contact'],
  [/reader|prox/, 'card_reader'],
  [/controller|\bacu\b/, 'access_controller'],
  [/camera|dome|bullet|ptz|turret/, 'camera'],
  [/\bwap\b|access point/, 'wap'],
  [/j-?hook|cable tray|ladder rack|bridle/, 'cable_support'],
  [/conduit|\bemt\b|raceway/, 'conduit'],
  [/firestop|fire stop|fire caulk|sleeve/, 'firestop'],
  [/media converter/, 'media_converter'],
  [/display|monitor|\btv\b/, 'display'],
  [/mount|bracket|pole/, 'mount'],
  [/back ?box|enclosure|junction box/, 'enclosure'],
  [/intrusion panel|alarm panel/, 'intrusion_panel'],
  [/keypad/, 'keypad'],
  [/motion|\bpir\b/, 'motion_pir'],
  [/glass.?break/, 'glass_break'],
  [/siren|strobe|horn/, 'siren'],
  [/intercom|door station/, 'intercom'],
  [/gate operator/, 'gate_operator'],
  [/amplifier|\bamp\b/, 'amplifier'],
  [/speaker/, 'speaker'],
  [/jack|keystone|data drop/, 'data_drop'],
]

export function guessDeviceType(item: { name: string; category: string; measure: 'count' | 'length' }): DeviceType {
  const text = `${item.name} ${item.category}`.toLowerCase()
  const hit = typeGuesses.find(([re]) => re.test(text))
  if (hit) return hit[1]
  return item.measure === 'length' || /cable|cat ?[56]|fiber|fibre|coax|wire/.test(text) ? 'cable' : 'other'
}

const kindGuesses: [RegExp, CableKind][] = [
  [/fiber|fibre|om[34]|os2/, 'fiber'],
  [/coax|rg-?(6|59)/, 'coax'],
  [/composite|reader cable|access cable/, 'composite_reader'],
  [/speaker/, 'speaker'],
  [/cat ?[56]|utp|stp|plenum|riser/, 'cat_copper'],
]

// Null unless the item guesses as cable. Category and measure count toward that when given.
export function guessCableKind(item: { name: string; category?: string; measure?: 'count' | 'length' }): CableKind | null {
  if (guessDeviceType({ category: '', measure: 'count', ...item }) !== 'cable') return null
  const name = item.name.toLowerCase()
  return kindGuesses.find(([re]) => re.test(name))?.[1] ?? 'other'
}

// Median labour hours per unit for each type, over active, typed items with hours.
export function medianHoursByType(
  items: { device_type: DeviceType | null; labour_hours_per_unit: number; is_active: boolean }[],
): Partial<Record<DeviceType, number>> {
  const byType: Partial<Record<DeviceType, number[]>> = {}
  for (const i of items) {
    if (i.is_active && i.device_type && i.labour_hours_per_unit > 0) (byType[i.device_type] ??= []).push(i.labour_hours_per_unit)
  }
  return Object.fromEntries(
    Object.entries(byType).map(([t, hours]) => {
      const h = hours!.sort((a, b) => a - b)
      const mid = h.length >> 1
      return [t, h.length % 2 ? h[mid] : (h[mid - 1] + h[mid]) / 2]
    }),
  )
}

type ItemRow = Database['public']['Tables']['items']['Row']
export type CapacityField = 'ports' | 'poe_watts' | 'poe_draw_w' | 'channels' | 'outputs' | 'amps' | 'doors' | 'hfov_deg'
const capacityLabels: Record<CapacityField, string> = {
  ports: 'ports', poe_watts: 'PoE watts', poe_draw_w: 'PoE draw (W)', channels: 'channels', outputs: 'outputs', amps: 'amps', doors: 'doors',
  hfov_deg: 'horizontal field of view',
}
// The numbers each capacity check (rules 2, 3, 6, 9, 11) reads from an item of that type.
const capacityNeeds: Partial<Record<DeviceType, Exclude<CapacityField, 'hfov_deg'>[]>> = {
  poe_switch: ['ports', 'poe_watts'], poe_injector: ['poe_watts'], camera: ['poe_draw_w'], wap: ['poe_draw_w'], nvr: ['channels'], nvr_licence: ['channels'],
  lock_power_supply: ['amps', 'outputs'], electric_strike: ['amps'], maglock: ['amps'], access_controller: ['doors'],
  patch_panel: ['ports'],
}

// The capacity numbers an item of this type holds: what the checks read, and an access controller's own
// power numbers (read when it is self-powered), and a camera's horizontal field of view (it starts a walk pin's view cone;
// no check reads it), so the item form shows them and keeps no others.
export const capacityFields = (type: DeviceType | null): CapacityField[] =>
  type === 'access_controller' ? ['doors', 'outputs', 'amps'] : type === 'camera' ? [...capacityNeeds.camera!, 'hfov_deg'] : (type && capacityNeeds[type]) || []

// Settings' "Can't check" list: active catalogue items missing a number a check needs.
export function cantCheckList(items: Pick<ItemRow, 'name' | 'is_active' | 'device_type' | 'ports' | 'poe_watts' | 'poe_draw_w'
  | 'channels' | 'outputs' | 'amps' | 'doors' | 'self_powered'>[]): string[] {
  return items.filter((i) => i.is_active && i.device_type).flatMap((i) => {
    let fields = capacityNeeds[i.device_type!] ?? []
    if ((i.device_type === 'electric_strike' || i.device_type === 'maglock') && i.self_powered) fields = []
    if (i.device_type === 'access_controller' && i.self_powered) fields = ['doors', 'outputs', 'amps']
    return fields.filter((f) => i[f] === null).map((f) => `Can't check: set ${capacityLabels[f]} on ${i.name}`)
  })
}
