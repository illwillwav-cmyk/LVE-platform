import { describe, expect, it } from 'vitest'
import { toPricingInput, type EstimateData } from './estimate-data'
import { example, line } from './estimate-fixture'
import { buildJobberQuotePayload, jobberShow } from './jobber/quote'
import { priceEstimate } from './pricing'
import { buildProposalSnapshot } from './proposal'

const company = { name: 'Co', address: '', phone: '', email: '' }
const wording = { scope: '', inclusions: '', exclusions: '', terms: '' }
const snap = (d: EstimateData) => {
  const { sections, settings } = toPricingInput(d)
  const totals = priceEstimate(sections, settings)
  return { totals, s: buildProposalSnapshot(d, totals, { priceDisplay: 'itemised', options: jobberShow({}), ...wording }, company, '2026-12-19') }
}
const jobberCents = (d: EstimateData) => {
  const { totals, s } = snap(d)
  const items = buildJobberQuotePayload(s, 'c', null).lineItems.filter((l) => !l.textOnly)
  return { lve: totals.base.sellCents, jobber: items.reduce((a, l) => a + Math.round(l.quantity * l.unitPrice * 100), 0), items, s }
}

describe('proposal and Jobber quote add up to the LVE price', () => {
  it('pricing-0: a length line with Qty 0 priced only by runs x drop is on the proposal and the Jobber quote', () => {
    const d: EstimateData = { ...example, lines: example.lines.map((l) => (l.id === 'l2' ? { ...l, quantity: 0, run_count: 24, drop_per_run: 150 } : l)) }
    const { lve, jobber, s } = jobberCents(d)
    expect(s.sections[0].lines.map((l) => l.quantity)).toContain(3600)
    expect(jobber).toBe(lve)
  })
  it('pricing-0: a length line shows its priced feet (qty + runs x drop) with the matching unit price', () => {
    const { s } = snap(example)
    const cable = s.sections[0].lines.find((l) => l.unit === 'ft' || l.quantity === 1300)!
    expect(cable.quantity).toBe(1300)
    expect(Math.round(cable.unitPriceCents! * 1300)).toBe(cable.priceCents)
  })
  it('pricing-2 / api-0: Labor quantity x unit price is the labor sell, with fractional hours', () => {
    // 17 cameras at 0.25 h and difficulty 1.15: 4.8875 h on top of the example's labor
    const d: EstimateData = {
      ...example,
      lines: [...example.lines, line({ id: 'l9', section_id: 's1', sort_order: 9, quantity: 17, unit_cost_cents: 10000, labour_hours_per_unit: 0.25, labour_difficulty: 1.15 })],
    }
    const { lve, jobber, items } = jobberCents(d)
    const labor = items.find((l) => l.name === 'Labor')!
    const { totals } = snap(d)
    expect(Math.round(labor.quantity * labor.unitPrice * 100)).toBe(totals.base.labourSellCents)
    expect(jobber).toBe(lve)
  })
})
