import { describe, expect, it } from 'vitest'
import {
  assemblyUnit, labourAsMaterialMoney, marginBp, markupForMarginBp, priceEstimate, priceLine, roundCents,
  type EstimateSettings, type LineInput, type SectionInput,
} from './pricing'

const s: EstimateSettings = {
  materialMarkupBp: 3000, labourMarkupBp: 5000, overheadBp: 1000, taxBp: 825, taxLabour: false, cableWasteBp: 1000,
  materialWasteBp: 0, labourDifficulty: 1,
  defaultLabourClassId: 'tech', labourRatesCents: { tech: 4500, lead: 6000 },
}
const base: LineInput = {
  id: 'x', measure: 'count', quantity: 0, runCount: null, dropPerRun: null, wasteBp: null,
  unitCostCents: 0, labourHoursPerUnit: 0, labourClassId: null, labourRateCents: null,
  materialMarkupBp: null, labourMarkupBp: null, labourDifficulty: null, components: [],
}
const A: LineInput = { ...base, id: 'A', quantity: 12, unitCostCents: 18950, labourHoursPerUnit: 1.5 }
const B: LineInput = {
  ...base, id: 'B', measure: 'length', quantity: 1000, runCount: 20, dropPerRun: 15,
  unitCostCents: 18.5, labourHoursPerUnit: 0.01, labourClassId: 'tech',
}
const C: LineInput = {
  ...base, id: 'C', quantity: 4,
  components: [
    { quantityPer: 1, unitCostCents: 18950, labourHoursPerUnit: 1.5, labourClassId: null },
    { quantityPer: 1, unitCostCents: 425, labourHoursPerUnit: 0.25, labourClassId: null },
    { quantityPer: 15, unitCostCents: 18.5, labourHoursPerUnit: 0.01, labourClassId: 'lead' },
  ],
}
const S1: SectionInput = { id: 'S1', isAlternate: false, alternateAccepted: false, lines: [A, B] }
const S2: SectionInput = { id: 'S2', isAlternate: true, alternateAccepted: false, lines: [C] }

describe('pricing', () => {
  it('rounds half away from zero and ignores float noise', () => {
    expect(roundCents(90.5)).toBe(91); expect(roundCents(-90.5)).toBe(-91)
    expect(roundCents(1.005 * 100)).toBe(101); expect(roundCents(5 * 18.1)).toBe(91)
  })
  it('converts markup to margin', () => { expect(marginBp(12500, 10000)).toBe(2000); expect(marginBp(0, 0)).toBeNull() })
  it('prices a count line', () => expect(priceLine(A, s)).toMatchObject({
    materialCostCents: 227400, labourHours: 18, labourCostCents: 81000, overheadCents: 30840,
    materialSellCents: 325182, labourSellCents: 133650, costCents: 308400, sellCents: 458832, marginBp: 2606,
    missingRate: false, zeroCost: false }))
  it('adds drops then waste on a length line; labour skips the waste', () => expect(priceLine(B, s)).toMatchObject({
    labourQty: 1300, materialQty: 1430, materialCostCents: 26455, labourHours: 13, labourCostCents: 58500,
    overheadCents: 8496, materialSellCents: 37831, labourSellCents: 96525, sellCents: 134356, marginBp: 3045 }))
  it('rolls an assembly up from its components, each at its own labour class', () => {
    expect(assemblyUnit(C.components)).toEqual({ unitCostCents: 19652.5, labourHoursPerUnit: 1.9 })
    expect(priceLine(C, s)).toMatchObject({ materialCostCents: 78610, labourHours: 7.6, labourCostCents: 35100,
      overheadCents: 11371, materialSellCents: 112412, labourSellCents: 57915, sellCents: 170327 })
  })
  it('honours per-line overrides', () => {
    expect(priceLine({ ...A, materialMarkupBp: 2000, labourRateCents: 5000 }, s))
      .toMatchObject({ labourCostCents: 90000, labourSellCents: 148500, materialSellCents: 300168 })
    expect(priceLine({ ...A, labourMarkupBp: 2000 }, s).labourSellCents).toBe(106920)
    expect(priceLine({ ...B, wasteBp: 0 }, s)).toMatchObject({ materialQty: 1300, materialCostCents: 24050 })
    expect(priceLine({ ...C, labourRateCents: 5000 }, s).labourCostCents).toBe(38000)
  })
  it('applies the bid-wide material waste to a count line; labour skips the waste', () =>
    expect(priceLine(A, { ...s, materialWasteBp: 500 })).toMatchObject({
      materialQty: 12.6, labourQty: 12, materialCostCents: 238770, labourHours: 18, labourCostCents: 81000 }))
  it('applies the bid-wide material waste to an assembly line; labour skips the waste', () =>
    expect(priceLine(C, { ...s, materialWasteBp: 500 })).toMatchObject({
      materialQty: 4.2, labourQty: 4, materialCostCents: 82541, labourHours: 7.6, labourCostCents: 35100 }))
  it('keeps cable waste for length lines and material waste for the rest', () => {
    expect(priceLine(B, { ...s, materialWasteBp: 500 }).materialQty).toBe(1430)
    expect(priceLine(A, { ...s, cableWasteBp: 5000 }).materialQty).toBe(12)
  })
  it('lets a per-line waste beat both bid defaults', () => {
    const w = { ...s, materialWasteBp: 500 }
    expect(priceLine({ ...A, wasteBp: 2000 }, w)).toMatchObject({ materialQty: 14.4, materialCostCents: 272880 })
    expect(priceLine({ ...A, wasteBp: 0 }, w).materialQty).toBe(12)
    expect(priceLine({ ...B, wasteBp: 2000 }, w).materialQty).toBe(1560)
    expect(priceLine({ ...C, wasteBp: 2000 }, w)).toMatchObject({ materialQty: 4.8, materialCostCents: 94332 })
  })
  it('multiplies labour hours and cost by the bid difficulty, never material', () => {
    const d = { ...s, labourDifficulty: 1.25 }
    expect(priceLine(A, d)).toMatchObject({ materialCostCents: 227400, labourHours: 22.5, labourCostCents: 101250 })
    expect(priceLine(B, d)).toMatchObject({ materialCostCents: 26455, labourHours: 16.25, labourCostCents: 73125 })
    expect(priceLine(C, d)).toMatchObject({ materialCostCents: 78610, labourHours: 9.5, labourCostCents: 43875 })
  })
  it('lets a per-line difficulty beat the bid difficulty', () => {
    const d = { ...s, labourDifficulty: 1.25 }
    expect(priceLine({ ...A, labourDifficulty: 2 }, d)).toMatchObject({ labourHours: 36, labourCostCents: 162000 })
    expect(priceLine({ ...A, labourDifficulty: 1 }, d)).toMatchObject({ labourHours: 18, labourCostCents: 81000 })
    expect(priceLine({ ...C, labourDifficulty: 2 }, d)).toMatchObject({ labourHours: 15.2, labourCostCents: 70200 })
  })
  it('changes nothing at waste 0 and difficulty 1', () => {
    for (const l of [A, B, C]) expect(priceLine({ ...l, labourDifficulty: 1 }, s)).toEqual(priceLine(l, s))
    for (const l of [A, C]) expect(priceLine({ ...l, wasteBp: 0 }, { ...s, materialWasteBp: 500 })).toEqual(priceLine(l, s))
  })
  it('totals base sections, keeps alternates out, taxes material only', () => {
    const t = priceEstimate([S1, S2], s)
    expect(t.base).toMatchObject({ materialCostCents: 253855, labourCostCents: 139500, labourHours: 31,
      overheadCents: 39336, materialSellCents: 363013, labourSellCents: 230175, costCents: 393355, sellCents: 593188, marginBp: 2706 })
    expect(t.selected.sellCents).toBe(593188); expect(t.taxCents).toBe(29949); expect(t.totalCents).toBe(623137)
    expect(t.sections[1]).toMatchObject({ isAlternate: true, sellCents: 170327 })
  })
  it('taxes labour when switched on', () => {
    const t = priceEstimate([S1, S2], { ...s, taxLabour: true }); expect(t.taxCents).toBe(48938); expect(t.totalCents).toBe(642126)
  })
  it('includes an accepted alternate in selected, tax and total', () => {
    const t = priceEstimate([S1, { ...S2, alternateAccepted: true }], s)
    expect(t.selected.sellCents).toBe(763515); expect(t.taxCents).toBe(39223); expect(t.totalCents).toBe(802738)
    expect(t.base.sellCents).toBe(593188)
  })
  it('prices a deduct line negative', () => expect(priceLine({ ...A, quantity: -2 }, s))
    .toMatchObject({ materialCostCents: -37900, labourCostCents: -13500 }))
  it('gives zeros and a null margin for quantity 0', () => expect(priceLine({ ...A, quantity: 0 }, s))
    .toMatchObject({ sellCents: 0, marginBp: null, grossMarginBp: null, zeroCost: false }))
  it('gives gross margin before overhead and net margin after it', () => {
    // A: sell 458,832, cost 308,400, overhead 30,840
    expect(priceLine(A, s)).toMatchObject({ grossMarginBp: 3279, marginBp: 2606 })
    const t = priceEstimate([S1], s)
    expect(t.selected.grossMarginBp).toBe(marginBp(t.selected.sellCents, t.selected.costCents))
    expect(t.sections[0].grossMarginBp).toBe(t.selected.grossMarginBp)
  })
  it('gives gross = net when overhead is 0', () => {
    const l = priceLine(A, { ...s, overheadBp: 0 })
    expect(l.overheadCents).toBe(0); expect(l.grossMarginBp).toBe(l.marginBp)
    const t = priceEstimate([S1, S2], { ...s, overheadBp: 0 })
    expect(t.selected.grossMarginBp).toBe(t.selected.marginBp)
  })
  it('flags a labour class with no rate instead of pricing it silently', () => {
    const l = priceLine({ ...A, labourClassId: 'ghost' }, s)
    expect(l.labourCostCents).toBe(0); expect(l.missingRate).toBe(true)
    expect(priceLine(A, { ...s, defaultLabourClassId: null })).toMatchObject({ labourCostCents: 0, missingRate: true })
  })
  it('flags a line with quantity but no cost at all', () =>
    expect(priceLine({ ...A, unitCostCents: 0, labourHoursPerUnit: 0 }, s).zeroCost).toBe(true))
  it('counts flagged lines in the estimate warnings', () => {
    const bad = { ...A, id: 'bad', unitCostCents: 0, labourHoursPerUnit: 0 }
    expect(priceEstimate([{ ...S1, lines: [A, bad] }], s).warnings).toEqual({ missingRate: 0, zeroCost: 1 })
  })
})

// Programming/labour priced as material: the dollars job_budget subtracts for a supervisor (Review Focus 1)
describe('labourAsMaterialMoney', () => {
  const t = { ...s, overheadBp: 0 }
  it('gives nothing for an unflagged line', () =>
    expect(labourAsMaterialMoney({ ...base, quantity: 2, unitCostCents: 15000 }, t)).toEqual({ materialCostCents: 0, materialSellCents: 0 }))
  it("gives a flagged item line's material figures", () =>
    expect(labourAsMaterialMoney({ ...base, quantity: 2, unitCostCents: 15000, labourAsMaterial: true }, t))
      .toEqual({ materialCostCents: 30000, materialSellCents: 39000 }))
  it('gives only the flagged components of an assembly, times the quantity, with the waste priceLine applies', () => {
    const asm: LineInput = { ...base, quantity: 3, components: [
      { quantityPer: 1, unitCostCents: 5000, labourHoursPerUnit: 2, labourClassId: null, labourAsMaterial: true },
      { quantityPer: 1, unitCostCents: 18950, labourHoursPerUnit: 1.5, labourClassId: null },
    ] }
    expect(labourAsMaterialMoney(asm, t)).toEqual({ materialCostCents: 15000, materialSellCents: 19500 })
    expect(labourAsMaterialMoney(asm, { ...t, materialWasteBp: 1000 }).materialCostCents).toBe(16500)
    expect(labourAsMaterialMoney({ ...asm, components: asm.components.slice(1) }, t)).toEqual({ materialCostCents: 0, materialSellCents: 0 })
  })
})

describe('markupForMarginBp', () => {
  it('converts target margin to markup and rejects out-of-range values', () => {
    expect(markupForMarginBp(2000)).toBe(2500)
    expect(markupForMarginBp(0)).toBe(0)
    expect(markupForMarginBp(5000)).toBe(10000)
    expect(markupForMarginBp(10000)).toBeNull()
    expect(markupForMarginBp(-1)).toBeNull()
  })

  it('round-trips through marginBp within 1 bp across 0..9900', () => {
    for (let m = 0; m <= 9900; m += 7) {
      const mk = markupForMarginBp(m)
      expect(mk).not.toBeNull()
      expect(Math.abs(marginBp(10000 + mk!, 10000)! - m)).toBeLessThanOrEqual(1)
    }
  })

  it('hits the target margin on a material line even with overhead', () => {
    const line: LineInput = { ...base, quantity: 100, unitCostCents: 1000 }
    const res = priceLine(line, { ...s, overheadBp: 1000, materialMarkupBp: markupForMarginBp(2000)! })
    expect(res.marginBp).toBe(2000)
  })
})
