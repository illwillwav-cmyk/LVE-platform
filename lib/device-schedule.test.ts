import ExcelJS from 'exceljs'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { buildDeviceScheduleWorkbook, deviceScheduleSections } from './device-schedule'
import { deviceSchedulePdfDocument, renderDeviceSchedulePdf } from './device-schedule-pdf'
import type { Device } from './devices'

let n = 0
const device = (p: Partial<Device>): Device => ({
  id: `d${++n}`, created_at: `2026-11-01T00:00:${String(n).padStart(2, '0')}Z`, property_id: 'p1', job_id: 'j1', job_material_id: null, slot_id: null,
  item_id: null, device_type: 'camera', label: '', location: 'Lobby', manufacturer: '', model: '', serial: '', mac: null, ip: null,
  firmware: '', closet: '', switch_id: null, switch_port: '', patch_panel: '', panel_port: '', cable_id: '', vlan: null, hostname: '',
  gateway: null, poe: null, nvr_id: null, nvr_channel: null, mount_height: '', lens: '', door: '', controller_id: null, reader_port: '',
  config_notes: '', login_ref: '', notes: '', installed_on: '2026-11-01', installed_by: 'u1', status: 'active', replaces_id: null,
  warranty_ends: null, ...p,
})

const sw = device({ id: 'sw', device_type: 'poe_switch', label: 'SW-01', job_id: null })
const devices = [
  sw,
  device({ label: 'CAM-10', manufacturer: 'Axis', model: 'P3265 ', switch_id: 'sw', switch_port: '15', item_id: 'cam-item', mac: '00:40:8c:00:00:02' }),
  device({ label: 'CAM-2', switch_id: 'sw', switch_port: '14', vlan: 20 }),
  device({ label: 'RDR-01', device_type: 'card_reader', door: 'Front door' }),
  device({ label: 'CAM-OLD', status: 'removed' }),
]
const ctx = {
  labelById: new Map(devices.map((d) => [d.id, d.label])), installerName: new Map([['u1', 'Dev Tech']]),
  jobLabel: new Map([['j1', 'J-1001']]), warrantyMonths: new Map([['cam-item', 36]]),
}
const sections = deviceScheduleSections(devices, ctx)
const BASE = ['Label', 'Type', 'Model', 'Location', 'Closet', 'Serial', 'MAC', 'IP', 'VLAN', 'Hostname', 'Switch', 'Port', 'Patch panel', 'Panel port', 'Cable ID']
const END = ['Installed by', 'Installed', 'Job', 'Warranty ends']

describe('deviceScheduleSections', () => {
  it('gives one section per type in type order', () => expect(sections.map((s) => s.title)).toEqual(['Cameras', 'Card readers', 'PoE switches']))
  it('gives cameras and readers their own columns, in order', () => {
    expect(sections[0].columns.map((c) => c.header)).toEqual([...BASE, 'NVR', 'Channel', 'Mount height', 'Lens', ...END])
    expect(sections[1].columns.map((c) => c.header)).toEqual([...BASE, 'Door', 'Controller', 'Reader port', ...END])
    expect(sections[2].columns.map((c) => c.header)).toEqual([...BASE, ...END])
  })
  it('sorts CAM-2 before CAM-10, leaves the removed one out, and shows the switch by its label', () => {
    const cam = sections[0]
    const at = (h: string) => cam.columns.findIndex((c) => c.header === h)
    expect(cam.rows.map((r) => r[0])).toEqual(['CAM-2', 'CAM-10'])
    expect(cam.rows.map((r) => [r[at('Switch')], r[at('Port')], r[at('VLAN')]])).toEqual([['SW-01', '14', '20'], ['SW-01', '15', '']])
    expect(cam.rows[1][at('Model')]).toBe('Axis P3265')
    expect(cam.rows[1][at('MAC')]).toBe('00:40:8C:00:00:02')
    expect(cam.rows[1].slice(-4)).toEqual(['Dev Tech', '2026-11-01', 'J-1001', '2029-11-01'])
  })
  it('puts a device with no type last, as Other', () =>
    expect(deviceScheduleSections([device({ device_type: null, label: 'X' }), device({ label: 'CAM-01' })], ctx).map((s) => s.title)).toEqual(['Cameras', 'Other']))
})

describe('device schedule files', () => {
  it('builds a workbook with a sheet per section and a bold, frozen header row', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildDeviceScheduleWorkbook(sections, { siteName: '1 Main St', jobLabel: 'J-1001' })) as unknown as ExcelJS.Buffer)
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Cameras', 'Card readers', 'PoE switches'])
    const cams = wb.getWorksheet('Cameras')!
    expect((cams.getRow(1).values as unknown[]).slice(1, 3)).toEqual(['Label', 'Type'])
    expect(cams.getRow(1).font?.bold).toBe(true)
    expect(cams.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
    expect((cams.getRow(2).values as unknown[])[1]).toBe('CAM-2')
    expect(wb.title).toBe('Device schedule · 1 Main St · J-1001')
  })
  it('renders a PDF holding both camera labels', async () => {
    const meta = { siteName: '1 Main St', date: '11/29/2026', company: { name: 'Co', address: '', phone: '', email: '' } }
    const buf = await renderDeviceSchedulePdf(sections, meta)
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(buf.length).toBeGreaterThan(2000)
    // text in the file is glyph ids, so read the element tree instead (as lib/proposal-pdf.test.tsx does)
    const texts = (node: ReactNode): string[] => {
      if (typeof node === 'string' || typeof node === 'number') return [String(node)]
      if (Array.isArray(node)) return node.flatMap(texts)
      const props = (node as { props?: { children?: ReactNode } } | null)?.props
      return props ? texts(props.children) : []
    }
    const all = texts(deviceSchedulePdfDocument(sections, meta))
    expect(all).toEqual(expect.arrayContaining(['CAM-2', 'CAM-10', 'Cameras']))
  })
})
