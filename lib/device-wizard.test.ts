import { describe, expect, it } from 'vitest'
import { expectedDevices, type Device, type DeviceSlot, type MaterialForDevices } from './devices'
import { expectedLeft, lockLine, nextFreeChannel, nextFreeIp, nextPickLike, onSwitch, questionsFor, wizardStart, wizardTiles } from './device-wizard'

let n = 0
const dev = (p: Partial<Device>): Device => ({
  id: `d${++n}`, property_id: 'p', job_id: 'j', job_material_id: null, slot_id: null, item_id: null, device_type: 'camera',
  label: '', location: 'x', manufacturer: '', model: '', serial: '', mac: null, ip: null, firmware: '', closet: '', switch_id: null,
  switch_port: '', patch_panel: '', panel_port: '', cable_id: '', vlan: null, hostname: '', gateway: null, poe: null, nvr_id: null,
  nvr_channel: null, mount_height: '', lens: '', door: '', controller_id: null, reader_port: '', config_notes: '', login_ref: '',
  notes: '', status: 'active', replaces_id: null, warranty_ends: null, installed_on: '2026-12-02', installed_by: 'u',
  created_at: `2026-12-02T10:00:${String(n).padStart(2, '0')}Z`, ...p,
} as Device)

describe('nextFreeIp', () => {
  it('takes the next address in the last octet that no device has', () => {
    expect(nextFreeIp('10.0.0.31', ['10.0.0.31', '10.0.0.32', '10.0.0.34'])).toBe('10.0.0.33')
  })
  it('keeps the mask, and compares hosts whatever their mask', () => {
    expect(nextFreeIp('10.0.0.31/24', ['10.0.0.32/24', null])).toBe('10.0.0.33/24')
  })
  it('gives up past .254 or without a usable address', () => {
    expect(nextFreeIp('10.0.0.254', [])).toBe('')
    expect(nextFreeIp(null, [])).toBe('')
    expect(nextFreeIp('fe80::1', [])).toBe('')
  })
})

describe('next channel and port', () => {
  it('takes the channel after the highest on that NVR only', () => {
    const ds = [dev({ nvr_id: 'nvr1', nvr_channel: 3 }), dev({ nvr_id: 'nvr1', nvr_channel: 1 }), dev({ nvr_id: 'nvr2', nvr_channel: 9 })]
    expect(nextFreeChannel('nvr1', ds)).toBe('4')
    expect(nextFreeChannel('nvr3', ds)).toBe('1')
    expect(nextFreeChannel('nvr1', [dev({ nvr_id: 'nvr1', nvr_channel: 512 })])).toBe('')
  })
  it('gives the next switch port, and the VLAN and gateway of the newest device on that switch', () => {
    const ds = [
      dev({ switch_id: 'sw', switch_port: 'Gi1/0/14', vlan: 10, gateway: '10.0.0.1' }),
      dev({ switch_id: 'sw', switch_port: 'Gi1/0/15', vlan: 20 }),
      dev({ switch_id: 'other', switch_port: 'Gi1/0/40', vlan: 99, gateway: '10.9.9.1' }),
    ]
    expect(onSwitch('sw', ds)).toEqual({ port: 'Gi1/0/16', vlan: '20', gateway: '10.0.0.1' })
  })
})

describe('wizardStart', () => {
  const nvr = dev({ id: 'nvr', device_type: 'nvr', label: 'NVR-01' })
  const sw = dev({ id: 'sw', device_type: 'poe_switch', label: 'SW-01' })
  const cam1 = dev({ label: 'CAM-01', ip: '10.0.0.31', nvr_id: 'nvr', nvr_channel: 1, switch_id: 'sw', switch_port: '1', vlan: 20,
    gateway: '10.0.0.1', closet: 'IDF 1', manufacturer: 'Axis', model: 'P3265', lens: '2.8mm' })
  const printer = dev({ device_type: 'other', ip: '10.0.0.32', switch_id: 'sw', switch_port: '2' })

  it('carries the last camera\'s NVR, closet and switch with the next free IP, channel and port', () => {
    const f = wizardStart({ deviceType: 'camera' }, [nvr, sw, cam1, printer])
    expect(f).toMatchObject({
      device_type: 'camera', label: 'CAM-02', location: '', closet: 'IDF 1', manufacturer: 'Axis', model: 'P3265', lens: '2.8mm',
      ip: '10.0.0.33', nvr_id: 'nvr', nvr_channel: '2', switch_id: 'sw', switch_port: '3', vlan: '20', gateway: '10.0.0.1',
    })
  })
  it('never repeats a value a removed device no longer holds, and ignores removed devices', () => {
    const gone = dev({ label: 'CAM-09', ip: '10.0.0.33', status: 'removed', nvr_id: 'nvr', nvr_channel: 7 })
    const f = wizardStart({ deviceType: 'camera' }, [nvr, sw, cam1, printer, gone])
    expect([f.label, f.ip, f.nvr_channel]).toEqual(['CAM-02', '10.0.0.33', '2'])
  })
  it('takes label and location from the slot and the model from its material line', () => {
    const slot = { key: 's1', slotId: 's1', materialId: 'm1', deviceType: 'camera' as const, itemId: 'i1', description: 'Dome',
      manufacturer: 'Hanwha', model: 'XND-8020', label: 'C-12', location: 'Lobby', recorded: null }
    expect(wizardStart({ deviceType: 'camera', slot }, [cam1])).toMatchObject({ label: 'C-12', location: 'Lobby', manufacturer: 'Hanwha', model: 'XND-8020' })
  })
  it('starts a first device of its type with only a label', () => {
    expect(wizardStart({ deviceType: 'wap' }, [cam1])).toMatchObject({ label: 'WAP-01', ip: '', switch_id: '', closet: '' })
  })
  it('gives a card reader the same controller and its next reader port', () => {
    const r = dev({ device_type: 'card_reader', controller_id: 'acp', reader_port: 'R2' })
    expect(wizardStart({ deviceType: 'card_reader' }, [r])).toMatchObject({ controller_id: 'acp', reader_port: 'R3', nvr_id: '' })
  })
})

describe('tiles, add another, and what is left', () => {
  const m: MaterialForDevices = { id: 'm1', item_id: 'i1', device_type: 'camera', description: 'Dome camera', manufacturer: 'Axis', part_number: 'P3265', quantity: 3, sort_order: 1 }
  const r: MaterialForDevices = { id: 'm2', item_id: 'i2', device_type: 'card_reader', description: 'Reader', manufacturer: '', part_number: '', quantity: 1, sort_order: 2 }
  const slot = (i: number, location: string): DeviceSlot => ({ id: `s${i}`, job_id: 'j', job_material_id: 'm1', device_type: 'camera',
    label: `C-${i}`, location, sort_order: i, sheet_id: null, mark_id: null, created_at: '' } as unknown as DeviceSlot)
  const slots = [slot(1, 'Lobby'), slot(2, 'Hall'), slot(3, 'Dock')]

  it('lists open slots from the prints first, then material lines, then types', () => {
    const done = dev({ slot_id: 's1', job_material_id: 'm1' })
    const { groups } = expectedDevices([m, r], slots, [done], 'j')
    const tiles = wizardTiles(groups)
    expect(tiles.slice(0, 3).map((t) => t.title)).toEqual(['Camera 2 of 3 – Hall', 'Camera 3 of 3 – Dock', 'Reader'])
    expect(tiles[2].detail).toBe('1 of 1 still to record')
    expect(tiles.slice(3, 5).map((t) => t.key)).toEqual(['type:camera', 'type:card_reader'])
    expect(tiles.at(-1)!.key).toBe('type:other')
    expect(new Set(tiles.map((t) => t.key)).size).toBe(tiles.length)
  })
  it('starts the next device on the next open slot of the same group', () => {
    const saved = dev({ slot_id: 's1', job_material_id: 'm1' })
    const { groups } = expectedDevices([m], slots, [saved], 'j')
    expect(nextPickLike(saved, groups).slot?.location).toBe('Hall')
    const loose = dev({ device_type: 'wap' })
    expect(nextPickLike(loose, groups)).toEqual({ deviceType: 'wap' })
  })
  it('says what is still expected', () => {
    const { groups } = expectedDevices([m, r], slots, [dev({ slot_id: 's1', job_material_id: 'm1' })], 'j')
    expect(expectedLeft(groups)).toBe('2 cameras, 1 card reader')
    expect(expectedLeft([])).toBe('')
  })
})

describe('questions', () => {
  it('asks each type only what it needs, label and location first', () => {
    expect(questionsFor('camera')).toEqual(['where', 'model', 'serial', 'mac', 'ip', 'nvr', 'mount', 'switch', 'patch', 'photo'])
    expect(questionsFor('nvr')).toContain('hostname')
    expect(questionsFor('keypad')[0]).toBe('where')
  })
  it('writes the lock answers as one plain line', () => {
    expect(lockLine({ lock: 'Maglock', rex: 'yes', dps: 'no' })).toBe('Lock: Maglock. REX: yes. Door contact: no')
    expect(lockLine({ lock: '', rex: '', dps: '' })).toBe('')
  })
})
