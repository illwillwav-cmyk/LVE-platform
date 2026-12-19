import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { EstimateData } from '@/lib/estimate-data'
import { formatCents, formatHours } from '@/lib/money'
import { fetchAll } from '@/lib/paging'
import { lengthFeet, sumMoney, type EstimateTotals, type Money } from '@/lib/pricing'

export type PriceDisplay = 'lump_sum' | 'by_section' | 'itemised'

// What a proposal shows. Every switch is stored in the snapshot, and the snapshot holds only what they allow.
export interface ProposalShow {
  sectionTotals: boolean; sectionTotalsPosition: 'top' | 'bottom'
  lines: boolean; quantities: boolean; unitPrices: boolean; linePrices: boolean
  materialColumn: boolean   // dedicated Material column on web preview and PDF
  separateLabour: boolean   // remove labour from every line item and combine into its own Labour line
  split: boolean            // labour and material as two sell amounts beside each shown price
  labourHours: boolean; partNumbers: boolean
  hardwareKit: boolean      // a section's lines from items flagged Hardware kit item show as one "Hardware kit" line
  alternates: 'hidden' | 'listed' | 'priced'
  tax: boolean; inclusions: boolean; exclusions: boolean; terms: boolean; company: boolean; signature: boolean
}
type PresetKey = 'sectionTotals' | 'lines' | 'quantities' | 'unitPrices' | 'linePrices'
// The three levels are presets: each sets these five switches at once.
export const presets: Record<PriceDisplay, Pick<ProposalShow, PresetKey>> = {
  lump_sum: { sectionTotals: false, lines: true, quantities: true, unitPrices: false, linePrices: false },
  by_section: { sectionTotals: true, lines: true, quantities: true, unitPrices: false, linePrices: false },
  itemised: { sectionTotals: true, lines: true, quantities: true, unitPrices: false, linePrices: true },
}
// Exactly what a proposal showed before the switches existed, so an old snapshot (no `show`) renders as it always did.
export const showFor = (priceDisplay: PriceDisplay): ProposalShow => ({
  ...presets[priceDisplay], sectionTotalsPosition: 'top', materialColumn: false, separateLabour: false,
  split: false, labourHours: false, partNumbers: false, hardwareKit: false, alternates: 'priced',
  tax: true, inclusions: true, exclusions: true, terms: true, company: true, signature: false,
})
// The preset plus the switches saved on the proposal row (`proposals.options`). Unknown keys and wrong types are ignored.
export function resolveShow(priceDisplay: PriceDisplay, options: unknown): ProposalShow {
  const show = showFor(priceDisplay)
  show.tax = false // owner, Dec 1: no tax line unless a proposal turns its Tax line switch on
  const saved = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>
  const set = show as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(saved)) {
    if (k === 'alternates') {
      if (['hidden', 'listed', 'priced'].includes(v as string)) set[k] = v
    } else if (k === 'sectionTotalsPosition') {
      if (['top', 'bottom'].includes(v as string)) set[k] = v
    } else if (k in show && typeof v === 'boolean') {
      set[k] = v
    }
  }
  // these describe lines, so they mean nothing without them
  if (!show.lines) show.quantities = show.unitPrices = show.linePrices = show.partNumbers = show.hardwareKit = false
  return show
}

interface Extras { materialCents?: number; labourCents?: number; labourHours?: number }
export interface ProposalLine extends Extras {
  description: string; quantity?: number; unit?: string; priceCents: number | null
  unitPriceCents?: number; manufacturer?: string; partNumber?: string
}
// id = estimate_sections.id: stage 3's signing page turns ticked alternates into accepted_alternate_ids with it
export interface ProposalSection extends Extras { id: string; name: string; priceCents: number | null; lines: ProposalLine[] }
export interface ProposalSnapshot extends Extras {
  company: { name: string; address: string; phone: string; email: string };
  customer: { name: string; companyName: string; siteAddress: string; siteName?: string };   // siteName: built from Dec 1
  number: string;                    // "E-1001 v1"
  title: string; date: string;       // ISO date the link was created
  priceDisplay: PriceDisplay; scope: string; inclusions: string; exclusions: string; terms: string;
  show?: ProposalShow;               // missing on snapshots sent before the switches: read with showOf
  sections: ProposalSection[];       // base sections
  alternates: ProposalSection[];     // priced separately, or listed without prices
  subtotalCents: number | null; taxCents: number | null   // both null when the tax line is off
  totalCents: number                 // base sections only; tax included, or before tax when the tax line is off
  phases?: ProposalPhase[]           // a whole-project proposal only: then sections and alternates are empty and the sums are the phases'
  plainTotal?: true                  // set on snapshots built from Dec 1: "Total" and no alternates note even with the tax line off
}
// One phase's part of a project proposal: exactly what that phase's own proposal would show, plus its number.
export interface ProposalPhase {
  phaseNo: number; number: string; title: string; sections: ProposalSection[]; alternates: ProposalSection[]
  subtotalCents: number | null; taxCents: number | null; totalCents: number
}
// With the tax line off no tax figure is stored at all, so the total is the pre-tax one and every shown price adds up to it.
// owner, Dec 1: "Total" with or without the tax line; proposals sent before that keep "Total (before tax)" with it off.
export const totalLabel = (s: ProposalSnapshot) => (showOf(s).tax || s.plainTotal ? 'Total' : 'Total (before tax)')
// "Alternates are priced before tax." shows with the tax line, and on a snapshot sent before Dec 1 whatever it says.
export const alternatesNote = (s: ProposalSnapshot) => showOf(s).tax || !s.plainTotal

// Sell per unit, in cents with as few decimals as it takes for quantity x unit price to round to the line price
// (cable by the foot needs fractions of a cent: 1000 ft at $1,343.56 is $1.34356 a foot, not $1.34).
export function unitPriceCents(sellCents: number, quantity: number): number {
  let u = 0
  for (let f = 1; f <= 1e8; f *= 10) {
    u = Math.round((sellCents / quantity) * f) / f
    if (Math.round(u * quantity) === sellCents) break
  }
  return u
}
const unitUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 10 })
export const formatUnitPrice = (cents: number) => unitUsd.format(cents / 100)
export const showOf = (s: ProposalSnapshot): ProposalShow => s.show ?? showFor(s.priceDisplay)

// The small print under a line, a section or the totals. One function, so the web page and the PDF cannot disagree.
export function details(x: Extras & { manufacturer?: string; partNumber?: string }, opts?: { omitMaterial?: boolean }): string {
  return [
    [x.manufacturer, x.partNumber].filter(Boolean).join(' '),
    x.labourHours !== undefined && `Labor hours: ${formatHours(x.labourHours)}`,
    !opts?.omitMaterial && x.materialCents !== undefined && `Material ${formatCents(x.materialCents)}`,
    x.labourCents !== undefined && `Labor ${formatCents(x.labourCents)}`,
  ].filter(Boolean).join(' · ')
}

// Item details are read only when the proposal shows part numbers or rolls up a hardware kit.
export const needsParts = (s: Pick<ProposalShow, 'partNumbers' | 'hardwareKit'>) => s.partNumbers || s.hardwareKit
export type ProposalParts = Record<string, { manufacturer: string; part_number: string; hardware_kit?: boolean }>
// Manufacturer, part number and the Hardware kit flag live on the library item, not the estimate line. Keyed by item id.
export async function fetchProposalParts(db: SupabaseClient<Database>, versionId: string): Promise<ProposalParts> {
  const rows = await fetchAll((from, to) => db.from('estimate_lines').select('id, item:items(id, manufacturer, part_number, hardware_kit)')
    .eq('version_id', versionId).not('item_id', 'is', null).order('id').range(from, to))
  return Object.fromEntries(rows.flatMap((r) => (r.item ? [[r.item.id, r.item]] : [])))
}

// The "Site:" line under "Prepared for": the site's name (when it has one) and its address.
export const siteLine = (c: ProposalSnapshot['customer']) => [c.siteName, c.siteAddress].filter(Boolean).join(', ')

// Everything a customer can ever receive. Built field by field from sell figures only, so no cost, rate, markup,
// overhead or margin can reach it by spreading a row or a totals object; and a switched-off figure is left out
// entirely, so the public page cannot leak it.
export function buildProposalSnapshot(d: EstimateData, totals: EstimateTotals,
  p: { priceDisplay: PriceDisplay; options?: unknown; scope: string; inclusions: string; exclusions: string; terms: string },
  company: ProposalSnapshot['company'], today: string, parts: ProposalParts = {}): ProposalSnapshot {
  const show = resolveShow(p.priceDisplay, p.options)
  const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order
  const split = (on: boolean, m: Money) => ({
    ...(on && (show.split || show.materialColumn) ? { materialCents: m.materialSellCents } : {}),
    ...(on && show.split ? { labourCents: m.labourSellCents } : {}),
  })
  const hours = (m: Money) => (show.labourHours ? { labourHours: m.labourHours } : {})
  // With Hardware kit on, a section's lines from flagged items become one "Hardware kit" line (1 lot) where the first
  // of them sat, priced at their combined sell. The estimate, its Excel and the bill of materials keep every part.
  type Line = EstimateData['lines'][number]
  type LineMoney = EstimateTotals['sections'][number]['lines'][number]
  const kitLines = (lines: Line[], t: EstimateTotals['sections'][number]): { l: Pick<Line, 'description' | 'quantity' | 'unit' | 'item_id'>; lt: LineMoney }[] => {
    const rows = lines.map((l) => ({ l, lt: t.lines.find((x) => x.id === l.id)! }))
    const inKit = (l: Line) => show.hardwareKit && !!parts[l.item_id ?? '']?.hardware_kit
    const kit = rows.filter((r) => inKit(r.l))
    if (!kit.length) return rows
    const sum = (k: 'sellCents' | 'materialSellCents' | 'labourSellCents' | 'labourHours') => kit.reduce((a, r) => a + r.lt[k], 0)
    const kitRow = {
      l: { description: 'Hardware kit', quantity: 1, unit: 'lot', item_id: null },
      lt: { ...kit[0].lt, sellCents: sum('sellCents'), materialSellCents: sum('materialSellCents'), labourSellCents: sum('labourSellCents'), labourHours: sum('labourHours') },
    }
    const at = rows.findIndex((r) => inKit(r.l))
    const rest = rows.filter((r) => !inKit(r.l))
    return [...rest.slice(0, at), kitRow, ...rest.slice(at)]
  }
  // a length item line is priced and bought on its full feet (qty + runs x drop), so that is the quantity it shows;
  // an assembly (has components) is priced on its plain quantity, as in pricing.ts priceLine
  const pricedQty = (l: Line): Line => (l.measure === 'length' && !d.components.some((c) => c.line_id === l.id)
    ? { ...l, quantity: lengthFeet(l.quantity, l.run_count, l.drop_per_run) } : l)
  const section = (s: EstimateData['sections'][number]): ProposalSection => {
    const t = totals.sections.find((x) => x.id === s.id)!
    const money = !s.is_alternate || show.alternates === 'priced'   // may this section carry any price at all
    const sectionPriced = s.is_alternate ? money : show.sectionTotals
    const sep = show.separateLabour && !s.is_alternate
    const secPrice = sep ? t.materialSellCents : t.sellCents
    return {
      id: s.id,
      name: s.name,
      priceCents: sectionPriced ? secPrice : null,
      ...(sep
        ? (sectionPriced && (show.split || show.materialColumn) ? { materialCents: t.materialSellCents } : {})
        : { ...split(sectionPriced, t), ...hours(t) }),
      lines: !show.lines ? [] : kitLines(d.lines.filter((l) => l.section_id === s.id).map(pricedQty).filter((l) => l.quantity !== 0).sort(bySort), t).map(({ l, lt }) => {
        const part = show.partNumbers ? parts[l.item_id ?? ''] : undefined
        const linePriced = money && show.linePrices
        if (sep) {
          const mat = lt.materialSellCents
          const labourOnly = mat === 0 && lt.labourSellCents > 0
          return {
            description: l.description,
            ...(show.quantities && { quantity: l.quantity, unit: l.unit }),
            ...(part && { manufacturer: part.manufacturer, partNumber: part.part_number }),
            ...(money && show.unitPrices && !labourOnly && { unitPriceCents: unitPriceCents(mat, l.quantity) }),
            priceCents: linePriced && !labourOnly ? mat : null,
            ...(linePriced && (show.split || show.materialColumn) && !labourOnly ? { materialCents: mat } : {}),
          }
        }
        return {
          description: l.description,
          ...(show.quantities && { quantity: l.quantity, unit: l.unit }),
          ...(part && { manufacturer: part.manufacturer, partNumber: part.part_number }),
          ...(money && show.unitPrices && { unitPriceCents: unitPriceCents(lt.sellCents, l.quantity) }),
          priceCents: linePriced ? lt.sellCents : null,
          ...split(linePriced, lt), ...hours(lt),
        }
      }),
    }
  }
  const sections = [...d.sections].sort(bySort)
  const isExtraLabour = (s: EstimateData['sections'][number]) => !s.is_alternate && /^additional labou?r$/.test(s.name.trim().toLowerCase())   // labour: sections named before the US spelling
  const baseSections = sections
    .filter((s) => !s.is_alternate && !(show.separateLabour && isExtraLabour(s)))
    .map(section)
  if (show.separateLabour && (totals.base.labourSellCents > 0 || totals.base.labourHours > 0)) {
    const hrs = Number(totals.base.labourHours.toFixed(2))
    const lab = totals.base.labourSellCents
    baseSections.push({
      id: '__labour__',
      name: 'Labor',
      priceCents: show.sectionTotals ? lab : null,
      ...(show.labourHours && { labourHours: totals.base.labourHours }),
      lines: !show.lines ? [] : [{
        description: 'Total Labor',
        ...(show.quantities && { quantity: hrs, unit: 'hr' }),
        ...(show.unitPrices && hrs > 0 && { unitPriceCents: unitPriceCents(lab, hrs) }),   // the shown hours, so hrs x unit = lab
        priceCents: show.linePrices ? lab : null,
        ...(show.labourHours && { labourHours: totals.base.labourHours }),
      }],
    })
  }
  const site = d.estimate.property
  return {
    company: show.company ? company : { name: '', address: '', phone: '', email: '' },
    customer: {
      name: d.estimate.customer?.name ?? '',
      companyName: d.estimate.customer?.company_name ?? '',
      siteAddress: site ? [site.street1, site.street2, site.city, site.province, site.postal_code].filter(Boolean).join(', ') : '',
      // a site named only by its street is already named by the address
      siteName: site && site.name.trim().toLowerCase() !== site.street1.trim().toLowerCase() ? site.name.trim() : '',
    },
    number: `E-${d.estimate.estimate_number} v${d.version.version_no}`,
    title: d.estimate.title,
    date: today,
    priceDisplay: p.priceDisplay, show, plainTotal: true, scope: p.scope,
    inclusions: show.inclusions ? p.inclusions : '', exclusions: show.exclusions ? p.exclusions : '', terms: show.terms ? p.terms : '',
    sections: baseSections,
    alternates: show.alternates === 'hidden' ? [] : sections.filter((s) => s.is_alternate).map(section),
    // A sendable version is unlocked and so has no accepted alternates: base is what is taxed (see the brief).
    subtotalCents: show.tax ? totals.base.sellCents : null, taxCents: show.tax ? totals.taxCents : null,
    totalCents: show.tax ? totals.totalCents : totals.base.sellCents,
    ...(show.split ? { materialCents: totals.base.materialSellCents, labourCents: totals.base.labourSellCents } : {}),
    ...hours(totals.base),
  }
}

// A whole-project proposal: each phase drawn by buildProposalSnapshot, copied field by field (never spread), and summed.
export function buildProjectProposalSnapshot(project: EstimateData, phases: { data: EstimateData; totals: EstimateTotals; parts?: ProposalParts }[],
  p: { priceDisplay: PriceDisplay; options?: unknown; scope: string; inclusions: string; exclusions: string; terms: string },
  company: ProposalSnapshot['company'], today: string): ProposalSnapshot {
  const own = [...phases].sort((a, b) => (a.data.estimate.phase_no ?? 0) - (b.data.estimate.phase_no ?? 0))
    .map((x) => ({ phaseNo: x.data.estimate.phase_no ?? 0, s: buildProposalSnapshot(x.data, x.totals, p, company, today, x.parts) }))
  const parts: ProposalPhase[] = own.map(({ phaseNo, s }) => ({
    phaseNo, number: s.number, title: s.title, sections: s.sections, alternates: s.alternates,
    subtotalCents: s.subtotalCents, taxCents: s.taxCents, totalCents: s.totalCents,
  }))
  const sum = (k: keyof Extras) => (own.some((x) => x.s[k] !== undefined) ? { [k]: own.reduce((t, x) => t + (x.s[k] ?? 0), 0) } : {})
  // the project's own header, customer and wording, the way a single proposal words them (a project has no lines)
  const none = sumMoney([])
  const shell = buildProposalSnapshot({ ...project, sections: [], lines: [], components: [] },
    { sections: [], base: none, selected: none, taxCents: 0, totalCents: 0, warnings: { missingRate: 0, zeroCost: 0 } }, p, company, today)
  return {
    company: shell.company, customer: shell.customer, number: shell.number, title: shell.title, date: shell.date,
    priceDisplay: shell.priceDisplay, show: shell.show, plainTotal: true, scope: shell.scope, inclusions: shell.inclusions, exclusions: shell.exclusions, terms: shell.terms,
    sections: [], alternates: [],
    subtotalCents: shell.show!.tax ? parts.reduce((t, x) => t + (x.subtotalCents ?? 0), 0) : null,
    taxCents: shell.show!.tax ? parts.reduce((t, x) => t + (x.taxCents ?? 0), 0) : null,
    totalCents: parts.reduce((t, x) => t + x.totalCents, 0),
    ...sum('materialCents'), ...sum('labourCents'), ...sum('labourHours'),
    phases: parts,
  }
}
