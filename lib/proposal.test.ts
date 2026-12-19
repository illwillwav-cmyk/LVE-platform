import { describe, expect, it } from 'vitest'
import { toPricingInput, type EstimateData } from './estimate-data'
import { example, line } from './estimate-fixture'
import { priceEstimate } from './pricing'
import { buildProjectProposalSnapshot, buildProposalSnapshot, details, formatUnitPrice, resolveShow, showFor, showOf, totalLabel, unitPriceCents, type PriceDisplay, type ProposalShow } from './proposal'

// Task 3's worked example: S1 "CCTV" = lines A, B; S2 "Extra cameras" alternate = C.
const d: EstimateData = {
  ...example,
  sections: example.sections.map((s) => ({ ...s, name: s.id === 's1' ? 'CCTV' : 'Extra cameras' })),
  // a zero-quantity line is left out
  lines: [...example.lines, line({ id: 'l0', section_id: 's1', sort_order: 3, quantity: 0, description: 'Spare' })],
}
const company = { name: 'Co', address: '1 Main St', phone: '555', email: 'office@example.test' }
const wording = { scope: 'Scope text', inclusions: 'Included text', exclusions: 'Excluded text', terms: 'Terms text' }
const parts = { i1: { manufacturer: 'Axis', part_number: 'P3265' } }
const build = (priceDisplay: PriceDisplay, options: Partial<ProposalShow> = {}) => {
  const { sections, settings } = toPricingInput(d)
  return buildProposalSnapshot(d, priceEstimate(sections, settings), { priceDisplay, options: { tax: true, ...options }, ...wording }, company, '2026-11-13', parts)
}
// every way a figure can be switched on, alone and all together
const every: Partial<ProposalShow>[] = [
  {}, { unitPrices: true }, { split: true }, { labourHours: true }, { partNumbers: true }, { signature: true },
  { alternates: 'listed' }, { alternates: 'hidden' }, { tax: false }, { lines: false }, { company: false },
  { sectionTotals: true, linePrices: true, unitPrices: true, split: true, partNumbers: true, signature: true },
]

describe('proposal snapshot', () => {
  it('lump sum shows scope and quantities but only one price', () => {
    const s = build('lump_sum'); expect(s.sections[0].priceCents).toBeNull()
    expect(s.sections[0].lines.map((l) => [l.quantity, l.priceCents])).toEqual([[12, null], [1300, null]])   // the cable's priced feet: 1000 + 20 runs x 15 ft
    expect([s.subtotalCents, s.taxCents, s.totalCents]).toEqual([593188, 29949, 623137])
  })
  it('by section prices sections, not lines', () => {
    const s = build('by_section'); expect(s.sections[0].priceCents).toBe(593188); expect(s.sections[0].lines[0].priceCents).toBeNull()
  })
  it('itemised prices every line at its sell', () =>
    expect(build('itemised').sections[0].lines.map((l) => l.priceCents)).toEqual([458832, 134356]))
  it('always prices alternates separately and keeps them out of the total', () => {
    const s = build('lump_sum'); expect(s.alternates[0]).toMatchObject({ id: 's2', name: 'Extra cameras', priceCents: 170327 })
    expect(s.alternates[0].lines[0].priceCents).toBeNull(); expect(s.totalCents).toBe(623137)
    expect(build('itemised').alternates[0].lines[0].priceCents).toBe(170327)
  })
  it('never contains cost data, at any display level', () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) {
      const json = JSON.stringify({ ...build(level), show: undefined }) // the switch names are not data
      expect(json).not.toMatch(/cost|margin|markup|overhead|hours|rate|waste|difficulty/i)
      for (const secret of [227400, 18950, 308400, 393355, 4500, 2606]) expect(json).not.toContain(String(secret))
    }
  })
  it('never contains cost data, whatever is switched on', () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) for (const options of every) {
      const s = build(level, options)
      const json = JSON.stringify({ ...s, show: undefined })
      expect(json).not.toMatch(/cost|margin|markup|overhead|rate|waste|difficulty/i)
      if (!options.labourHours) expect(json).not.toMatch(/hours/i)
      // costs, the labour cost rate and the margin of the worked example
      for (const secret of [227400, 18950, 308400, 393355, 4500, 2606]) expect(json).not.toContain(String(secret))
      expect(s.show).toEqual(resolveShow(level, { tax: true, ...options }))
    }
  })
  // One test per switch: on puts the figure in the stored JSON, off leaves it out entirely.
  it('section totals', () => {
    expect(build('lump_sum', { sectionTotals: true }).sections[0].priceCents).toBe(593188)
    expect(build('itemised', { sectionTotals: false }).sections[0].priceCents).toBeNull()
  })
  it('line items: off stores no lines at all, and nothing that describes a line', () => {
    const s = build('itemised', { lines: false, unitPrices: true, partNumbers: true })
    expect([...s.sections, ...s.alternates].flatMap((x) => x.lines)).toEqual([])
    expect(s.show).toMatchObject({ lines: false, quantities: false, unitPrices: false, linePrices: false, partNumbers: false })
    expect(s.sections[0].priceCents).toBe(593188)
  })
  it('quantities', () => {
    expect(JSON.stringify(build('itemised', { quantities: false }))).not.toMatch(/"quantity"|"unit"/)
    expect(build('itemised').sections[0].lines[0]).toMatchObject({ quantity: 12, unit: 'ea' })
  })
  it('unit prices: the sell per unit, only when switched on', () => {
    expect(build('lump_sum', { unitPrices: true }).sections[0].lines.map((l) => [l.unitPriceCents, l.priceCents])).toEqual([[38236, null], [103.351, null]])
    expect(JSON.stringify(build('itemised'))).not.toContain('unitPriceCents')
  })
  it('line prices', () => {
    expect(build('lump_sum', { linePrices: true }).sections[0].lines.map((l) => l.priceCents)).toEqual([458832, 134356])
    expect(build('itemised', { linePrices: false }).sections[0].lines.map((l) => l.priceCents)).toEqual([null, null])
  })
  it('labour and material as two sell amounts, only beside a price that is shown', () => {
    const s = build('by_section', { split: true })
    expect(s.materialCents! + s.labourCents!).toBe(s.subtotalCents)
    expect(s.sections[0].materialCents! + s.sections[0].labourCents!).toBe(593188)
    expect(s.sections[0].lines[0]).not.toHaveProperty('materialCents') // line prices are off
    const l = build('itemised', { split: true }).sections[0].lines[0]
    expect(l.materialCents! + l.labourCents!).toBe(458832)
    expect(build('lump_sum', { split: true }).sections[0]).not.toHaveProperty('labourCents') // section totals are off
    expect(JSON.stringify(build('itemised'))).not.toMatch(/materialCents|labourCents/)
  })
  it('labour hours: quantities of time, no money', () => {
    const s = build('lump_sum', { labourHours: true })
    expect([s.sections[0].lines[0].labourHours, s.sections[0].labourHours, s.labourHours]).toEqual([18, 31, 31])
    expect(JSON.stringify(build('lump_sum'))).not.toMatch(/"labourHours":\d/)
  })
  it('manufacturer and part number, for lines that came from a library item', () => {
    const withItem: EstimateData = { ...d, lines: d.lines.map((l) => (l.id === 'l1' ? { ...l, item_id: 'i1' } : l)) }
    const { sections, settings } = toPricingInput(withItem)
    const snap = (options: Partial<ProposalShow>) =>
      buildProposalSnapshot(withItem, priceEstimate(sections, settings), { priceDisplay: 'lump_sum', options, ...wording }, company, '2026-11-13', parts)
    expect(snap({ partNumbers: true }).sections[0].lines.map((l) => [l.manufacturer, l.partNumber])).toEqual([['Axis', 'P3265'], [undefined, undefined]])
    expect(JSON.stringify(snap({}))).not.toMatch(/Axis|P3265/)
  })
  it('hardware kit: flagged lines in a section become one Hardware kit line, priced at their total', () => {
    const kitParts = { i1: { manufacturer: 'Axis', part_number: 'P3265', hardware_kit: true }, i2: { manufacturer: 'HES', part_number: '9600', hardware_kit: true } }
    const withItems = (flag: string[]): EstimateData => ({ ...d, lines: d.lines.map((l) => (l.id === 'l1' ? { ...l, item_id: flag[0] } : l.id === 'l2' ? { ...l, item_id: flag[1] } : l)) })
    const snap = (x: EstimateData, options: Partial<ProposalShow>) => {
      const { sections, settings } = toPricingInput(x)
      return buildProposalSnapshot(x, priceEstimate(sections, settings), { priceDisplay: 'itemised', options, ...wording }, company, '2026-11-13', kitParts)
    }
    const off = snap(withItems(['i1', 'i2']), {})
    const all = snap(withItems(['i1', 'i2']), { hardwareKit: true })
    expect(all.sections[0].lines).toEqual([{ description: 'Hardware kit', quantity: 1, unit: 'lot', priceCents: off.sections[0].lines.reduce((a, l) => a + (l.priceCents ?? 0), 0) }])
    expect(all.sections[0].priceCents).toBe(off.sections[0].priceCents)
    expect(all.totalCents).toBe(off.totalCents)
    // only the second line flagged: the kit line takes its place, the first stays as it was
    const one = snap(withItems(['x', 'i2']), { hardwareKit: true })
    expect(one.sections[0].lines.map((l) => l.description)).toEqual([off.sections[0].lines[0].description, 'Hardware kit'])
    expect(one.sections[0].lines[1]?.priceCents).toBe(off.sections[0].lines[1]?.priceCents)
    // the switch off, or line items off, leaves no kit
    expect(JSON.stringify(off)).not.toMatch(/Hardware kit/)
    expect(snap(withItems(['i1', 'i2']), { hardwareKit: true, lines: false }).show?.hardwareKit).toBe(false)
  })
  it('alternates: hidden, listed without any price, or priced', () => {
    expect(build('itemised', { alternates: 'hidden' }).alternates).toEqual([])
    const listed = build('itemised', { alternates: 'listed', unitPrices: true, split: true })
    expect(listed.alternates[0]).toMatchObject({ name: 'Extra cameras', priceCents: null })
    expect(JSON.stringify(listed.alternates)).not.toMatch(/Cents":\d/)
    expect(JSON.stringify(listed)).not.toContain('170327')
    expect(build('lump_sum', { alternates: 'priced' }).alternates[0].priceCents).toBe(170327)
  })
  it('unit prices: quantity x unit price is the line price, to the cent, however long the run', () => {
    for (const [sell, qty] of [[134356, 1000], [1000, 3], [458832, 12], [987654321, 49999], [12345, 12.5], [0, 7]]) {
      const u = unitPriceCents(sell, qty)
      expect([sell, qty, Math.round(u * qty)]).toEqual([sell, qty, sell])
      // and as printed: the customer multiplies the dollars they read
      expect(Math.round(Number(formatUnitPrice(u).replace(/[$,]/g, '')) * qty * 100)).toBe(sell)
    }
    expect([formatUnitPrice(134.356), formatUnitPrice(38236), formatUnitPrice(333.3)]).toEqual(['$1.34356', '$382.36', '$3.333'])
    // so with line prices off, the customer's own sum is the section total
    const s = build('by_section', { unitPrices: true }).sections[0]
    expect(s.lines.reduce((a, l) => a + Math.round(l.unitPriceCents! * l.quantity!), 0)).toBe(s.priceCents)
  })
  it('tax line: off stores no tax at all, and the total is the pre-tax one the shown prices add up to', () => {
    const s = build('by_section', { tax: false, split: true })
    expect([s.subtotalCents, s.taxCents, s.totalCents]).toEqual([null, null, 593188])
    expect(totalLabel(s)).toBe('Total')
    expect(s.materialCents! + s.labourCents!).toBe(s.totalCents)
    expect(s.sections.reduce((a, x) => a + x.priceCents!, 0)).toBe(s.totalCents)
    // neither the tax nor the taxed total can be read or worked out from what is stored
    expect(JSON.stringify(s)).not.toMatch(/29949|623137/)
    expect([totalLabel(build('lump_sum')), build('lump_sum').totalCents]).toEqual(['Total', 623137])
  })
  it('inclusions, exclusions and terms: off stores no text', () => {
    expect(build('lump_sum', { inclusions: false, exclusions: false, terms: false })).toMatchObject({ scope: 'Scope text', inclusions: '', exclusions: '', terms: '' })
  })
  it('logo and company details: off stores no company', () =>
    expect(JSON.stringify(build('lump_sum', { company: false }))).not.toMatch(/1 Main St|office@example/))
  it('signature block is a switch, off unless asked for', () => {
    expect(build('lump_sum').show!.signature).toBe(false)
    expect(build('lump_sum', { signature: true }).show!.signature).toBe(true)
  })
  it('ignores saved switches it does not know or of the wrong type', () => {
    expect(resolveShow('by_section', {}).tax).toBe(false) // tax line off unless switched on (owner, Dec 1)
    expect(resolveShow('by_section', { tax: true }).tax).toBe(true)
    expect(resolveShow('by_section', { tax: 'no', alternates: 'everything', cost: true, lines: null })).toEqual({ ...showFor('by_section'), tax: false })
  })
  it('reads a snapshot sent before the switches as its old display level', () => {
    const { show: _show, ...old } = build('by_section'); void _show
    expect(showOf(old)).toEqual(showFor('by_section'))
    expect(showFor('lump_sum')).toMatchObject({ sectionTotals: false, linePrices: false, alternates: 'priced', tax: true, signature: false })
    // and the presets store exactly what the old levels stored
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) expect(build(level).show).toEqual(showFor(level))
  })
  it('writes the small print the same way for the page and the PDF', () => {
    expect(details({ manufacturer: 'Axis', partNumber: 'P3265', labourHours: 18, materialCents: 100, labourCents: 250 }))
      .toBe('Axis P3265 · Labor hours: 18 · Material $1.00 · Labor $2.50')
    expect(details({})).toBe('')
  })
  it('shows the quantity as entered, never the wasted material quantity or the difficulty', () => {
    const hard: EstimateData = { ...d, version: { ...d.version, material_waste_bp: 500, labour_difficulty: 1.25 } }
    const { sections, settings } = toPricingInput(hard)
    const priced = priceEstimate(sections, settings)
    expect(priced.sections.flatMap((x) => x.lines).find((l) => l.id === 'l1')).toMatchObject({ materialQty: 12.6, labourHours: 22.5 }) // the waste and difficulty are in the price
    const s = buildProposalSnapshot(hard, priced, { priceDisplay: 'itemised', ...wording }, company, '2026-11-13')
    expect(s.sections[0].lines.map((l) => l.quantity)).toEqual([12, 1300])
    expect(s.alternates[0].lines[0].quantity).toBe(4)
    expect(JSON.stringify(s)).not.toMatch(/12\.6|4\.2|1\.25|22\.5|waste|difficulty/i)
  })
  it('an assembly line priced on its plain quantity shows it, even with stale runs and drops', () => {
    // pricing.ts priceLine only adds runs x drop for lines without components
    const stale: EstimateData = { ...d, lines: d.lines.map((l) => (l.id === 'l3' ? { ...l, measure: 'length', run_count: 5, drop_per_run: 10 } : l)) }
    const { sections, settings } = toPricingInput(stale)
    const s = buildProposalSnapshot(stale, priceEstimate(sections, settings), { priceDisplay: 'itemised', ...wording }, company, '2026-11-13')
    expect(s.alternates[0].lines[0].quantity).toBe(4)
  })
  it('numbers the proposal with estimate and version', () => expect(build('lump_sum').number).toBe('E-1001 v1'))
  it('carries the wording, customer and date', () =>
    expect(build('lump_sum')).toMatchObject({ ...wording, company, customer: { name: 'C', companyName: '' }, date: '2026-11-13' }))
  it('names the site when it has a name of its own', () => {
    const at = (name: string) => {
      const site = { name, street1: '1 Main St', street2: '', city: 'Phoenix', province: 'AZ', postal_code: '85001' } as EstimateData['estimate']['property']
      const withSite: EstimateData = { ...d, estimate: { ...d.estimate, property: site } }
      const { sections, settings } = toPricingInput(withSite)
      return buildProposalSnapshot(withSite, priceEstimate(sections, settings), { priceDisplay: 'lump_sum', ...wording }, company, '2026-11-13').customer
    }
    expect(at('Clover HQ')).toEqual({ name: 'C', companyName: '', siteName: 'Clover HQ', siteAddress: '1 Main St, Phoenix, AZ, 85001' })
    expect(at(' 1 main st ').siteName).toBe('')   // just the street
    expect(at('').siteName).toBe('')
  })
})

// A project "Campus" (E-1005, no lines) with two phases built from `example`.
const phase = (n: number, title: string): EstimateData => ({
  ...d, estimate: { ...d.estimate, id: `ph${n}`, estimate_number: 1005 + n, title, parent_estimate_id: 'pr', phase_no: n },
})
const project: EstimateData = { ...d, estimate: { ...d.estimate, id: 'pr', estimate_number: 1005, title: 'Campus', is_project: true },
  sections: [], lines: [], components: [] }
const ph1 = phase(1, 'Building A')
const ph2 = phase(2, 'Building B')
const price = (x: EstimateData) => { const { sections, settings } = toPricingInput(x); return priceEstimate(sections, settings) }
const t1 = price(ph1)
const t2 = price(ph2)
const both = [{ data: ph1, totals: t1 }, { data: ph2, totals: t2 }]
const words = (priceDisplay: PriceDisplay) => ({ priceDisplay, options: { tax: true }, ...wording })

describe('project proposal snapshot', () => {
  it('groups a project proposal by phase, in phase order, and totals it', () => {
    const s = buildProjectProposalSnapshot(project, [{ data: ph2, totals: t2 }, { data: ph1, totals: t1 }], words('by_section'), company, '2026-11-14')
    expect(s.phases!.map((p) => [p.phaseNo, p.title])).toEqual([[1, 'Building A'], [2, 'Building B']])
    expect(s.totalCents).toBe(s.phases![0].totalCents + s.phases![1].totalCents); expect(s.taxCents).toBe(s.phases![0].taxCents! + s.phases![1].taxCents!)
    expect(s.sections).toEqual([]); expect(s.number).toBe('E-1005 v1'); expect(s.title).toBe('Campus')
  })
  it('a phase\'s part is exactly what its own proposal would show', () => {
    const own = buildProposalSnapshot(ph1, t1, words('itemised'), company, '2026-11-14')
    const s = buildProjectProposalSnapshot(project, [{ data: ph1, totals: t1 }], words('itemised'), company, '2026-11-14')
    expect(s.phases![0].sections).toEqual(own.sections); expect(s.phases![0].alternates).toEqual(own.alternates); expect(s.phases![0].totalCents).toBe(own.totalCents)
  })
  it('prices every phase even on a lump-sum proposal', () => {
    const s = buildProjectProposalSnapshot(project, [{ data: ph1, totals: t1 }], words('lump_sum'), company, '2026-11-14')
    expect(s.phases![0].totalCents).toBeGreaterThan(0); expect(s.phases![0].sections.every((x) => x.priceCents === null)).toBe(true)
  })
  it('no cost data in a project snapshot, at any display level', () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) {
      const json = JSON.stringify({ ...buildProjectProposalSnapshot(project, both, words(level), company, '2026-11-14'), show: undefined }) // the switch names are not data
      expect(json).not.toMatch(/cost|hours|rate|markup|margin|overhead|waste|difficulty/i)
      for (const secret of [227400, 18950, 308400, 393355, 4500, 2606]) expect(json).not.toContain(String(secret))
    }
  })
})
