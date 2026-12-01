// Crew-safe: the device registry's rules and reads, used by tech screens and by the office. Imports lib/device-types,
// lib/sites, lib/paging and types only, never a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { DEVICE_TYPES, type DeviceType } from './device-types'
import { fetchAll } from './paging'
import { SITE_REFUSED } from './sites'

type Db = SupabaseClient<Database>
type DeviceRow = Database['public']['Tables']['devices']['Row']
// macaddr and inet come back from PostgREST as text; the generated types say unknown.
export type Device = Omit<DeviceRow, 'mac' | 'ip' | 'gateway'> & { mac: string | null; ip: string | null; gateway: string | null }
export type DeviceEvent = Database['public']['Tables']['device_events']['Row']
export type DeviceSlot = Database['public']['Tables']['device_slots']['Row']
export type DeviceInput = Omit<Device, 'created_at' | 'installed_on' | 'installed_by' | 'status' | 'replaces_id' | 'warranty_ends'>
type JobMaterial = Database['public']['Tables']['job_materials']['Row']
export type MaterialForDevices = Pick<JobMaterial, 'id' | 'item_id' | 'device_type' | 'description' | 'manufacturer' | 'part_number' | 'quantity' | 'sort_order'>

export const RECORDABLE: ReadonlySet<DeviceType> = new Set<DeviceType>([
  'camera', 'card_reader', 'access_controller', 'wap', 'poe_switch', 'nvr', 'intrusion_panel', 'keypad', 'intercom',
  'gate_operator', 'display', 'amplifier', 'ups', 'media_converter', 'lock_power_supply', 'camera_power_supply',
])

export const LABEL_PREFIX: Record<string, string> = {
  camera: 'CAM', card_reader: 'RDR', access_controller: 'ACP', wap: 'WAP', poe_switch: 'SW', nvr: 'NVR',
  intrusion_panel: 'PNL', keypad: 'KP', intercom: 'INT', gate_operator: 'GATE', display: 'DSP', amplifier: 'AMP',
  ups: 'UPS', media_converter: 'MC', lock_power_supply: 'LPS', camera_power_supply: 'CPS',
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The type's prefix and 1 + the highest number already used with it, two digits minimum.
export function nextLabel(type: DeviceType | null, labels: string[]): string {
  const prefix = (type && LABEL_PREFIX[type]) || 'DEV'
  const re = new RegExp(`^${escapeRe(prefix)}-(\\d+)$`, 'i')
  let max = 0
  for (const l of labels) {
    const m = l.trim().match(re)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`
}

// The port after the highest numbered one, in its form: Gi1/0/14 -> Gi1/0/15, 14 -> 15. '' when none is numbered.
export function nextPort(ports: string[]): string {
  let best: { prefix: string; n: number } | null = null
  for (const p of ports) {
    const m = p.trim().match(/^(.*?)(\d+)$/)
    if (m && (!best || Number(m[2]) > best.n)) best = { prefix: m[1], n: Number(m[2]) }
  }
  return best ? `${best.prefix}${best.n + 1}` : ''
}

// What a new device on this switch starts with: the next port, and the VLAN of the newest device on it that has one.
export function switchDefaults(switchId: string, devices: Device[]): { port: string; vlan: number | null } {
  const on = devices.filter((d) => d.switch_id === switchId && d.status === 'active')
  const withVlan = on.filter((d) => d.vlan !== null).sort((a, b) => b.created_at.localeCompare(a.created_at))
  return { port: nextPort(on.map((d) => d.switch_port)), vlan: withVlan[0]?.vlan ?? null }
}

export interface ExpectedSlot {
  key: string; slotId: string | null; materialId: string | null; deviceType: DeviceType; itemId: string | null
  description: string; manufacturer: string; model: string; label: string; location: string; recorded: Device | null
}
export interface ExpectedGroup {
  materialId: string | null; deviceType: DeviceType; description: string; onPrints: number | null
  onMaterialList: number | null; slots: ExpectedSlot[]
}

const typeLabel = (t: DeviceType) => DEVICE_TYPES.find((d) => d.id === t)?.label ?? t
const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order

// The job's expected list: the prints' slots where there are any, else the material list's quantities.
export function expectedDevices(materials: MaterialForDevices[], slots: DeviceSlot[], devices: Device[], jobId: string):
  { groups: ExpectedGroup[]; extra: Device[]; atSite: Device[]; recorded: number; expected: number } {
  const active = devices.filter((d) => d.status === 'active')
  const onJob = active.filter((d) => d.job_id === jobId)
  const bySlot = new Map(onJob.filter((d) => d.slot_id).map((d) => [d.slot_id!, d]))
  const used = new Set<string>()
  const fromSlot = (s: DeviceSlot, m: MaterialForDevices | null): ExpectedSlot => {
    const recorded = bySlot.get(s.id) ?? null
    if (recorded) used.add(recorded.id)
    return {
      key: s.id, slotId: s.id, materialId: m?.id ?? null, deviceType: s.device_type, itemId: m?.item_id ?? null,
      description: m?.description ?? typeLabel(s.device_type), manufacturer: m?.manufacturer ?? '', model: m?.part_number ?? '',
      label: s.label, location: s.location, recorded,
    }
  }
  const groups: ExpectedGroup[] = []
  const materialIds = new Set<string>()
  for (const m of [...materials].sort(bySort)) {
    if (!m.device_type || !RECORDABLE.has(m.device_type)) continue
    materialIds.add(m.id)
    const linked = slots.filter((s) => s.job_material_id === m.id).sort(bySort)
    const onMaterialList = Math.ceil(m.quantity)
    let rows: ExpectedSlot[]
    if (linked.length > 0) rows = linked.map((s) => fromSlot(s, m))
    else {
      const fill = onJob.filter((d) => d.job_material_id === m.id && !d.slot_id).sort((a, b) => a.created_at.localeCompare(b.created_at))
      rows = Array.from({ length: onMaterialList }, (_, i) => {
        const recorded = fill[i] ?? null
        if (recorded) used.add(recorded.id)
        return {
          key: `${m.id}:${i}`, slotId: null, materialId: m.id, deviceType: m.device_type!, itemId: m.item_id,
          description: m.description, manufacturer: m.manufacturer, model: m.part_number, label: '', location: '', recorded,
        }
      })
    }
    groups.push({ materialId: m.id, deviceType: m.device_type, description: m.description,
      onPrints: linked.length > 0 ? linked.length : null, onMaterialList, slots: rows })
  }
  // slots with no (recordable) material row: one group per type, in slot order
  const loose = new Map<DeviceType, ExpectedSlot[]>()
  for (const s of [...slots].sort(bySort)) {
    if (s.job_material_id && materialIds.has(s.job_material_id)) continue
    loose.set(s.device_type, [...(loose.get(s.device_type) ?? []), fromSlot(s, null)])
  }
  for (const [deviceType, rows] of loose) {
    groups.push({ materialId: null, deviceType, description: typeLabel(deviceType), onPrints: rows.length, onMaterialList: null, slots: rows })
  }
  const all = groups.flatMap((g) => g.slots)
  return {
    groups,
    extra: onJob.filter((d) => !used.has(d.id)),
    atSite: active.filter((d) => d.job_id !== jobId),
    recorded: all.filter((s) => s.recorded).length,
    expected: all.length,
  }
}

// The device's own date wins; else install date + the item's months (clamped to the month's end); else none.
export function warrantyEnds(d: Pick<Device, 'warranty_ends' | 'installed_on'>, itemMonths: number | null): string | null {
  if (d.warranty_ends) return d.warranty_ends
  if (itemMonths === null) return null
  const [y, m, day] = d.installed_on.split('-').map(Number)
  const month = m - 1 + itemMonths
  const lastDay = new Date(Date.UTC(y, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, month, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

// Plain words for what the database refuses; never the raw Postgres text for these.
export function deviceError(e: { code?: string; message?: string }): Error {
  const msg = e.message ?? ''
  const plain = (() => {
    switch (e.code) {
      case '23505':
        if (msg.includes('devices_serial_active_key')) return 'This serial is already recorded on another device. Check the label, or ask the office.'
        if (msg.includes('devices_mac_active_key')) return 'This MAC is already recorded on another device. Check the label, or ask the office.'
        if (msg.includes('devices_slot_active_key')) return 'That slot already has a device. Refresh the list.'
        return null
      case '22P02':
        if (msg.includes('macaddr')) return 'That MAC address isn\'t valid. Use 12 letters and numbers, like 00:40:8C:12:34:56.'
        if (msg.includes('inet')) return 'That IP address isn\'t valid, like 192.168.1.20 or 192.168.1.20/24.'
        return null
      case '23503':
        if (/slot_id|job_material_id/.test(msg)) return 'That slot is gone. Refresh the list.'
        return /switch_id|nvr_id|controller_id/.test(msg) ? 'Pick a switch, NVR or controller at this site.' : null
      case '23514':
        if (msg.includes('devices_vlan_check')) return 'VLAN is a number from 1 to 4094.'
        if (msg.includes('devices_nvr_channel_check')) return 'Channel is a number from 1 to 512.'
        if (msg.includes('devices_location_check')) return 'Say where it is, like Lobby ceiling NE'
        return null   // check_device_links' own words are already plain
      case '42501':
      case 'PGRST116':   // the update matched no row the caller may change
        return SITE_REFUSED
      default:
        return null
    }
  })()
  if (plain) return new Error(plain)
  return e instanceof Error ? e : new Error(msg || 'Something went wrong. Try again.')
}

export async function fetchJobDevices(db: Db, jobId: string, propertyId: string):
  Promise<{ materials: MaterialForDevices[]; slots: DeviceSlot[]; devices: Device[] }> {
  const [materials, slots, devices] = await Promise.all([
    fetchAll((from, to) => db.from('job_materials').select('id, item_id, device_type, description, manufacturer, part_number, quantity, sort_order')
      .eq('job_id', jobId).order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('device_slots').select('*').eq('job_id', jobId).order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('devices').select('*').eq('property_id', propertyId).order('created_at').order('id').range(from, to)),
  ])
  return { materials, slots, devices: devices as Device[] }
}

export async function fetchSiteDevices(db: Db, propertyId: string): Promise<{ devices: Device[]; events: DeviceEvent[] }> {
  const [devices, events] = await Promise.all([
    fetchAll((from, to) => db.from('devices').select('*').eq('property_id', propertyId).order('created_at').order('id').range(from, to)),
    fetchAll((from, to) => db.from('device_events').select('*, devices!inner(property_id)').eq('devices.property_id', propertyId)
      .order('happened_on', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to)),
  ])
  return { devices: devices as Device[], events: events.map((row) => { const e: Partial<typeof row> = { ...row }; delete e.devices; return e as DeviceEvent }) }
}

// What only the office may also set (the database refuses it from a tech).
export type OfficeDeviceFields = Partial<Pick<Device, 'status' | 'warranty_ends' | 'replaces_id'>>

// A retry with the same id is one device: the first insert landed and its reply was lost, so update it instead.
export async function saveDevice(db: Db, d: DeviceInput & OfficeDeviceFields, isNew: boolean): Promise<Device> {
  const row = { ...d, mac: d.mac || null, ip: d.ip || null, gateway: d.gateway || null }
  const update = () => db.from('devices').update(row).eq('id', d.id).select().single()
  let res = isNew ? await db.from('devices').insert(row).select().single() : await update()
  if (isNew && res.error?.code === '23505' && res.error.message.includes('devices_pkey')) res = await update()
  if (res.error) throw deviceError(res.error)
  return res.data as Device
}

export async function addDeviceEvent(db: Db, e: { id: string; device_id: string; job_id: string | null; kind: DeviceEvent['kind']; body: string; happened_on?: string }): Promise<void> {
  const { error } = await db.from('device_events').insert({ ...e, body: e.body.trim() })
  if (!error) return
  if (error.code === '23505') return   // the earlier try landed
  throw deviceError(error)
}

// Office: status, then the history entry under an id made once per dialog, so a retry after either step half-landed
// sets the same status again and adds the one entry (a duplicate id is the earlier try).
export async function markRemoved(db: Db, deviceId: string, eventId: string): Promise<void> {
  const { error } = await db.from('devices').update({ status: 'removed' }).eq('id', deviceId)
  if (error) throw deviceError(error)
  await addDeviceEvent(db, { id: eventId, device_id: deviceId, job_id: null, kind: 'removed', body: '' })
}

export const deviceKeys = {
  job: (jobId: string) => ['devices', 'job', jobId] as const,
  site: (propertyId: string) => ['devices', 'site', propertyId] as const,
}
