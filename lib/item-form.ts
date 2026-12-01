// The item form's pure parts: what a draft item may hold, what saving it changes, and how it differs from an estimate line.
import { capacityFields, type CapacityField } from '@/lib/device-types'
import type { LineRow } from '@/lib/estimate-data'
import type { ItemRow } from '@/lib/library'

export type ItemDraft = Omit<ItemRow, 'id' | 'created_at' | 'jobber_id'> & { id?: string }
export type ItemFieldErrors = Partial<Record<keyof ItemDraft, string>>

const notNegative = (n: number) => Number.isFinite(n) && n >= 0

export function validateItem(d: ItemDraft): ItemFieldErrors {
  const errors: ItemFieldErrors = {}
  if (!d.name.trim()) errors.name = 'Give the item a name'
  if (!notNegative(d.unit_cost_cents)) errors.unit_cost_cents = 'Unit cost must be 0 or more'
  if (!notNegative(d.labour_hours_per_unit)) errors.labour_hours_per_unit = 'Labor per unit must be 0 or more, in hours like 1.5 or minutes like 15m'
  if (d.package_feet !== null && !(d.package_feet > 0)) errors.package_feet = 'Feet per box/reel must be more than 0'
  if (d.warranty_months !== null && !(Number.isInteger(d.warranty_months) && d.warranty_months >= 0 && d.warranty_months <= 240)) {
    errors.warranty_months = 'Warranty must be a whole number of months, 0 to 240'
  }
  // Only the fields the form shows; cleanCapacities nulls the rest on save, so a hidden bad value cannot block Save.
  for (const f of capacityFields(d.device_type)) {
    const n = d[f]
    if (n === null) continue
    if (wholeCapacities.includes(f) && !Number.isInteger(n)) errors[f] = `${capacityLabels[f]} must be a whole number, 0 or more`
    else if (!notNegative(n)) errors[f] = `${capacityLabels[f]} must be 0 or more`
  }
  return errors
}

const allCapacities: CapacityField[] = ['ports', 'poe_watts', 'poe_draw_w', 'channels', 'outputs', 'amps', 'doors']
const wholeCapacities: CapacityField[] = ['ports', 'channels', 'outputs', 'doors']
export const capacityLabels: Record<CapacityField, string> = {
  ports: 'Ports', poe_watts: 'PoE watts', poe_draw_w: 'PoE draw (W)', channels: 'Channels', outputs: 'Outputs', amps: 'Amps', doors: 'Doors',
}

// The form shows only the type's capacity fields, so any other one is cleared rather than kept out of sight, but only on a
// new item or when the type changed here: numbers typed in the grid on an untyped (guessed) item survive an unrelated edit.
export function cleanCapacities(d: ItemDraft, before?: ItemRow | null): ItemDraft {
  if (before && before.device_type === d.device_type) return d
  const keep = capacityFields(d.device_type)
  return { ...d, ...Object.fromEntries(allCapacities.filter((f) => !keep.includes(f)).map((f) => [f, null])) }
}

// Only what changed. Setting the type in the form confirms it, as bulk set does.
export function toItemPatch(before: ItemRow, d: ItemDraft): Partial<ItemRow> {
  const patch = Object.fromEntries(
    (Object.keys(d) as (keyof ItemDraft)[]).filter((k) => k !== 'id' && d[k] !== before[k]).map((k) => [k, d[k]]),
  ) as Partial<ItemRow>
  if ('device_type' in patch) patch.device_type_confirmed = true
  return patch
}

// A new item from the form: picking a type confirms it, as it does for an existing item.
export const toNewItem = (d: ItemDraft): ItemRow => ({ ...(d as ItemRow), device_type_confirmed: d.device_type !== null })

const lineFields = ['unit_cost_cents', 'labour_hours_per_unit', 'labour_class_id', 'unit'] as const
export function lineDifferences(line: LineRow, item: ItemRow) {
  return lineFields.filter((f) => line[f] !== item[f]).map((field) => ({ field, line: line[field] as unknown, item: item[field] as unknown }))
}

// "Also use these values on this line", and the other way round, "Use this line's values".
type CostFields = Pick<LineRow, 'unit_cost_cents' | 'labour_hours_per_unit' | 'labour_class_id'>
export function linePatchFromItem(d: CostFields): CostFields {
  return { unit_cost_cents: d.unit_cost_cents, labour_hours_per_unit: d.labour_hours_per_unit, labour_class_id: d.labour_class_id }
}
