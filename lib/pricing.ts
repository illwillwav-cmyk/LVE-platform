// The only place cost, sell, tax and margin are calculated. No imports, no I/O.
export interface EstimateSettings {
  materialMarkupBp: number; labourMarkupBp: number; overheadBp: number;
  taxBp: number; taxLabour: boolean;
  cableWasteBp: number;      // default waste for length lines
  materialWasteBp: number;   // default waste for every other line
  labourDifficulty: number;  // multiplies labour hours; 1 = normal
  defaultLabourClassId: string | null;
  labourRatesCents: Record<string, number>;       // labour class id → cost rate, cents per hour
}
export interface ComponentInput {
  quantityPer: number; unitCostCents: number; labourHoursPerUnit: number; labourClassId: string | null
  labourAsMaterial?: boolean                       // device type Programming/labour: labour priced as material
}
export interface LineInput {
  id: string; measure: 'count' | 'length'; quantity: number;
  runCount: number | null; dropPerRun: number | null; wasteBp: number | null;
  unitCostCents: number; labourHoursPerUnit: number; labourClassId: string | null;
  labourRateCents: number | null; materialMarkupBp: number | null; labourMarkupBp: number | null;
  labourDifficulty: number | null;                 // null = the estimate's
  components: ComponentInput[];                    // empty for an item line
  labourAsMaterial?: boolean;                      // device type Programming/labour (read only on an item line)
}
export interface SectionInput { id: string; isAlternate: boolean; alternateAccepted: boolean; lines: LineInput[] }
export interface Money {
  materialCostCents: number; labourCostCents: number; labourHours: number; overheadCents: number;
  materialSellCents: number; labourSellCents: number;
  costCents: number;        // material + labour, before overhead
  sellCents: number;        // before tax
  marginBp: number | null;  // net margin: (sell − cost − overhead) ÷ sell; null when sell is 0
  grossMarginBp: number | null;  // (sell − cost) ÷ sell, before overhead; null when sell is 0
}
export interface LineTotals extends Money { id: string; materialQty: number; labourQty: number; missingRate: boolean; zeroCost: boolean }
export interface SectionTotals extends Money { id: string; isAlternate: boolean; lines: LineTotals[] }
export interface EstimateTotals {
  sections: SectionTotals[];   // all sections, input order
  base: Money;                 // non-alternate sections
  selected: Money;             // base + alternates with alternateAccepted
  taxCents: number; totalCents: number;            // tax and total of `selected`
  warnings: { missingRate: number; zeroCost: number };   // line counts across all sections
}

export function roundCents(x: number): number {
  return Math.sign(x) * Math.round(Number(Math.abs(x).toFixed(6)))
}

const round4 = (x: number) => Math.round(Number((x * 1e4).toFixed(6))) / 1e4

export function marginBp(sellCents: number, loadedCostCents: number): number | null {
  return sellCents === 0 ? null : roundCents(((sellCents - loadedCostCents) * 10000) / sellCents)
}

// Markup applies to cost + overhead, and margin is (sell − cost − overhead) ÷ sell, so this is exact
// for LVE's margin whatever the overhead.
export function markupForMarginBp(targetMarginBp: number): number | null {
  if (!Number.isFinite(targetMarginBp) || targetMarginBp < 0 || targetMarginBp >= 10000) return null
  return Math.round((targetMarginBp * 10000) / (10000 - targetMarginBp))
}

export function assemblyUnit(components: ComponentInput[]): { unitCostCents: number; labourHoursPerUnit: number } {
  return {
    unitCostCents: components.reduce((a, c) => a + c.quantityPer * c.unitCostCents, 0),
    labourHoursPerUnit: components.reduce((a, c) => a + c.quantityPer * c.labourHoursPerUnit, 0),
  }
}

// A length line's feet: the run plus every drop. Pricing, checks and Save as assembly all read it from here.
export const lengthFeet = (quantity: number, runCount: number | null, dropPerRun: number | null) =>
  quantity + (runCount ?? 0) * (dropPerRun ?? 0)

export function priceLine(line: LineInput, s: EstimateSettings): LineTotals {
  let missingRate = false
  const rate = (classId: string | null, hours: number): number => {
    const r = line.labourRateCents ?? s.labourRatesCents[(classId ?? s.defaultLabourClassId) ?? '']
    if (r === undefined) { if (hours !== 0) missingRate = true; return 0 }
    return r
  }

  // Waste buys extra material only; difficulty stretches labour only.
  const waste = line.wasteBp ?? (line.measure === 'length' ? s.cableWasteBp : s.materialWasteBp)
  const d = line.labourDifficulty ?? s.labourDifficulty
  let materialQty: number, labourQty = line.quantity
  let materialCostCents: number, labourHours: number, labourCostCents: number
  if (line.components.length > 0) {
    const u = assemblyUnit(line.components)
    materialQty = round4((line.quantity * (10000 + waste)) / 10000)
    materialCostCents = roundCents(materialQty * u.unitCostCents)
    labourHours = line.quantity * u.labourHoursPerUnit * d
    labourCostCents = roundCents(line.quantity * d * line.components.reduce(
      (a, c) => a + c.quantityPer * c.labourHoursPerUnit * rate(c.labourClassId, c.labourHoursPerUnit), 0))
  } else {
    if (line.measure === 'length') labourQty = lengthFeet(line.quantity, line.runCount, line.dropPerRun)
    materialQty = round4((labourQty * (10000 + waste)) / 10000)
    materialCostCents = roundCents(materialQty * line.unitCostCents)
    labourHours = labourQty * line.labourHoursPerUnit * d
    labourCostCents = roundCents(labourHours * rate(line.labourClassId, labourHours))
  }

  const matOverhead = roundCents((materialCostCents * s.overheadBp) / 10000)
  const labOverhead = roundCents((labourCostCents * s.overheadBp) / 10000)
  const materialSellCents = roundCents(((materialCostCents + matOverhead) * (10000 + (line.materialMarkupBp ?? s.materialMarkupBp))) / 10000)
  const labourSellCents = roundCents(((labourCostCents + labOverhead) * (10000 + (line.labourMarkupBp ?? s.labourMarkupBp))) / 10000)
  const costCents = materialCostCents + labourCostCents
  const overheadCents = matOverhead + labOverhead
  const sellCents = materialSellCents + labourSellCents
  return {
    id: line.id, materialQty, labourQty, missingRate,
    zeroCost: line.quantity !== 0 && costCents === 0,
    materialCostCents, labourCostCents, labourHours: round4(labourHours), overheadCents,
    materialSellCents, labourSellCents, costCents, sellCents,
    marginBp: marginBp(sellCents, costCents + overheadCents), grossMarginBp: marginBp(sellCents, costCents),
  }
}

// The material figures of a line's Programming/labour part: what job_budget takes off a supervisor's material. An item
// line counts when it is flagged; an assembly line counts its flagged components. Priced by priceLine, never apart.
export function labourAsMaterialMoney(line: LineInput, s: EstimateSettings): { materialCostCents: number; materialSellCents: number } {
  const flagged = line.components.filter((c) => c.labourAsMaterial)
  const part = line.components.length === 0 ? (line.labourAsMaterial ? line : null)
    : flagged.length > 0 ? { ...line, components: flagged, labourHoursPerUnit: 0 } : null
  if (!part) return { materialCostCents: 0, materialSellCents: 0 }
  const { materialCostCents, materialSellCents } = priceLine(part, s)
  return { materialCostCents, materialSellCents }
}

export function sumMoney(parts: Money[]): Money {
  const t = (k: keyof Money) => parts.reduce((a, p) => a + (p[k] as number), 0)
  const costCents = t('costCents'), overheadCents = t('overheadCents'), sellCents = t('sellCents')
  return {
    materialCostCents: t('materialCostCents'), labourCostCents: t('labourCostCents'),
    labourHours: round4(t('labourHours')), overheadCents,
    materialSellCents: t('materialSellCents'), labourSellCents: t('labourSellCents'),
    costCents, sellCents, marginBp: marginBp(sellCents, costCents + overheadCents), grossMarginBp: marginBp(sellCents, costCents),
  }
}

export function priceEstimate(sections: SectionInput[], s: EstimateSettings): EstimateTotals {
  const priced = sections.map((sec): SectionTotals => {
    const lines = sec.lines.map((l) => priceLine(l, s))
    return { id: sec.id, isAlternate: sec.isAlternate, lines, ...sumMoney(lines) }
  })
  const base = sumMoney(priced.filter((_, i) => !sections[i].isAlternate))
  const selected = sumMoney(priced.filter((_, i) => !sections[i].isAlternate || sections[i].alternateAccepted))
  const taxCents = roundCents(((selected.materialSellCents + (s.taxLabour ? selected.labourSellCents : 0)) * s.taxBp) / 10000)
  const all = priced.flatMap((p) => p.lines)
  return {
    sections: priced, base, selected, taxCents, totalCents: selected.sellCents + taxCents,
    warnings: { missingRate: all.filter((l) => l.missingRate).length, zeroCost: all.filter((l) => l.zeroCost).length },
  }
}
