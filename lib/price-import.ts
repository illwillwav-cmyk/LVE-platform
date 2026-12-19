// Office-only vendor price CSV import planner and chunked applier.
// Never import this module from /my or /field screens (enforced by lib/tech.test.ts).
import Papa from 'papaparse'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { ItemRow } from '@/lib/library'
import { parseMoneyToCents, parseUnitCostToCents } from '@/lib/money'
import { perFootFromPackage } from '@/lib/package-feet'
import { PartlySavedError } from '@/lib/paging'
import type { VendorPriceRow } from '@/lib/vendor-prices'

export interface PriceColumns {
  part: string
  cost: string
  vendorPart?: string
  manufacturer?: string
  msrp?: string // list/MSRP/retail: reference only, saved to items.msrp_cents and never used as cost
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
  // A list price is the MSRP, never the cost: with only a list column the office picks the cost by hand.
  const costCandidates = headers.filter((h) => COST_RE.test(h) && !LIST_RE.test(h))
  const cost = costCandidates.find((h) => DEALER_NET_RE.test(h)) ?? costCandidates[0]
  const msrp = headers.find((h) => LIST_RE.test(h))

  const part = headers.find((h) => PART_RE.test(h))
  const vendorPart = headers.find((h) => VENDOR_PART_RE.test(h) && h !== part)
  const manufacturer = headers.find((h) => MFG_RE.test(h))

  return {
    ...(part ? { part } : {}),
    ...(cost ? { cost } : {}),
    ...(vendorPart ? { vendorPart } : {}),
    ...(manufacturer ? { manufacturer } : {}),
    ...(msrp ? { msrp } : {}),
  }
}

export const normPart = (s: string) => s.toUpperCase().replace(/[\s-]/g, '')

export interface PriceChange {
  itemId: string
  itemName: string
  unitCostCents: number
  vendorPartNumber: string | null
  beforeCents: number | null
  boxCents: number | null // the sheet's box price when it was divided into a per-foot cost
  bigMove: boolean // more than 3x up or down from what we pay now: the preview leaves it unticked
}

// What we pay now: this vendor's price, else the catalogue cost. Zero means nothing to compare with.
const BIG_MOVE = 3
const isBigMove = (now: number, next: number) => now > 0 && (next > now * BIG_MOVE || next * BIG_MOVE < now)

export interface PricePlan {
  changes: PriceChange[]
  added: number
  unchanged: number
  unmatched: { row: number; part: string }[]
  ambiguous: { row: number; part: string; count: number }[]
  bad: { row: number; reason: string }[]
  msrp: { itemId: string; msrpCents: number }[] // only items whose MSRP differs; a blank or unreadable MSRP leaves it as it is
}

type PlanItem = Pick<ItemRow, 'id' | 'name' | 'part_number' | 'manufacturer' | 'msrp_cents' | 'measure' | 'package_feet' | 'unit_cost_cents'>

export function planPriceImport(
  rows: Record<string, string>[],
  cols: PriceColumns,
  supplierId: string,
  items: PlanItem[],
  prices: VendorPriceRow[],
): PricePlan {
  const supplierPrices = prices.filter((p) => p.supplier_id === supplierId)
  const priceByItem = new Map(supplierPrices.map((p) => [p.item_id, p]))
  const itemById = new Map(items.map((i) => [i.id, i]))

  const itemByVendorPart = new Map<string, PlanItem>()
  for (const p of supplierPrices) {
    if (!p.vendor_part_number) continue
    const key = normPart(p.vendor_part_number)
    const item = itemById.get(p.item_id)
    if (key && item && !itemByVendorPart.has(key)) {
      itemByVendorPart.set(key, item)
    }
  }

  const itemsByPart = new Map<string, PlanItem[]>()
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
      item: PlanItem
      unitCostCents: number
      boxCents: number | null
      vendorPartNumber: string | null
      msrpCents: number | null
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

    const parsedMsrp = cols.msrp ? parseMoneyToCents(rawRow[cols.msrp] ?? '') : null
    const msrpCents = parsedMsrp !== null && parsedMsrp >= 0 ? parsedMsrp : null

    const rawVendorPart = cols.vendorPart ? (rawRow[cols.vendorPart] ?? '').trim() : ''
    const rawPart = (rawRow[cols.part] ?? '').trim()
    const rawMfg = cols.manufacturer ? (rawRow[cols.manufacturer] ?? '').trim().toLowerCase() : ''

    let matched: PlanItem | undefined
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
    // Vendors price per-foot cable by the box: $97.49 for 1000 ft is 9.749 cents a foot.
    const feet = matched.measure === 'length' && matched.package_feet ? matched.package_feet : null
    keptByItem.set(matched.id, {
      row: rowNum,
      item: matched,
      unitCostCents: feet ? perFootFromPackage(parsedCost, feet) : parsedCost,
      boxCents: feet ? parsedCost : null,
      vendorPartNumber,
      msrpCents: feet && msrpCents !== null ? Math.round(msrpCents / feet) : msrpCents, // same unit as the cost; msrp_cents is whole cents
    })
  })

  const changes: PriceChange[] = []
  let added = 0
  let unchanged = 0
  const msrp: PricePlan['msrp'] = []

  for (const entry of keptByItem.values()) {
    if (entry.msrpCents !== null && entry.msrpCents !== (entry.item.msrp_cents ?? null)) {
      msrp.push({ itemId: entry.item.id, msrpCents: entry.msrpCents })
    }
    const existing = priceByItem.get(entry.item.id)
    const now = existing ? Number(existing.unit_cost_cents) : Number(entry.item.unit_cost_cents)
    const shown = { boxCents: entry.boxCents, bigMove: isBigMove(now, entry.unitCostCents) }
    if (!existing) {
      added += 1
      changes.push({
        itemId: entry.item.id,
        itemName: entry.item.name,
        unitCostCents: entry.unitCostCents,
        vendorPartNumber: entry.vendorPartNumber,
        beforeCents: null,
        ...shown,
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
        ...shown,
      })
    }
  }
  changes.sort((a, b) => Number(b.bigMove) - Number(a.bigMove)) // stable: big moves first, file order otherwise

  return { changes, added, unchanged, unmatched, ambiguous, bad, msrp }
}

// What to apply: changes ticked in the preview (big moves start unticked; flipped holds the office's toggles) and the MSRP
// of those rows, plus MSRP on rows with no price change to tick. An unticked row's MSRP stays as it is.
export function pickImport(plan: PricePlan, flipped: ReadonlySet<string>) {
  const changes = plan.changes.filter((c) => !c.bigMove !== flipped.has(c.itemId))
  const off = new Set(plan.changes.filter((c) => !changes.includes(c)).map((c) => c.itemId))
  return { changes, msrp: plan.msrp.filter((m) => !off.has(m.itemId)) }
}

const IMPORT_CHUNK = 500

export async function applyPriceImport(
  db: SupabaseClient<Database>,
  supplierId: string,
  changes: PriceChange[],
  msrp: PricePlan['msrp'] = [],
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
  // shortcut: one request per MSRP value (items has required columns, so no upsert); batch it if sheets get large
  const byValue = new Map<number, string[]>()
  for (const m of msrp) byValue.set(m.msrpCents, [...(byValue.get(m.msrpCents) ?? []), m.itemId])
  for (const [msrpCents, ids] of byValue) {
    const { error } = await db.from('items').update({ msrp_cents: msrpCents }).in('id', ids)
    if (error) throw new PartlySavedError(saved, error)
    saved += ids.length
  }
}
