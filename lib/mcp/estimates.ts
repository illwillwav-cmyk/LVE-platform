import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchEstimateData, saveEdit, toPricingInput, VersionLockedError, type ComponentRow, type EstimateData, type LineRow } from '@/lib/estimate-data'
import { lineFromAssembly, lineFromItem } from '@/lib/estimate-lines'
import type { AssemblyRow, ItemRow } from '@/lib/library'
import { priceEstimate, type EstimateTotals } from '@/lib/pricing'
import { fetchVendorPrices } from '@/lib/vendor-prices'
import { fetchSpecialCosts, specialCostFor } from '@/lib/special-costs'
import { hooks } from './general'
import type { Tool } from './rpc'

type Db = SupabaseClient<Database>
const LOCKED = 'This version is locked. Use lve_call revise_estimate first.'

const price = (d: EstimateData) => {
  const p = toPricingInput(d)
  return priceEstimate(p.sections, p.settings)
}

// value_cents caches the selected sell of the current, unlocked version (as the editor's valueToWrite does).
async function cacheValue(db: Db, d: EstimateData, totals: EstimateTotals): Promise<number | null> {
  if (!d.isCurrent || d.version.locked_at) return null
  const sell = totals.selected.sellCents
  if (sell !== d.estimate.value_cents) {
    const { error } = await db.from('estimates').update({ value_cents: sell }).eq('id', d.estimate.id)
    if (error) throw new Error(error.message)
  }
  return sell
}

export async function refreshEstimateValue(db: Db, estimateId: string): Promise<number | null> {
  const d = await fetchEstimateData(db, estimateId)
  return cacheValue(db, d, price(d))
}

// After a general-tool write to lines, components or sections: re-cache each touched estimate's value.
hooks.afterEstimateWrite = async (ctx, table, rows) => {
  try {
    const rs = rows as { version_id?: string; line_id?: string }[]
    const versionIds = new Set(rs.map((r) => r.version_id).filter((v): v is string => !!v))
    const lineIds = rs.map((r) => r.line_id).filter((v): v is string => !!v)
    if (table === 'estimate_line_components' && lineIds.length) {
      const { data } = await ctx.db.from('estimate_lines').select('version_id').in('id', lineIds)
      for (const l of data ?? []) versionIds.add(l.version_id)
    }
    if (!versionIds.size) return
    const { data } = await ctx.db.from('estimate_versions').select('estimate_id').in('id', [...versionIds])
    for (const id of new Set((data ?? []).map((v) => v.estimate_id))) await refreshEstimateValue(ctx.db, id)
  } catch {
    // The write itself succeeded; failing here would invite a duplicate retry. The editor re-caches a stale value on open.
  }
}

function view(d: EstimateData) {
  const totals = price(d)
  const { sections: sectionTotals, warnings, ...rest } = totals
  return {
    totals, // full, for callers
    out: {
      estimate: d.estimate,
      version: d.version,
      sections: sectionTotals.map((st) => {
        const s = d.sections.find((x) => x.id === st.id)!
        return {
          ...s,
          totals: st,
          lines: st.lines.map((lt) => ({
            ...d.lines.find((l) => l.id === lt.id)!,
            totals: lt,
            components: d.components.filter((c) => c.line_id === lt.id).sort((a, b) => a.sort_order - b.sort_order),
          })),
        }
      }),
      totals: rest,
      warnings,
    },
  }
}

function quantityOf(q: unknown): number {
  const n = Number(q)
  if (q === undefined || q === null || !Number.isFinite(n) || n < 0) throw new Error('Give quantity as a number, 0 or more.')
  return n
}

// Saves one line.add the way the editor does, then re-reads, re-prices and re-caches the value.
async function addLine(db: Db, d: EstimateData, line: LineRow, components: ComponentRow[]) {
  try {
    await saveEdit(db, d, { type: 'line.add', line, components })
  } catch (e) {
    if (e instanceof VersionLockedError) throw new Error(LOCKED)
    throw e instanceof Error ? e : new Error((e as { message?: string }).message ?? String(e))
  }
  // The line is saved: from here a failure must not read as one, or a retry adds a duplicate line.
  let after: EstimateData, totals: EstimateTotals
  try {
    after = await fetchEstimateData(db, d.estimate.id)
    totals = view(after).totals
    await cacheValue(db, after, totals)
  } catch {
    return { line, components, note: 'The line was saved, but the estimate total could not be refreshed; it updates when the estimate is opened.' }
  }
  const lineTotals = totals.sections.flatMap((s) => s.lines).find((l) => l.id === line.id) ?? null
  return {
    line: after.lines.find((l) => l.id === line.id) ?? line,
    components: after.components.filter((c) => c.line_id === line.id),
    totals: lineTotals,
    estimate_total: { sellCents: totals.selected.sellCents, totalCents: totals.totalCents },
  }
}

// The current version, open, with the section on it; the new line goes last in that section.
async function target(db: Db, a: { estimate_id?: unknown; section_id?: unknown; quantity?: unknown }) {
  if (typeof a.estimate_id !== 'string' || typeof a.section_id !== 'string') throw new Error('Give estimate_id and section_id.')
  const quantity = quantityOf(a.quantity)
  const d = await fetchEstimateData(db, a.estimate_id)
  if (d.version.locked_at) throw new Error(LOCKED)
  if (!d.sections.some((s) => s.id === a.section_id)) throw new Error("That section is not on this estimate's current version.")
  const sortOrder = Math.max(0, ...d.lines.filter((l) => l.section_id === a.section_id).map((l) => l.sort_order)) + 1
  return { d, at: { versionId: d.version.id, sectionId: a.section_id, sortOrder, quantity } }
}

const one = async <T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> => {
  const { data, error } = await q
  if (error || !data) throw new Error(`${what} not found.`)
  return data
}

const str = { type: 'string' }
const num = { type: 'number' }

export const estimateTools: Record<'estimate_get' | 'estimate_add_item' | 'estimate_add_assembly', Tool> = {
  estimate_get: {
    description: "Read an estimate priced by LVE's own pricing: sections, lines (with assembly components) and totals in cents. Current version unless version_id is given.",
    inputSchema: { type: 'object', properties: { estimate_id: str, version_id: str }, required: ['estimate_id'] },
    annotations: { readOnlyHint: true },
    async run(ctx, a) {
      if (typeof a.estimate_id !== 'string') throw new Error('Give estimate_id.')
      return view(await fetchEstimateData(ctx.db, a.estimate_id, typeof a.version_id === 'string' ? a.version_id : undefined)).out
    },
  },
  estimate_add_item: {
    description: "Add a catalogue item as a new line at the end of a section of the estimate's current version, priced as the editor does (by default the customer's special cost when there is one, else the item cost, which is the preferred vendor's price). Use catalog_search first and pass price_from to choose. Returns the line, its totals and the new estimate total.",
    inputSchema: {
      type: 'object',
      properties: {
        estimate_id: str, section_id: str, item_id: str, quantity: num,
        price_from: { ...str, enum: ['preferred', 'special', 'vendor'], description: "preferred = item cost; special = the customer's special cost; vendor = a vendor's price (needs vendor_id). Omit for the app's default." },
        vendor_id: { ...str, description: "With price_from 'vendor'." },
        run_count: { ...num, description: 'Length lines: number of runs.' }, drop_per_run: { ...num, description: 'Length lines: feet added per run.' },
      },
      required: ['estimate_id', 'section_id', 'item_id', 'quantity'],
    },
    async run(ctx, a) {
      const { d, at } = await target(ctx.db, a)
      if (typeof a.item_id !== 'string') throw new Error('Give item_id.')
      const item = await one<ItemRow>(ctx.db.from('items').select('*').eq('id', a.item_id).single(), 'Item')
      if (!item.is_active) throw new Error('That item is inactive.')
      const customerId = d.estimate.customer_id
      const special = customerId ? specialCostFor(customerId, item.id, await fetchSpecialCosts(ctx.db, { customerId }), new Date()) : null
      const from = a.price_from
      if (from !== undefined && from !== 'preferred' && from !== 'special' && from !== 'vendor') throw new Error('price_from must be preferred, special or vendor.')
      if (from === 'vendor' && typeof a.vendor_id !== 'string') throw new Error('Give vendor_id when price_from is vendor.')
      if (from === 'special' && special === null) throw new Error('This customer has no active special cost for this item.')
      const { data: sups } = await ctx.db.from('suppliers').select('id, name')
      const nameOf = (id: string | null) => (sups ?? []).find((s) => s.id === id)?.name ?? ''
      const prices = await fetchVendorPrices(ctx.db, item.id)
      const vendorId = from === 'vendor' ? (a.vendor_id as string) : item.supplier_id
      const vp = prices.find((p) => p.supplier_id === vendorId)
      if (from === 'vendor' && !vp) throw new Error(`${nameOf(vendorId) || 'That vendor'} has no price for this item.`)
      const useSpecial = from === 'special' || (from === undefined && special !== null)
      const override = from === 'vendor' ? Number(vp!.unit_cost_cents) : useSpecial ? special : null
      const price_source = useSpecial ? 'customer special cost'
        : from === 'vendor' ? `vendor ${nameOf(vendorId)}`
        : item.supplier_id ? `preferred vendor ${nameOf(item.supplier_id)}` : 'item cost'
      const line = lineFromItem(item, at, override)
      if (a.run_count !== undefined) line.run_count = quantityOf(a.run_count)
      if (a.drop_per_run !== undefined) line.drop_per_run = quantityOf(a.drop_per_run)
      return { ...(await addLine(ctx.db, d, line, [])), price_source, ...(vp?.vendor_part_number ? { vendor_part_number: vp.vendor_part_number } : {}) }
    },
  },
  estimate_add_assembly: {
    description: "Add a catalogue assembly as a new line (with its parts as components) at the end of a section of the estimate's current version, as the editor does. Returns the line, its totals and the new estimate total.",
    inputSchema: {
      type: 'object',
      properties: { estimate_id: str, section_id: str, assembly_id: str, quantity: num },
      required: ['estimate_id', 'section_id', 'assembly_id', 'quantity'],
    },
    async run(ctx, a) {
      const { d, at } = await target(ctx.db, a)
      if (typeof a.assembly_id !== 'string') throw new Error('Give assembly_id.')
      const asm = await one<AssemblyRow>(
        ctx.db.from('assemblies').select('*, assembly_items(*, items(*))').eq('id', a.assembly_id).single() as never, 'Assembly')
      if (!asm.is_active) throw new Error('That assembly is inactive.')
      const customerId = d.estimate.customer_id
      const rows = customerId ? await fetchSpecialCosts(ctx.db, { customerId }) : []
      const today = new Date()
      const { line, components } = lineFromAssembly(asm, at, (i) => specialCostFor(customerId, i.id, rows, today) ?? i.unit_cost_cents)
      return addLine(ctx.db, d, line, components)
    },
  },
}
