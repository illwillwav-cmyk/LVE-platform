import { describe, expect, it } from 'vitest'
import type { Device, ExpectedGroup } from './devices'
import { officeDevices, systemOf } from './job-devices-office'

const dev = (o: Partial<Device>): Device => ({
  id: 'd', label: '', device_type: 'camera', status: 'active', job_id: 'j1', closet: '', cable_id: '', patch_panel: '', panel_port: '',
  switch_id: null, switch_port: '', item_id: null, location: '', ...o,
}) as Device
const slot = (key: string, recorded: Device | null, label = '') => ({ key, slotId: key, materialId: null, deviceType: recorded?.device_type ?? 'camera', itemId: null,
  description: '', manufacturer: '', model: '', label, location: 'Lobby', recorded })
const group = (deviceType: ExpectedGroup['deviceType'], description: string, slots: ReturnType<typeof slot>[]): ExpectedGroup =>
  ({ materialId: null, deviceType, description, onPrints: slots.length, onMaterialList: null, slots: slots.map((s) => ({ ...s, deviceType })) })

describe('officeDevices', () => {
  const sw = dev({ id: 'sw', label: 'SW1', device_type: 'poe_switch', closet: ' IDF1 ', item_id: 'i-sw' })
  const cam = dev({ id: 'c1', label: 'CAM-01', closet: 'IDF1', switch_id: 'sw', switch_port: '3', item_id: 'i-cam', cable_id: 'A-001', patch_panel: 'PP-A', panel_port: '1' })
  const base = {
    jobId: 'j1',
    groups: [group('card_reader', 'HID reader', [slot('r1', null, 'RDR-01')]), group('camera', 'Dome 4MP', [slot('s1', cam, 'CAM-01'), slot('s2', null, 'CAM-02')])],
    extra: [sw], siteDevices: [sw, cam], cable: [], poe: [{ id: 'i-sw', poe_watts: 370, poe_draw_w: null }, { id: 'i-cam', poe_watts: null, poe_draw_w: 12.5 }],
  }
  it('makes one tile per system in system order, recorded of expected, a square per slot', () => {
    const { tiles } = officeDevices(base)
    expect(tiles.map((t) => [t.system, t.recorded, t.expected, t.slots, t.caption])).toEqual([
      ['Cameras', 1, 2, [true, false], 'Dome 4MP'], ['Access control', 0, 1, [false], 'HID reader'],
    ])
    expect(systemOf('poe_switch')).toBe('Network / cabling'); expect(systemOf('hard_drive')).toBe('Other')
  })
  it('lists every slot and the extra devices, with closet, panel / port, cable ID and switch / port', () => {
    const { rows } = officeDevices(base)
    expect(rows.map((r) => [r.label, r.closet, r.panel, r.cableId, r.switchAt, !!r.device])).toEqual([
      ['RDR-01', '', '', '', '', false], ['CAM-01', 'IDF1', 'PP-A / 1', 'A-001', 'SW1 / 3', true], ['CAM-02', '', '', '', '', false], ['SW1', 'IDF1', '', '', '', true],
    ])
  })
  it('groups closets by trimmed name, No closet last, and sums the switch\'s PoE against its budget', () => {
    const ups = dev({ id: 'u', label: 'UPS-01', device_type: 'ups' })
    const { closets } = officeDevices({ ...base, extra: [sw, ups], siteDevices: [sw, cam, ups] })
    expect(closets.map((c) => c.name)).toEqual(['IDF1', 'No closet'])
    expect(closets[0]).toMatchObject({ devices: 2, cableIds: 1, switches: [{ label: 'SW1', used: 12.5, budget: 370, text: '12.5 / 370 W', tone: 'ok' }] })
    expect(closets[1].ups).toEqual(['UPS-01'])
  })
  it('says — W when a spec is missing, amber from 80 %, red over 100 %', () => {
    const pw = (draw: number | null, budget: number | null) => officeDevices({ ...base, poe: [{ id: 'i-sw', poe_watts: budget, poe_draw_w: null }, { id: 'i-cam', poe_watts: null, poe_draw_w: draw }] }).closets[0].switches[0]
    expect(pw(null, 370).text).toBe('— W'); expect(pw(12, null).text).toBe('— W')
    expect(pw(80, 100).tone).toBe('warn'); expect(pw(101, 100).tone).toBe('over'); expect(pw(79, 100).tone).toBe('ok')
  })
  it('has no closets when no device names one, and adds up cable by kind', () => {
    const r = officeDevices({ ...base, extra: [], siteDevices: [dev({ id: 'x' })], cable: [
      { id: 'm1', description: 'Cat6 CMP', cable_kind: 'cat_copper', quantity: 1000, unit: 'ft' },
      { id: 'm2', description: 'Cat6 plenum', cable_kind: 'cat_copper', quantity: 250, unit: 'ft' },
      { id: 'm3', description: 'OS2 6-str', cable_kind: 'fiber', quantity: 2, unit: 'spool' },
    ] })
    expect(r.closets).toEqual([])
    expect(r.cabling).toEqual({ lines: ['1,250 ft Cat copper', '2 spool Fiber'], caption: 'Cat6 CMP · Cat6 plenum' })
    expect(officeDevices(base).cabling).toBeNull()
  })
})
