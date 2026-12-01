// Crew-safe: a device's fields as typed in a form, shared by the tech's device sheet and the office's device dialog.
// Imports device types, device rules and the MAC reader only, never a money module.
import type { DeviceType } from './device-types'
import type { Device, DeviceInput } from './devices'
import { normalizeMac } from './scan'

type Link = 'id' | 'property_id' | 'job_id' | 'job_material_id' | 'slot_id' | 'item_id'
type Text = Omit<DeviceInput, Link | 'device_type' | 'vlan' | 'nvr_channel' | 'poe' | 'mac' | 'ip' | 'gateway' | 'switch_id' | 'nvr_id' | 'controller_id'>
export type DeviceTextField = keyof Text
export type DeviceForm = Text & {
  device_type: DeviceType | ''; vlan: string; nvr_channel: string; poe: '' | 'yes' | 'no'
  mac: string; ip: string; gateway: string; switch_id: string; nvr_id: string; controller_id: string
}

export const blankDeviceForm = (): DeviceForm => ({
  device_type: '', label: '', location: '', manufacturer: '', model: '', serial: '', mac: '', ip: '', firmware: '',
  closet: '', switch_id: '', switch_port: '', patch_panel: '', panel_port: '', cable_id: '',
  vlan: '', hostname: '', gateway: '', poe: '', nvr_id: '', nvr_channel: '', mount_height: '', lens: '',
  door: '', controller_id: '', reader_port: '', config_notes: '', login_ref: '', notes: '',
})

export function deviceForm(d: Device): DeviceForm {
  const f = blankDeviceForm()
  for (const k of Object.keys(f) as (keyof DeviceForm)[]) {
    const v = d[k as keyof Device]
    if (typeof v === 'string') (f as Record<string, string>)[k] = v
  }
  return {
    ...f, device_type: d.device_type ?? '', vlan: d.vlan?.toString() ?? '', nvr_channel: d.nvr_channel?.toString() ?? '',
    poe: d.poe === null ? '' : d.poe ? 'yes' : 'no', mac: d.mac?.toUpperCase() ?? '',
  }
}

const whole = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max

// The form's fields as a device's columns, trimmed. Throws the plain words for a missing location or an out-of-range
// VLAN or channel; a bad MAC or IP is left for the database to refuse (deviceError words it).
export function formToInput(f: DeviceForm): Omit<DeviceInput, Link> {
  if (!f.location.trim()) throw new Error('Say where it is, like Lobby ceiling NE')
  if (f.vlan.trim() && !whole(f.vlan, 1, 4094)) throw new Error('VLAN is a number from 1 to 4094.')
  if (f.nvr_channel.trim() && !whole(f.nvr_channel, 1, 512)) throw new Error('Channel is a number from 1 to 512.')
  const type = f.device_type || null
  const t = (k: DeviceTextField) => f[k].trim()
  return {
    device_type: type,
    label: t('label'), location: t('location'), manufacturer: t('manufacturer'), model: t('model'),
    serial: t('serial'), mac: f.mac.trim() ? normalizeMac(f.mac) ?? f.mac.trim() : '', ip: f.ip.trim(), firmware: t('firmware'),
    closet: t('closet'), switch_id: f.switch_id || null, switch_port: t('switch_port'), patch_panel: t('patch_panel'),
    panel_port: t('panel_port'), cable_id: t('cable_id'), vlan: f.vlan.trim() ? Number(f.vlan) : null,
    hostname: t('hostname'), gateway: f.gateway.trim(), poe: f.poe === '' ? null : f.poe === 'yes',
    nvr_id: type === 'camera' ? f.nvr_id || null : null, nvr_channel: type === 'camera' && f.nvr_channel.trim() ? Number(f.nvr_channel) : null,
    mount_height: t('mount_height'), lens: t('lens'),
    door: t('door'), controller_id: type === 'card_reader' ? f.controller_id || null : null, reader_port: t('reader_port'),
    config_notes: t('config_notes'), login_ref: t('login_ref'), notes: t('notes'),
  }
}
