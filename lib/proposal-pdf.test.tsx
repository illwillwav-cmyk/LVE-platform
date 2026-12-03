import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { toPricingInput, type EstimateData } from './estimate-data'
import { example, line } from './estimate-fixture'
import { priceEstimate } from './pricing'
import { buildProjectProposalSnapshot, buildProposalSnapshot, type PriceDisplay, type ProposalShow } from './proposal'
import { proposalPdfDocument, renderProposalPdf } from './proposal-pdf'

const company = { name: 'Co', address: '1 Main St', phone: '555', email: 'office@example.test' }
const wording = { scope: 'Scope text', inclusions: 'Included text', exclusions: 'Excluded text', terms: 'Terms text' }
const snap = (d: EstimateData, priceDisplay: PriceDisplay, options: Partial<ProposalShow> = {}) => {
  const { sections, settings } = toPricingInput(d)
  return buildProposalSnapshot(d, priceEstimate(sections, settings), { priceDisplay, options: { tax: true, ...options }, ...wording }, company, '2026-11-13')
}
const allOn: Partial<ProposalShow> = { unitPrices: true, split: true, labourHours: true, partNumbers: true, signature: true }
const snapshot = snap(example, 'itemised')
const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === '%PDF-'

// Text in a react-pdf file is stored as font glyph ids, so it cannot be read back from the bytes: collect every string
// in the element tree the renderer is given instead (the document is built from plain elements, so nothing is hidden).
const texts = (n: ReactNode): string[] => {
  if (typeof n === 'string' || typeof n === 'number') return [String(n)]
  if (Array.isArray(n)) return n.flatMap(texts)
  const props = (n as { props?: { children?: ReactNode } } | null)?.props
  return props ? texts(props.children) : []
}

describe('proposal pdf', () => {
  it('renders a PDF for each display level', async () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) {
      const buf = await renderProposalPdf({ ...snapshot, priceDisplay: level })
      expect(isPdf(buf)).toBe(true); expect(buf.length).toBeGreaterThan(2000)
    }
  })
  it('shows the customer total and no cost, markup, margin, rate or hours figure, at every level', () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) {
      const all = texts(proposalPdfDocument(snap(example, level))).join('\n')
      expect(all).toContain('$6,231.37'); expect(all).toContain('E-1001 v1')
      expect(all).not.toMatch(/cost|margin|markup|overhead|hours|\brates?\b/i)
      for (const secret of [227400, 18950, 308400, 393355, 4500, 2606, '2,274.00', '189.50', '3,084.00', '3,933.55', '45.00', '26.06'])
        expect(all).not.toContain(String(secret))
    }
  })
  it('puts the scope of work first, then pricing, alternates, inclusions, exclusions, terms and the signature block', async () => {
    const s = snap(example, 'itemised', allOn)
    const all = texts(proposalPdfDocument(s))
    const at = (t: string) => all.findIndex((x) => x.startsWith(t))
    const order = ['Proposal E-1001 v1', 'Scope of work', 'Description', 'Total', 'Alternates (priced', 'Inclusions', 'Exclusions', 'Terms', 'Acceptance'].map(at)
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(all).toEqual(expect.arrayContaining(['Unit price', '$382.36', '$1.34356', 'Labor hours: 18 · Material $3,251.82 · Labor $1,336.50']))
    // sell figures only, even with everything on
    const joined = all.join('\n')
    expect(joined).not.toMatch(/cost|margin|markup|overhead|\brates?\b/i)
    for (const secret of ['2,274.00', '189.50', '3,084.00', '3,933.55', '45.00', '26.06']) expect(joined).not.toContain(secret)
    expect(isPdf(await renderProposalPdf(s))).toBe(true)
  })
  it('draws nothing a switch turned off', async () => {
    const s = snap(example, 'lump_sum', { lines: false, tax: false, alternates: 'hidden', company: false, inclusions: false, exclusions: false, terms: false })
    const all = texts(proposalPdfDocument(s))
    for (const gone of ['Qty', 'Unit', 'Price', 'Subtotal', 'Tax', 'Co', 'Inclusions', 'Exclusions', 'Terms', 'Acceptance']) expect(all).not.toContain(gone)
    expect(all.join('\n')).not.toMatch(/Alternates|Extra cameras|1 Main St/)
    expect(all).toEqual(expect.arrayContaining(['Total', '$5,931.88']))
    expect(isPdf(await renderProposalPdf(s))).toBe(true)
    expect(texts(proposalPdfDocument(snap(example, 'itemised', { alternates: 'listed' }))).join('\n')).not.toMatch(/1,703\.27|priced/)
  })
  it('draws a proposal sent before the switches exactly as its display level did', () => {
    for (const level of ['lump_sum', 'by_section', 'itemised'] as const) {
      const { show: _show, ...old } = snap(example, level); void _show
      const all = texts(proposalPdfDocument(old))
      expect(all).toEqual(texts(proposalPdfDocument(snap(example, level))).map((t) => (t === 'Scope of work' ? 'Scope' : t)))
      expect(all.filter((t) => t === 'Price')).toHaveLength(level === 'lump_sum' ? 1 : 2) // the alternates are always priced
      expect(all).toEqual(expect.arrayContaining(['Scope', 'Qty', 'Subtotal', 'Tax', 'Alternates (priced separately, not included in the total)']))
      expect(all).not.toContain('Acceptance')
    }
  })
  it('renders a proposal with no alternates and empty wording', async () => {
    const buf = await renderProposalPdf({ ...snapshot, alternates: [], scope: '', inclusions: '', exclusions: '', terms: '' })
    expect(isPdf(buf)).toBe(true)
  })
  it('renders 300 itemised lines across pages without throwing', async () => {
    const big: EstimateData = { ...example, lines: [...example.lines, ...Array.from({ length: 300 }, (_, i) =>
      line({ id: `b${i}`, section_id: 's1', sort_order: 10 + i, description: `Camera ${i}`, quantity: 1, unit_cost_cents: 1000 }))] }
    await expect(renderProposalPdf(snap(big, 'itemised'))).resolves.toBeInstanceOf(Buffer)
  })
  it('draws a project proposal with each phase as a group and one total', async () => {
    const { sections, settings } = toPricingInput(example)
    const totals = priceEstimate(sections, settings)
    const ph = (n: number) => ({ data: { ...example, estimate: { ...example.estimate, id: `ph${n}`, title: `Building ${n}`, phase_no: n } }, totals })
    const s = buildProjectProposalSnapshot({ ...example, sections: [], lines: [], components: [] }, [ph(1), ph(2)],
      { priceDisplay: 'by_section', options: { tax: true }, ...wording }, company, '2026-11-14')
    const all = texts(proposalPdfDocument(s)).join('\n')
    expect(all).toContain('Phase 1'); expect(all).toContain('Phase 2'); expect(all).toContain('$12,462.74')   // 2 x $6,231.37
    expect(isPdf(await renderProposalPdf(s))).toBe(true)
  })
  it('supports separate labour line, material column, and bottom section totals with exact sell totals', async () => {
    const s = snap(example, 'itemised', { separateLabour: true, materialColumn: true, sectionTotalsPosition: 'bottom', unitPrices: true })
    const all = texts(proposalPdfDocument(s))
    expect(all).toEqual(expect.arrayContaining(['Material', 'Labor', 'Total Labor']))
    expect(s.sections.reduce((sum, sec) => sum + (sec.priceCents ?? 0), 0)).toBe(s.subtotalCents)
    expect(all.some((t) => t.endsWith(' total'))).toBe(true)
    const joined = all.join('\n')
    expect(joined).not.toMatch(/cost|margin|markup|overhead|\brates?\b/i)
    expect(isPdf(await renderProposalPdf(s))).toBe(true)
  })
  it('hides Additional Labour from PDF line items and folds it into the Labour line when separateLabour is on', async () => {
    const extraSecId = 'extra-labour-sec'
    const withExtra: EstimateData = {
      ...example,
      sections: [
        ...example.sections,
        {
          id: extraSecId, created_at: '', version_id: example.version.id, name: 'Additional Labour',
          sort_order: 99, is_alternate: false, kind: 'other', uses_existing_cabling: false, door_hardware_by_others: false,
        },
      ],
      lines: [
        ...example.lines,
        line({ id: 'extra-lab-1', section_id: extraSecId, sort_order: 1, description: 'Additional Labour', quantity: 1, unit_cost_cents: 0, labour_hours_per_unit: 3, labour_class_id: 'lc-tech' }),
      ],
    }
    const s = snap(withExtra, 'itemised', { separateLabour: true, materialColumn: true })
    const all = texts(proposalPdfDocument(s))
    expect(all.join('\n')).not.toContain('Additional Labour')
    expect(all).toEqual(expect.arrayContaining(['Labor', 'Total Labor']))
    expect(s.sections.reduce((sum, sec) => sum + (sec.priceCents ?? 0), 0)).toBe(s.subtotalCents)
    expect(isPdf(await renderProposalPdf(s))).toBe(true)
  })
})

describe('signed proposal pdf', () => {
  const sig = {
    id: 's1', proposal_id: 'p1', proposal_number: 'E-1001 v1', signer_name: 'Jane Doe', signer_title: 'PM', signer_company: 'Acme',
    signature_path: 'p1/x.png', signed_pdf_path: 'p1/y.pdf', typed: false, accepted_alternate_ids: [], ip: '203.0.113.9', user_agent: 'TestBrowser/1',
    snapshot_sha256: 'f'.repeat(64), signed_at: '2026-12-01T19:30:00Z',
  }
  // a 1×1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  it('fills the acceptance block and adds the signature record page after the proposal', async () => {
    const all = texts(proposalPdfDocument(snapshot, { sig, png }))
    const at = (t: string) => all.findIndex((x) => x.startsWith(t))
    expect(at('Terms')).toBeLessThan(at('Acceptance'))
    expect(at('Acceptance')).toBeLessThan(at('Signature record'))
    expect(all).toEqual(expect.arrayContaining(['Jane Doe, PM, Acme', 'Dec 1, 2026, 12:30 PM Arizona time', '203.0.113.9', 'TestBrowser/1', 'f'.repeat(64)]))
    expect(isPdf(await renderProposalPdf(snapshot, { sig, png }))).toBe(true)
  })
  it('writes a typed name as the signature', async () => {
    const all = texts(proposalPdfDocument(snapshot, { sig: { ...sig, typed: true, signature_path: null }, png: null }))
    expect(all).toContain('Signature (typed name)')
    expect(isPdf(await renderProposalPdf(snapshot, { sig: { ...sig, typed: true, signature_path: null }, png: null }))).toBe(true)
  })
  it('leaves an unsigned proposal as it was', () => expect(texts(proposalPdfDocument(snapshot))).not.toContain('Signature record'))
})
