// Crew-safe: the job Plans' Devices layer (the baseline's typed count marks, via job_device_marks: no money) and the
// labels it shares with the device registry. Imports lib/devices, lib/device-types, lib/paging and types only.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { deviceLabel, STYLE_LABEL, type DeviceStyle, type DeviceType } from './device-types'
import { nextLabel } from './devices'
import { fetchAll } from './paging'

type Row = Database['public']['Functions']['job_device_marks']['Returns'][number]
// device_style and slot_label are nullable in SQL; the generated types say otherwise.
export type PlanDevice = Omit<Row, 'device_style' | 'slot_label'> & { device_style: DeviceStyle | null; slot_label: string | null; label: string }

// "Dome camera", "Keypad reader", "Access controller": the style word where there is one, else the type's.
export const deviceWord = (d: { device_type: DeviceType; device_style: DeviceStyle | null }) =>
  d.device_style ? (d.device_type === 'camera' ? `${STYLE_LABEL[d.device_style]} camera` : STYLE_LABEL[d.device_style]) : deviceLabel(d.device_type)

// Sheet order, then top to bottom (page space is y up, so y descending), then left to right: how the registry numbers
// slots from the prints (lib/device-slots) and how Plans numbers marks with no slot.
export function orderDeviceMarks<T extends { sheetRank: number; x: number; y: number }>(marks: T[]): T[] {
  return [...marks].sort((a, b) => a.sheetRank - b.sheetRank || b.y - a.y || a.x - b.x)
}

// Mark id -> label: its slot's where it has one, else the next free label of its type in orderDeviceMarks order.
// shortcut: before slots are loaded, site devices recorded on other jobs can shift numbers; once "Load devices from the prints" runs, slot labels win.
export function planDeviceLabels(
  marks: { mark_id: string; job_sheet_id: string; x: number; y: number; device_type: DeviceType; slot_label: string | null }[],
  sheetRank: Map<string, number>, usedLabels: string[],
): Map<string, string> {
  const labels = new Map<string, string>()
  const used = [...usedLabels]
  for (const m of marks) if (m.slot_label) labels.set(m.mark_id, m.slot_label)
  const open = marks.filter((m) => !m.slot_label)
    .map((m) => ({ m, sheetRank: sheetRank.get(m.job_sheet_id) ?? Number.MAX_SAFE_INTEGER, x: Math.round(m.x), y: Math.round(m.y) }))
  for (const { m } of orderDeviceMarks(open)) {
    const label = nextLabel(m.device_type, used)
    used.push(label)
    labels.set(m.mark_id, label)
  }
  return labels
}

// The job's takeoff devices with their labels. Used labels: the job's slots only, so dropping a device never renumbers
// the takeoff's (nextLabel goes past the highest); a drop's suggestion goes past these instead (usedDeviceLabels).
export async function fetchJobDevices(db: SupabaseClient<Database>, jobId: string): Promise<PlanDevice[]> {
  const [rows, sheets, slots] = await Promise.all([
    fetchAll((from, to) => db.rpc('job_device_marks', { p_job: jobId }).range(from, to)),
    fetchAll((from, to) => db.from('job_sheets').select('id, sort_order').eq('job_id', jobId).order('sort_order').order('id').range(from, to)),
    fetchAll((from, to) => db.from('device_slots').select('label').eq('job_id', jobId).order('id').range(from, to)),
  ])
  const marks = rows as Omit<PlanDevice, 'label'>[]
  const labels = planDeviceLabels(marks, new Map(sheets.map((s, i) => [s.id, i])), slots.map((r) => r.label))
  return marks.map((m) => ({ ...m, label: labels.get(m.mark_id)! }))
}
