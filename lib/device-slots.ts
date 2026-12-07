// Office only: a job's expected devices from the markers on its accepted estimate's prints. It reads the takeoff and
// estimate lines (office tables), so no tech screen may import it (lib/tech.test.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from './database.types'
import type { DeviceType } from './device-types'
import { nextLabel, RECORDABLE } from './devices'
import { fetchAll } from './paging'
import { orderDeviceMarks } from './plan-devices'

type Db = SupabaseClient<Database>
type Tables = Database['public']['Tables']
type TakeoffMark = Tables['takeoff_marks']['Row']
type EstimateLine = Tables['estimate_lines']['Row']
type JobMaterial = Tables['job_materials']['Row']

export interface SlotDraft { job_material_id: string | null; device_type: DeviceType; label: string; location: string; sort_order: number; takeoff_mark_id: string }
export const SLOTS_LOCKED = 'Devices are already recorded on this job'

// A single [x, y] point, else null (a run or an area is not one device).
function onePoint(points: Json): [number, number] | null {
  if (!Array.isArray(points) || points.length !== 1) return null
  const p = points[0]
  return Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' ? [p[0], p[1]] : null
}

// Marker -> slot, as the spec's Builder's calls say. Page space is y up, so top to bottom is y descending.
// ponytail: ignores the page's own rotation; a sheet drawn sideways numbers its markers in the PDF's order, not the eye's.
export function slotsFromTakeoff(input: {
  marks: Pick<TakeoffMark, 'id' | 'line_id' | 'sheet_id' | 'points'>[]
  lines: Pick<EstimateLine, 'id' | 'section_id' | 'item_id' | 'device_type' | 'measure' | 'description'>[]
  itemTypes: Map<string, DeviceType | null>
  sheets: { id: string; name: string; page_no: number; drawing_created_at: string }[]
  acceptedSectionIds: Set<string>
  // section_id: the estimate section the row came from (its task's), so two sections' camera rows stay apart
  materials: (Pick<JobMaterial, 'id' | 'item_id' | 'device_type' | 'description' | 'sort_order'> & { section_id: string | null })[]
  siteLabels: string[]
}): SlotDraft[] {
  const lines = new Map(input.lines.map((l) => [l.id, l]))
  const sheetOrder = [...input.sheets].sort((a, b) => a.drawing_created_at.localeCompare(b.drawing_created_at) || a.page_no - b.page_no)
  const sheetRank = new Map(sheetOrder.map((s, i) => [s.id, i]))
  const sheets = new Map(input.sheets.map((s) => [s.id, s]))
  const materials = [...input.materials].sort((a, b) => a.sort_order - b.sort_order)

  const counted = input.marks.flatMap((m) => {
    const line = lines.get(m.line_id)
    const point = onePoint(m.points)
    if (!line || !point || line.measure !== 'count' || !input.acceptedSectionIds.has(line.section_id) || !sheetRank.has(m.sheet_id)) return []
    const type = line.device_type ?? (line.item_id ? input.itemTypes.get(line.item_id) ?? null : null)
    return type && RECORDABLE.has(type)
      ? [{ markId: m.id, line, type, sheetId: m.sheet_id, sheetRank: sheetRank.get(m.sheet_id)!, y: Math.round(point[1]), x: Math.round(point[0]) }] : []
  })

  const labels = [...input.siteLabels]
  return orderDeviceMarks(counted).map((c, i) => {
    const label = nextLabel(c.type, labels)
    labels.push(label)
    const sheet = sheets.get(c.sheetId)!
    const match = (rows: typeof materials) =>
      (c.line.item_id ? rows.find((m) => m.item_id === c.line.item_id && m.device_type === c.type) : undefined)
        ?? rows.find((m) => m.description === c.line.description && m.device_type === c.type)
    const material = match(materials.filter((m) => m.section_id === c.line.section_id)) ?? match(materials)
    return { job_material_id: material?.id ?? null, device_type: c.type, label, location: sheet.name.trim() || `Sheet ${sheet.page_no}`, sort_order: i, takeoff_mark_id: c.markId }
  })
}

// Replaces the job's slots with the prints'. Refused once an active device is recorded on a slot or a material line:
// after that the slots are fixed (new slots would hide the devices already counted against the list).
// ponytail: delete then insert, not one transaction; a failed insert leaves no slots (the material list shows) and
// pressing the button again finishes it.
export async function loadSlotsFromPrints(db: Db, job: { id: string; estimate_id: string; baseline_version_id: string; property_id: string }): Promise<number> {
  const filled = await db.from('devices').select('id', { count: 'exact', head: true }).eq('job_id', job.id).eq('status', 'active')
    .or('slot_id.not.is.null,job_material_id.not.is.null')
  if (filled.error) throw filled.error
  if (filled.count) throw new Error(SLOTS_LOCKED)
  const [marks, lines, sheets, baseline, materials, siteDevices, droppedPins] = await Promise.all([
    fetchAll((from, to) => db.from('takeoff_marks').select('id, line_id, sheet_id, points').eq('version_id', job.baseline_version_id).order('id').range(from, to)),
    fetchAll((from, to) => db.from('estimate_lines').select('id, section_id, item_id, device_type, measure, description')
      .eq('version_id', job.baseline_version_id).order('id').range(from, to)),
    fetchAll((from, to) => db.from('takeoff_sheets').select('id, name, page_no, takeoff_drawings!inner(estimate_id, created_at)')
      .eq('takeoff_drawings.estimate_id', job.estimate_id).order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_baseline').select('section_id').eq('job_id', job.id).order('id').range(from, to)),
    fetchAll((from, to) => db.from('job_materials').select('id, item_id, device_type, description, sort_order, tasks(section_id)').eq('job_id', job.id).order('id').range(from, to)),
    fetchAll((from, to) => db.from('devices').select('label').eq('property_id', job.property_id).order('id').range(from, to)),
    // devices dropped on the job's plans keep their labels, so a slot never takes one (two CAM-02s on Plans)
    fetchAll((from, to) => db.from('plan_pins').select('label').eq('job_id', job.id).eq('kind', 'device').order('id').range(from, to)),
  ])
  const itemIds = [...new Set(lines.map((l) => l.item_id).filter((x): x is string => !!x))]
  const items = itemIds.length
    ? await fetchAll((from, to) => db.from('items').select('id, device_type').in('id', itemIds).order('id').range(from, to))
    : []
  const drafts = slotsFromTakeoff({
    marks, lines,
    materials: materials.map(({ tasks, ...m }) => ({ ...m, section_id: tasks?.section_id ?? null })),
    itemTypes: new Map(items.map((i) => [i.id, i.device_type])),
    sheets: sheets.map((s) => ({ id: s.id, name: s.name, page_no: s.page_no, drawing_created_at: s.takeoff_drawings.created_at })),
    acceptedSectionIds: new Set(baseline.map((b) => b.section_id)),
    siteLabels: [...siteDevices, ...droppedPins].map((d) => d.label),
  })
  const removed = await db.from('device_slots').delete().eq('job_id', job.id)
  if (removed.error) throw removed.error
  if (drafts.length) {
    const { error } = await db.from('device_slots').insert(drafts.map((d) => ({ ...d, job_id: job.id })))
    if (error) throw error
  }
  return drafts.length
}
