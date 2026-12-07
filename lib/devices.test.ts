import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import {
  deviceError, expectedDevices, markRemoved, nextLabel, nextPort, saveDevice, switchDefaults, warrantyEnds,
  type Device, type DeviceInput, type DeviceSlot, type MaterialForDevices,
} from './devices'
import { SITE_REFUSED } from './sites'

const J = 'job-1'
let n = 0
const device = (p: Partial<Device>): Device => ({
  id: `d${++n}`, created_at: `2026-11-01T00:00:${String(n).padStart(2, '0')}Z`, property_id: 'p1', job_id: J, job_material_id: null, slot_id: null,
  item_id: null, device_type: 'camera', label: '', location: 'Lobby', manufacturer: '', model: '', serial: '', mac: null, ip: null,
  firmware: '', closet: '', switch_id: null, switch_port: '', patch_panel: '', panel_port: '', cable_id: '', vlan: null, hostname: '',
  gateway: null, poe: null, nvr_id: null, nvr_channel: null, mount_height: '', lens: '', door: '', controller_id: null, reader_port: '',
  config_notes: '', login_ref: '', notes: '', installed_on: '2026-11-01', installed_by: 'u1', status: 'active', replaces_id: null,
  warranty_ends: null, ...p,
})
const material = (p: Partial<MaterialForDevices>): MaterialForDevices => ({
  id: 'm1', item_id: 'i1', device_type: 'camera', description: 'Dome camera', manufacturer: 'Axis', part_number: 'P3265', quantity: 4, sort_order: 1, ...p,
})
const slot = (p: Partial<DeviceSlot>): DeviceSlot => ({
  id: `s${++n}`, created_at: '2026-11-01T00:00:00Z', job_id: J, job_material_id: 'm1', device_type: 'camera', label: '', location: '', sort_order: 0, takeoff_mark_id: null, ...p,
})

describe('nextLabel', () => {
  it('starts at 01', () => expect(nextLabel('camera', [])).toBe('CAM-01'))
  it('follows the highest, any case', () => expect(nextLabel('camera', ['cam-09', 'CAM-03', 'RDR-20'])).toBe('CAM-10'))
  it('goes past two digits', () => expect(nextLabel('camera', ['CAM-99'])).toBe('CAM-100'))
  it('uses DEV for no type or an unlisted one', () => {
    expect(nextLabel(null, [])).toBe('DEV-01')
    expect(nextLabel('rex', ['DEV-01'])).toBe('DEV-02')
  })
})

describe('nextPort', () => {
  it.each([
    [['Gi1/0/14', 'Gi1/0/9'], 'Gi1/0/15'],
    [['14'], '15'],
    [[], ''],
    [['uplink'], ''],
  ])('%j -> %s', (ports, want) => expect(nextPort(ports)).toBe(want))
})

describe('switchDefaults', () => {
  it('gives the next port and the newest VLAN, ignoring a removed device', () => {
    const devices = [
      device({ switch_id: 'sw', switch_port: '13', vlan: 10 }),
      device({ switch_id: 'sw', switch_port: '14', vlan: 20 }),
      device({ switch_id: 'sw', switch_port: '22', vlan: 99, status: 'removed' }),
      device({ switch_id: 'other', switch_port: '30', vlan: 30 }),
    ]
    expect(switchDefaults('sw', devices)).toEqual({ port: '15', vlan: 20 })
  })
  it('is empty for a new switch', () => expect(switchDefaults('sw', [])).toEqual({ port: '', vlan: null }))
})

describe('expectedDevices', () => {
  it('a 4-camera line with one recorded is 1 of 4; a cable line is not a slot', () => {
    const r = expectedDevices([material({}), material({ id: 'm2', device_type: 'cable', quantity: 1000 })], [],
      [device({ job_material_id: 'm1', label: 'CAM-01' })], J)
    expect(r.groups).toHaveLength(1)
    expect([r.recorded, r.expected]).toEqual([1, 4])
    expect(r.groups[0].slots[0].recorded?.label).toBe('CAM-01')
    expect(r.groups[0].onPrints).toBeNull()
    expect(r.groups[0].onMaterialList).toBe(4)
  })
  it('rounds a part quantity up', () => expect(expectedDevices([material({ quantity: 2.5 })], [], [], J).expected).toBe(3))
  it('3 slots on a 4-camera line expect 3, and say both counts', () => {
    const slots = [slot({ label: 'CAM-02', sort_order: 2 }), slot({ label: 'CAM-01', sort_order: 1 }), slot({ label: 'CAM-03', sort_order: 3 })]
    const recorded = device({ slot_id: slots[1].id, job_material_id: 'm1' })
    const r = expectedDevices([material({})], slots, [recorded], J)
    expect(r.expected).toBe(3)
    expect(r.groups[0]).toMatchObject({ onPrints: 3, onMaterialList: 4 })
    expect(r.groups[0].slots.map((s) => s.label)).toEqual(['CAM-01', 'CAM-02', 'CAM-03'])
    expect(r.groups[0].slots[0].recorded?.id).toBe(recorded.id)
    expect(r.extra).toEqual([])
  })
  it('a slot with no material row is its own group', () => {
    const r = expectedDevices([material({})], [slot({ job_material_id: null, device_type: 'card_reader', label: 'RDR-01' })], [], J)
    expect(r.groups).toHaveLength(2)
    expect(r.groups[1]).toMatchObject({ materialId: null, deviceType: 'card_reader', onPrints: 1, onMaterialList: null })
    expect(r.expected).toBe(5)
  })
  it('a device from another job is at the site; an unlinked one on this job is extra', () => {
    const other = device({ job_id: 'job-0' })
    const mine = device({})
    const gone = device({ job_id: 'job-0', status: 'removed' })
    const r = expectedDevices([material({})], [], [other, mine, gone], J)
    expect(r.atSite).toEqual([other])
    expect(r.extra).toEqual([mine])
    expect(r.recorded).toBe(0)
  })
})

describe('warrantyEnds', () => {
  it('the device date wins', () => expect(warrantyEnds({ warranty_ends: '2030-01-01', installed_on: '2026-01-01' }, 12)).toBe('2030-01-01'))
  it('adds months, clamped to the month end', () => {
    expect(warrantyEnds({ warranty_ends: null, installed_on: '2026-01-31' }, 1)).toBe('2026-02-28')
    expect(warrantyEnds({ warranty_ends: null, installed_on: '2026-11-29' }, 36)).toBe('2029-11-29')
  })
  it('none without months', () => expect(warrantyEnds({ warranty_ends: null, installed_on: '2026-01-31' }, null)).toBeNull())
})

describe('deviceError', () => {
  it.each([
    ['23505', 'duplicate key value violates unique constraint "devices_serial_active_key"', 'This serial is already recorded on another device. Check the label, or ask the office.'],
    ['23505', 'duplicate key value violates unique constraint "devices_mac_active_key"', 'This MAC is already recorded on another device. Check the label, or ask the office.'],
    ['23505', 'duplicate key value violates unique constraint "devices_slot_active_key"', 'That slot already has a device. Refresh the list.'],
    ['22P02', 'invalid input syntax for type macaddr: "zz"', 'That MAC address isn\'t valid. Use 12 letters and numbers, like 00:40:8C:12:34:56.'],
    ['22P02', 'invalid input syntax for type inet: "1.2.3"', 'That IP address isn\'t valid, like 192.168.1.20 or 192.168.1.20/24.'],
    ['23503', 'insert or update on table "devices" violates foreign key constraint "devices_switch_id_property_id_fkey"', 'Pick a switch, NVR or controller at this site.'],
    ['23503', 'violates foreign key constraint "devices_controller_id_property_id_fkey"', 'Pick a switch, NVR or controller at this site.'],
    ['23503', 'insert or update on table "devices" violates foreign key constraint "devices_slot_id_job_id_fkey"', 'That slot is gone. Refresh the list.'],
    ['23503', 'violates foreign key constraint "devices_job_material_id_job_id_fkey"', 'That slot is gone. Refresh the list.'],
    ['23514', 'that switch is not a PoE switch', 'that switch is not a PoE switch'],
    ['23514', 'new row for relation "devices" violates check constraint "devices_vlan_check"', 'VLAN is a number from 1 to 4094.'],
    ['42501', 'new row violates row-level security policy for table "devices"', SITE_REFUSED],
    ['XX000', 'something odd', 'something odd'],
  ])('%s %s', (code, message, want) => expect(deviceError({ code, message }).message).toBe(want))
})

describe('saveDevice', () => {
  // A hand-rolled fake: answers each call in turn and records it.
  function fake(answers: { data: unknown; error: { code: string; message: string } | null }[]) {
    const calls: { op: string; row: unknown; id?: string }[] = []
    const next = () => answers.shift()!
    const db = {
      from: () => ({
        insert: (row: unknown) => ({ select: () => ({ single: async () => { calls.push({ op: 'insert', row }); return next() } }) }),
        update: (row: unknown) => ({
          eq: (_c: string, id: string) => ({ select: () => ({ single: async () => { calls.push({ op: 'update', row, id }); return next() } }) }),
        }),
      }),
    } as unknown as SupabaseClient<Database>
    return { db, calls }
  }
  const input = (): DeviceInput => {
    const d: Partial<Device> = device({ id: 'new-1', mac: '', ip: '', gateway: '' })
    for (const k of ['created_at', 'installed_on', 'installed_by', 'status', 'replaces_id', 'warranty_ends'] as const) delete d[k]
    return d as DeviceInput
  }

  it('a retry whose first insert landed updates that row and succeeds', async () => {
    const saved = device({ id: 'new-1' })
    const { db, calls } = fake([
      { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "devices_pkey"' } },
      { data: saved, error: null },
    ])
    await expect(saveDevice(db, input(), true)).resolves.toBe(saved)
    expect(calls.map((c) => c.op)).toEqual(['insert', 'update'])
    expect(calls[1].id).toBe('new-1')
  })
  it('sends empty MAC, IP and gateway as null', async () => {
    const { db, calls } = fake([{ data: device({}), error: null }])
    await saveDevice(db, input(), true)
    expect(calls[0].row).toMatchObject({ mac: null, ip: null, gateway: null })
  })
  it('a duplicate serial is not a retry', async () => {
    const { db, calls } = fake([{ data: null, error: { code: '23505', message: 'unique constraint "devices_serial_active_key"' } }])
    await expect(saveDevice(db, input(), true)).rejects.toThrow('This serial is already recorded')
    expect(calls).toHaveLength(1)
  })
  it('an edit updates by id', async () => {
    const { db, calls } = fake([{ data: device({}), error: null }])
    await saveDevice(db, input(), false)
    expect(calls.map((c) => c.op)).toEqual(['update'])
  })
})

describe('markRemoved', () => {
  it('a retry after the status landed and the entry failed adds the entry under the same id; a landed entry is success', async () => {
    const calls: { op: string; row: unknown }[] = []
    const eventAnswers = [{ error: { code: '08006', message: 'network' } }, { error: null }, { error: { code: '23505', message: 'duplicate key value violates unique constraint "device_events_pkey"' } }]
    const db = {
      from: (t: string) => t === 'devices'
        ? { update: (row: unknown) => ({ eq: async () => { calls.push({ op: 'update', row }); return { error: null } } }) }
        : { insert: async (row: unknown) => { calls.push({ op: 'insert', row }); return eventAnswers.shift()! } },
    } as unknown as SupabaseClient<Database>
    await expect(markRemoved(db, 'dev-1', 'ev-1')).rejects.toThrow('network')
    await markRemoved(db, 'dev-1', 'ev-1')
    await markRemoved(db, 'dev-1', 'ev-1')
    const inserts = calls.filter((c) => c.op === 'insert')
    expect(inserts).toHaveLength(3)
    expect(inserts.every((c) => (c.row as { id: string }).id === 'ev-1')).toBe(true)
    expect(calls.filter((c) => c.op === 'update').every((c) => (c.row as { status: string }).status === 'removed')).toBe(true)
  })
})
