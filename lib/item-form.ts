// The item form's pure parts: what a draft item may hold, what saving it changes, and how it differs from an estimate line.
import { capacityFields, type CapacityField } from '@/lib/device-types'
import type { LineRow } from '@/lib/estimate-data'
import type { ItemInsert, ItemRow, ItemUpdate } from '@/lib/library'

export type ItemDraft = Omit<ItemRow, 'id' | 'created_at' | 'jobber_id'> & { id?: string }
export type ItemFieldErrors = Partial<Record<keyof ItemDraft, string>>

const notNegative = (n: number) => Number.isFinite(n) && n >= 0

export function validateItem(d: ItemDraft): ItemFieldErrors {
  const errors: ItemFieldErrors = {}
  if (!d.name.trim()) errors.name = 'Give the item a name'
  if (!notNegative(d.unit_cost_cents)) errors.unit_cost_cents = 'Unit cost must be 0 or more'
  if (!notNegative(d.labour_hours_per_unit)) errors.labour_hours_per_unit = 'Labor per unit must be 0 or more, in hours like 1.5 or minutes like 15m'
  if (d.msrp_cents != null && !(Number.isInteger(d.msrp_cents) && d.msrp_cents >= 0)) errors.msrp_cents = 'MSRP must be 0 or more, to the cent, or empty'
  if (d.package_feet !== null && !(d.package_feet > 0)) errors.package_feet = 'Feet per box/reel must be more than 0'
  if (d.warranty_months !== null && !(Number.isInteger(d.warranty_months) && d.warranty_months >= 0 && d.warranty_months <= 240)) {
    errors.warranty_months = 'Warranty must be a whole number of months, 0 to 240'
  }
  if (d.price_check_days !== null && !(Number.isInteger(d.price_check_days) && d.price_check_days >= 1 && d.price_check_days <= 3650)) {
    errors.price_check_days = 'Check price every must be a whole number of days, 1 to 3650, or empty for the company setting'
  }
  // Only the fields the form shows; cleanCapacities nulls the rest on save, so a hidden bad value cannot block Save.
  for (const f of capacityFields(d.device_type)) {
    const n = d[f]
    if (n === null) continue
    if (f === 'hfov_deg') { if (!(n >= 1 && n <= 360)) errors[f] = 'Horizontal field of view must be 1° to 360°, or empty' }
    else if (wholeCapacities.includes(f) && !Number.isInteger(n)) errors[f] = `${capacityLabels[f]} must be a whole number, 0 or more`
    else if (!notNegative(n)) errors[f] = `${capacityLabels[f]} must be 0 or more`
  }
  return errors
}

const allCapacities: CapacityField[] = ['ports', 'poe_watts', 'poe_draw_w', 'channels', 'outputs', 'amps', 'doors', 'hfov_deg']
const wholeCapacities: CapacityField[] = ['ports', 'channels', 'outputs', 'doors']
export const capacityLabels: Record<CapacityField, string> = {
  ports: 'Ports', poe_watts: 'PoE watts', poe_draw_w: 'PoE draw (W)', channels: 'Channels', outputs: 'Outputs', amps: 'Amps', doors: 'Doors',
  hfov_deg: 'Horizontal FOV (°)',
}

// The form shows only the type's capacity fields, so any other one is cleared rather than kept out of sight, but only on a
// new item or when the type changed here: numbers typed in the grid on an untyped (guessed) item survive an unrelated edit.
export function cleanCapacities(d: ItemDraft, before?: ItemRow | null): ItemDraft {
  if (before && before.device_type === d.device_type) return d
  const keep = capacityFields(d.device_type)
  return { ...d, ...Object.fromEntries(allCapacities.filter((f) => !keep.includes(f)).map((f) => [f, null])) }
}

// Only what changed. Setting the type in the form confirms it, as bulk set does.
export function toItemPatch(before: ItemRow, d: ItemDraft): ItemUpdate {
  const patch = Object.fromEntries(
    (Object.keys(d) as (keyof ItemDraft)[]).filter((k) => k !== 'id' && d[k] !== before[k]).map((k) => [k, d[k]]),
  ) as ItemUpdate
  if ('device_type' in patch) patch.device_type_confirmed = true
  return patch
}

// A new item from the form: picking a type confirms it, as it does for an existing item.
export const toNewItem = (d: ItemDraft): ItemInsert => ({ ...(d as ItemRow), device_type_confirmed: d.device_type !== null })

// specialCost: the estimate customer's special cost for this item, if any. A line at it is not "different" in cost: that
// cost is this customer's, and must never be copied into the catalog.
const lineFields = ['unit_cost_cents', 'labour_hours_per_unit', 'labour_class_id', 'unit'] as const
export function lineDifferences(line: LineRow, item: ItemRow, specialCost?: number) {
  return lineFields
    .filter((f) => line[f] !== item[f] && !(f === 'unit_cost_cents' && specialCost !== undefined && Number(line[f]) === specialCost))
    .map((field) => ({ field, line: line[field] as unknown, item: item[field] as unknown }))
}

// "Use this line's values": only the cost, hours and labor class that differ (so never a special cost).
export const itemPatchFromLine = (diffs: ReturnType<typeof lineDifferences>) =>
  Object.fromEntries(diffs.filter((d) => d.field !== 'unit').map((d) => [d.field, d.line])) as Partial<CostFields>

// "Also use these values on this line": the customer's special cost, when there is one, instead of the catalog cost.
type CostFields = Pick<LineRow, 'unit_cost_cents' | 'labour_hours_per_unit' | 'labour_class_id'>
export function linePatchFromItem(d: CostFields, specialCost?: number): CostFields {
  return { unit_cost_cents: specialCost ?? d.unit_cost_cents, labour_hours_per_unit: d.labour_hours_per_unit, labour_class_id: d.labour_class_id }
}

// The phone form shows these first and folds the rest under More details (components/library/item-form.tsx).
export const PHONE_ESSENTIALS: (keyof ItemDraft)[] =
  ['name', 'category', 'manufacturer', 'part_number', 'unit', 'unit_cost_cents', 'labour_hours_per_unit']
const foldedLabels: Partial<Record<keyof ItemDraft, string>> = {
  supplier_id: 'Preferred vendor', msrp_cents: 'MSRP', package_feet: 'Feet per box/reel', price_check_days: 'Check price every',
  warranty_months: 'Warranty', ...capacityLabels,
}
// "Fix Check price every in More details", or null when every error is in a field a phone shows without opening it.
export function foldedErrorMessage(errors: ItemFieldErrors): string | null {
  const names = (Object.keys(errors) as (keyof ItemDraft)[]).filter((f) => !PHONE_ESSENTIALS.includes(f)).map((f) => foldedLabels[f] ?? f)
  return names.length ? `Fix ${names.join(', ')} in More details` : null
}
