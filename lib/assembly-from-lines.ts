// Office-only (costs): Save as assembly's parts list and assembly tags. Never import from /my or /field (lib/tech.test.ts).
// Pure: the dialog builds the parts here and public.save_lines_as_assembly saves them in one transaction.
import type { ComponentRow, LineRow } from '@/lib/estimate-data'
import type { ItemRow } from '@/lib/library'
import { roundToScale } from '@/lib/money'
import { lengthFeet } from '@/lib/pricing'

export const MAX_TAGS = 20
export const MAX_TAG_LENGTH = 40

// The form the database keeps (assemblies_tags_check): trimmed, lower case, inner spaces collapsed.
export const normalizeTag = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, ' ')

// Adding a typed tag: a repeat or blank changes nothing; a too-long tag or a 21st is refused with a reason.
export function addTag(tags: string[], raw: string): { tags: string[]; error: string | null } {
  const tag = normalizeTag(raw)
  if (!tag || tags.includes(tag)) return { tags, error: null }
  if (tag.length > MAX_TAG_LENGTH) return { tags, error: `A tag is at most ${MAX_TAG_LENGTH} characters` }
  if (tags.length >= MAX_TAGS) return { tags, error: `An assembly has at most ${MAX_TAGS} tags` }
  return { tags: [...tags, tag], error: null }
}

// Every quantity is divided by the number of sets the lines make, rounded to the column's 3 decimals.
export function perSet(quantity: number, sets: number): number {
  if (!(sets > 0)) throw new Error('The lines must make more than 0 assemblies')
  return roundToScale(quantity / sets, 3)
}

export type NewItem = Pick<ItemRow, 'name' | 'unit' | 'measure' | 'unit_cost_cents' | 'labour_hours_per_unit' | 'labour_class_id' | 'device_type' | 'cable_kind'>

export type Part = {
  key: string // the item id, or "new:<name>|<unit>" for a catalogue item to create
  itemId: string | null
  newItem: NewItem | null
  name: string
  unit: string
  total: number // across all ticked lines
  quantity: number // per assembly (total / sets, 3 decimals)
  estimateCost: number // the cost on the estimate (the first line's)
  catalogueCost: number | null // the item's catalogue cost, which the assembly keeps; null for a new item
}

type Source = Pick<LineRow, 'item_id' | 'description' | 'unit' | 'unit_cost_cents' | 'labour_hours_per_unit' | 'labour_class_id' | 'device_type' | 'cable_kind'> & { measure?: LineRow['measure'] }

// The parts the ticked lines make: an item line is its item × quantity, an assembly line each part × part quantity ×
// line quantity, a free-text line (or part) a new catalogue item. The same item from several lines is one part.
export function buildParts(lines: LineRow[], components: ComponentRow[], items: Pick<ItemRow, 'id' | 'name' | 'unit' | 'unit_cost_cents'>[], sets: number): Part[] {
  const catalogue = new Map(items.map((i) => [i.id, i]))
  const parts = new Map<string, Part>()
  const add = (s: Source, quantity: number) => {
    const item = s.item_id ? catalogue.get(s.item_id) : undefined
    const name = (item?.name ?? s.description).trim()
    const key = item ? item.id : `new:${name.toLowerCase()}|${s.unit.trim().toLowerCase()}`
    const seen = parts.get(key)
    if (seen) { seen.total += quantity; return }
    parts.set(key, {
      key, itemId: item?.id ?? null, name, unit: item?.unit ?? s.unit, total: quantity, quantity: 0,
      estimateCost: Number(s.unit_cost_cents), catalogueCost: item ? Number(item.unit_cost_cents) : null,
      newItem: item ? null : {
        name, unit: s.unit || 'ea', measure: s.measure ?? 'count', unit_cost_cents: Number(s.unit_cost_cents),
        labour_hours_per_unit: Number(s.labour_hours_per_unit), labour_class_id: s.labour_class_id,
        device_type: s.device_type, cable_kind: s.cable_kind,
      },
    })
  }
  for (const l of [...lines].sort((a, b) => a.sort_order - b.sort_order)) {
    const own = components.filter((c) => c.line_id === l.id).sort((a, b) => a.sort_order - b.sort_order)
    // a part carries no measure: feet (or cable) make a length item, anything else a count
    if (own.length) own.forEach((c) => add({ ...c, measure: c.cable_kind || c.device_type === 'cable' || c.unit.trim().toLowerCase() === 'ft' ? 'length' : 'count' },
      Number(c.quantity_per) * Number(l.quantity)))
    else add(l, l.measure === 'length' ? lengthFeet(Number(l.quantity), l.run_count, l.drop_per_run) : Number(l.quantity))
  }
  return [...parts.values()].map((p) => ({ ...p, quantity: perSet(p.total, sets) }))
}

// A part that would hold 0 or less (a deduct line, or too many sets): the save is refused until it is fixed.
export const badParts = (parts: Part[]) => parts.filter((p) => p.quantity <= 0 || !p.name)

// What public.save_lines_as_assembly takes as p_parts.
export const partsPayload = (parts: Part[]) =>
  parts.map((p) => (p.itemId ? { item_id: p.itemId, quantity: p.quantity } : { new_item: p.newItem, quantity: p.quantity }))
