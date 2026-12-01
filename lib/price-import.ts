// Office-only vendor price CSV import planner and chunked applier.
// Never import this module from /my or /field screens (enforced by lib/tech.test.ts).
import Papa from 'papaparse'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { ItemRow } from '@/lib/library'
import { parseUnitCostToCents } from '@/lib/money'
import { PartlySavedError } from '@/lib/paging'
import type { VendorPriceRow } from '@/lib/vendor-prices'

export interface PriceColumns {
  part: string
  cost: string
  vendorPart?: string
  manufacturer?: string
}

export function readPriceFile(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
  })
  const headers = (parsed.meta.fields ?? []).map((h) => h.trim()).filter(Boolean)
  const rows = parsed.data.map((raw) => {
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw)) {
      clean[k.trim()] = typeof v === 'string' ? v : v == null ? '' : String(v)
    }
    return clean
  })
  return { headers, rows }
}

const COST_RE = /(dealer|net|your|cost|price)/i
const DEALER_NET_RE = /(dealer|net)/i
const LIST_RE = /(list|msrp|retail)/i
const PART_RE = /(mfg|manufacturer|model).*(part|#|no)|^part|model/i
const VENDOR_PART_RE = /(adi|vendor|sku|item ?#)/i
const MFG_RE = /^(mfg|manufacturer|brand)$/i

export function guessColumns(headers: string[]): Partial<PriceColumns> {
  const costCandidates = headers.filter((h) => COST_RE.test(h))
  const cost =
    costCandidates.find((h) => DEALER_NET_RE.test(h) && !LIST_RE.test(h)) ??
    costCandidates.find((h) => !LIST_RE.test(h)) ??
    costCandidates[0]

  const part = headers.find((h) => PART_RE.test(h))
  const vendorPart = headers.find((h) => VENDOR_PART_RE.test(h) && h !== part)
  const manufacturer = headers.find((h) => MFG_RE.test(h))

  return {
    ...(part ? { part } : {}),
    ...(cost ? { cost } : {}),
    ...(vendorPart ? { vendorPart } : {}),
    ...(manufacturer ? { manufacturer } : {}),
  }
}

export const normPart = (s: string) => s.toUpperCase().replace(/[\s-]/g, '')

export interface PriceChange {
  itemId: string
  itemName: string
  unitCostCents: number
  vendorPartNumber: string | null
  beforeCents: number | null
}

export interface PricePlan {
  changes: PriceChange[]
  added: number
  unchanged: number
  unmatched: { row: number; part: string }[]
  ambiguous: { row: number; part: string; count: number }[]
  bad: { row: number; reason: string }[]
}

export function planPriceImport(
  rows: Record<string, string>[],
  cols: PriceColumns,
  supplierId: string,
  items: Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer'>[],
  prices: VendorPriceRow[],
): PricePlan {
  const supplierPrices = prices.filter((p) => p.supplier_id === supplierId)
  const priceByItem = new Map(supplierPrices.map((p) => [p.item_id, p]))
  const itemById = new Map(items.map((i) => [i.id, i]))

  const itemByVendorPart = new Map<string, Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer'>>()
  for (const p of supplierPrices) {
    if (!p.vendor_part_number) continue
    const key = normPart(p.vendor_part_number)
    const item = itemById.get(p.item_id)
    if (key && item && !itemByVendorPart.has(key)) {
      itemByVendorPart.set(key, item)
    }
  }

  const itemsByPart = new Map<string, Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer'>[]>()
  for (const item of items) {
    const key = normPart(item.part_number)
    if (!key) continue
    const list = itemsByPart.get(key)
    if (list) list.push(item)
    else itemsByPart.set(key, [item])
  }

  const unmatched: { row: number; part: string }[] = []
  const ambiguous: { row: number; part: string; count: number }[] = []
  const bad: { row: number; reason: string }[] = []

  // Keep the last matching row per item; earlier duplicates are recorded in bad.
  const keptByItem = new Map<
    string,
    {
      row: number
      item: Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer'>
      unitCostCents: number
      vendorPartNumber: string | null
    }
  >()

  rows.forEach((rawRow, idx) => {
    const rowNum = idx + 1
    const rawCost = (rawRow[cols.cost] ?? '').trim()
    if (!rawCost) {
      bad.push({ row: rowNum, reason: 'No cost' })
      return
    }
    const parsedCost = parseUnitCostToCents(rawCost)   // it accepts $ and thousands commas, and refuses "12,50"
    if (parsedCost === null || parsedCost < 0) {
      bad.push({ row: rowNum, reason: 'Cost not a number' })
      return
    }

    const rawVendorPart = cols.vendorPart ? (rawRow[cols.vendorPart] ?? '').trim() : ''
    const rawPart = (rawRow[cols.part] ?? '').trim()
    const rawMfg = cols.manufacturer ? (rawRow[cols.manufacturer] ?? '').trim().toLowerCase() : ''

    let matched: Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer'> | undefined
    if (rawVendorPart) {
      matched = itemByVendorPart.get(normPart(rawVendorPart))
    }

    if (!matched) {
      const partKey = normPart(rawPart)
      if (!partKey) {
        unmatched.push({ row: rowNum, part: rawPart })
        return
      }
      let candidates = itemsByPart.get(partKey) ?? []
      if (rawMfg) {
        candidates = candidates.filter((c) => c.manufacturer.trim().toLowerCase() === rawMfg)
      }
      if (candidates.length === 0) {
        unmatched.push({ row: rowNum, part: rawPart })
        return
      }
      if (candidates.length > 1) {
        ambiguous.push({ row: rowNum, part: rawPart, count: candidates.length })
        return
      }
      matched = candidates[0]
    }

    const existing = priceByItem.get(matched.id)
    const vendorPartNumber = rawVendorPart || existing?.vendor_part_number || null

    const previous = keptByItem.get(matched.id)
    if (previous) {
      bad.push({ row: previous.row, reason: 'Repeated in file' })
      keptByItem.delete(matched.id)
    }
    keptByItem.set(matched.id, {
      row: rowNum,
      item: matched,
      unitCostCents: parsedCost,
      vendorPartNumber,
    })
  })

  const changes: PriceChange[] = []
  let added = 0
  let unchanged = 0

  for (const entry of keptByItem.values()) {
    const existing = priceByItem.get(entry.item.id)
    if (!existing) {
      added += 1
      changes.push({
        itemId: entry.item.id,
        itemName: entry.item.name,
        unitCostCents: entry.unitCostCents,
        vendorPartNumber: entry.vendorPartNumber,
        beforeCents: null,
      })
    } else if (
      Number(existing.unit_cost_cents) === entry.unitCostCents &&
      (existing.vendor_part_number ?? null) === entry.vendorPartNumber
    ) {
      unchanged += 1
    } else {
      changes.push({
        itemId: entry.item.id,
        itemName: entry.item.name,
        unitCostCents: entry.unitCostCents,
        vendorPartNumber: entry.vendorPartNumber,
        beforeCents: Number(existing.unit_cost_cents),
      })
    }
  }

  return { changes, added, unchanged, unmatched, ambiguous, bad }
}

const IMPORT_CHUNK = 500

export async function applyPriceImport(
  db: SupabaseClient<Database>,
  supplierId: string,
  changes: PriceChange[],
): Promise<void> {
  let saved = 0
  for (let i = 0; i < changes.length; i += IMPORT_CHUNK) {
    const slice = changes.slice(i, i + IMPORT_CHUNK)
    const payload = slice.map((c) => ({
      item_id: c.itemId,
      supplier_id: supplierId,
      unit_cost_cents: c.unitCostCents,
      vendor_part_number: c.vendorPartNumber,
    }))
    const { error } = await db
      .from('item_vendor_prices')
      .upsert(payload, { onConflict: 'item_id,supplier_id' })
    if (error) {
      throw new PartlySavedError(saved, error)
    }
    saved += slice.length
  }
}
