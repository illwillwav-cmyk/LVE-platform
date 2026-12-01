// Crew-safe: a site's device schedule, one section per device type, as rows of text, and its Excel workbook. No money.
// Imports device types, device rules and exceljs only.
import ExcelJS from 'exceljs'
import { DEVICE_TYPES, type DeviceType } from './device-types'
import { warrantyEnds, type Device } from './devices'

export interface ScheduleColumn { key: string; header: string }
export interface ScheduleSection { deviceType: DeviceType | null; title: string; columns: ScheduleColumn[]; rows: string[][] }
export interface ScheduleContext {
  labelById: Map<string, string>; installerName: Map<string, string>; jobLabel: Map<string, string>; warrantyMonths: Map<string, number | null>
}

type Cell = (d: Device, c: ScheduleContext) => string
const col = (key: string, header: string, cell: Cell) => ({ key, header, cell })
const link = (id: string | null, c: ScheduleContext) => (id ? c.labelById.get(id) ?? '' : '')
const num = (n: number | null) => (n === null ? '' : String(n))
const typeLabel = (t: DeviceType | null) => DEVICE_TYPES.find((x) => x.id === t)?.label ?? ''

const BASE = [
  col('label', 'Label', (d) => d.label), col('type', 'Type', (d) => typeLabel(d.device_type)),
  col('model', 'Model', (d) => `${d.manufacturer} ${d.model}`.trim()), col('location', 'Location', (d) => d.location),
  col('closet', 'Closet', (d) => d.closet), col('serial', 'Serial', (d) => d.serial), col('mac', 'MAC', (d) => d.mac?.toUpperCase() ?? ''),
  col('ip', 'IP', (d) => d.ip ?? ''), col('vlan', 'VLAN', (d) => num(d.vlan)), col('hostname', 'Hostname', (d) => d.hostname),
  col('switch', 'Switch', (d, c) => link(d.switch_id, c)), col('port', 'Port', (d) => d.switch_port),
  col('patch_panel', 'Patch panel', (d) => d.patch_panel), col('panel_port', 'Panel port', (d) => d.panel_port), col('cable_id', 'Cable ID', (d) => d.cable_id),
]
const CAMERA = [
  col('nvr', 'NVR', (d, c) => link(d.nvr_id, c)), col('channel', 'Channel', (d) => num(d.nvr_channel)),
  col('mount_height', 'Mount height', (d) => d.mount_height), col('lens', 'Lens', (d) => d.lens),
]
const READER = [
  col('door', 'Door', (d) => d.door), col('controller', 'Controller', (d, c) => link(d.controller_id, c)), col('reader_port', 'Reader port', (d) => d.reader_port),
]
const END = [
  col('installed_by', 'Installed by', (d, c) => c.installerName.get(d.installed_by) ?? ''), col('installed', 'Installed', (d) => d.installed_on),
  col('job', 'Job', (d, c) => (d.job_id ? c.jobLabel.get(d.job_id) ?? '' : '')),
  col('warranty_ends', 'Warranty ends', (d, c) => warrantyEnds(d, d.item_id ? c.warrantyMonths.get(d.item_id) ?? null : null) ?? ''),
]
const columnsFor = (t: DeviceType | null) => [...BASE, ...(t === 'camera' ? CAMERA : t === 'card_reader' ? READER : []), ...END]

// "Cameras", "PoE switches", "UPS"; a label with brackets stays as it is.
const plural = (label: string) => (/[()]/.test(label) || /^[A-Z]+S$|^[A-Z]+X$/.test(label) ? label : /(s|x|ch|sh)$/.test(label) ? `${label}es` : `${label}s`)

export function deviceScheduleSections(devices: Device[], ctx: ScheduleContext): ScheduleSection[] {
  const active = devices.filter((d) => d.status === 'active')
  const order: (DeviceType | null)[] = [...DEVICE_TYPES.map((t) => t.id), null]
  return order.flatMap((t) => {
    const of = active.filter((d) => d.device_type === t).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    if (of.length === 0) return []
    const cols = columnsFor(t)
    return [{
      deviceType: t, title: t ? plural(typeLabel(t)) : 'Other',
      columns: cols.map(({ key, header }) => ({ key, header })), rows: of.map((d) => cols.map((c) => c.cell(d, ctx))),
    }]
  })
}

export async function buildDeviceScheduleWorkbook(sections: ScheduleSection[], meta: { siteName: string; jobLabel?: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.title = ['Device schedule', meta.siteName, meta.jobLabel].filter(Boolean).join(' · ')
  for (const s of sections) {
    // Excel refuses : \ / ? * [ ] in a sheet name, and more than 31 characters
    const sheet = wb.addWorksheet(s.title.replace(/[:\\/?*[\]]/g, '-').slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.addRow(s.columns.map((c) => c.header)).font = { bold: true }
    for (const r of s.rows) sheet.addRow(r)
    sheet.columns.forEach((c, i) => {
      const longest = Math.max(s.columns[i].header.length, ...s.rows.map((r) => r[i].length))
      c.width = Math.min(40, longest + 2)
    })
  }
  if (sections.length === 0) wb.addWorksheet('Devices').addRow(['No devices are recorded at this site.'])
  return Buffer.from(await wb.xlsx.writeBuffer())
}
