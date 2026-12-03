import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { toPricingInput } from '@/lib/estimate-data'
import { example } from '@/lib/estimate-fixture'
import { priceEstimate } from '@/lib/pricing'
import { buildProposalSnapshot, type PriceDisplay, type ProposalShow } from '@/lib/proposal'
import { proposalPdfDocument } from '@/lib/proposal-pdf'
import { ProposalView } from './proposal-view'

const snap = (priceDisplay: PriceDisplay, options: Partial<ProposalShow> = {}) => {
  const { sections, settings } = toPricingInput(example)
  return buildProposalSnapshot(example, priceEstimate(sections, settings),
    { priceDisplay, options: { tax: true, ...options }, scope: 'Scope text', inclusions: 'Included text', exclusions: 'Excluded text', terms: 'Terms text' },
    { name: 'Co', address: '1 Main St', phone: '555', email: 'office@example.test' }, '2026-11-13')
}
const page = (s: Parameters<typeof ProposalView>[0]['snapshot']) =>
  renderToStaticMarkup(<ProposalView snapshot={s} />).replace(/<[^>]+>/g, '\n').replace(/&amp;/g, '&')
const pdfTexts = (n: ReactNode): string[] => {
  if (typeof n === 'string' || typeof n === 'number') return [String(n)]
  if (Array.isArray(n)) return n.flatMap(pdfTexts)
  const props = (n as { props?: { children?: ReactNode } } | null)?.props
  return props ? pdfTexts(props.children) : []
}
const headings = ['Scope of work', 'Description', 'Qty', 'Unit price', 'Material', 'Price', 'Subtotal', 'Tax', 'Total', 'Total (before tax)',
  'Alternates (priced separately, not included in the total)', 'Alternates (not included in the total)',
  'Inclusions', 'Exclusions', 'Terms', 'Acceptance', 'Signature']

describe('proposal page', () => {
  it('shows the same headings and the same money as the PDF, whatever is switched', () => {
    const cases: [PriceDisplay, Partial<ProposalShow>][] = [
      ['lump_sum', {}], ['by_section', {}], ['itemised', {}],
      ['itemised', { unitPrices: true, split: true, labourHours: true, signature: true }],
      ['itemised', { separateLabour: true, materialColumn: true, sectionTotalsPosition: 'bottom', unitPrices: true }],
      ['by_section', { separateLabour: true, sectionTotalsPosition: 'bottom' }],
      ['by_section', { lines: false, tax: false, alternates: 'listed', company: false, terms: false }],
      ['lump_sum', { quantities: false, alternates: 'hidden', inclusions: false, exclusions: false }],
    ]
    for (const [level, options] of cases) {
      const s = snap(level, options)
      const web = page(s).split('\n').map((t) => t.trim()), pdf = pdfTexts(proposalPdfDocument(s))
      for (const h of headings) expect([level, options, h, web.includes(h)]).toEqual([level, options, h, pdf.includes(h)])
      const money = (all: string[]) => [...new Set(all.join('\n').match(/\$[\d,]+\.\d+/g))].sort()
      expect(money(web)).toEqual(money(pdf))
    }
  })
  it('puts the scope of work before any pricing', () => {
    const web = page(snap('itemised'))
    expect(web.indexOf('Scope of work')).toBeGreaterThan(web.indexOf('Prepared for'))
    expect(web.indexOf('Scope of work')).toBeLessThan(web.indexOf('Description'))
  })
  it('a tax-off proposal sent before Dec 1 keeps "Total (before tax)" and the alternates note; a new one reads "Total", no note', () => {
    const fresh = snap('by_section', { tax: false, alternates: 'priced' })
    const { plainTotal: _p, ...old } = fresh; void _p
    for (const [s, label, note] of [[old, 'Total (before tax)', true], [fresh, 'Total', false]] as const) {
      for (const texts of [page(s).split('\n').map((t) => t.trim()), pdfTexts(proposalPdfDocument(s))]) {
        expect(texts.includes(label)).toBe(true)
        expect(texts.includes(label === 'Total' ? 'Total (before tax)' : 'Total')).toBe(false)
        expect(texts.includes('Alternates are priced before tax.')).toBe(note)
      }
    }
    // with the tax line on, old or new, it is "Total" and the note shows
    const { plainTotal: _q, ...oldTaxed } = snap('by_section', { alternates: 'priced' }); void _q
    expect(pdfTexts(proposalPdfDocument(oldTaxed))).toEqual(expect.arrayContaining(['Total', 'Alternates are priced before tax.']))
  })
  it('keeps the old heading and layout for a proposal sent before the switches', () => {
    const { show: _show, ...old } = snap('by_section'); void _show
    expect(page(old)).toBe(page(snap('by_section')).replace('Scope of work', 'Scope'))
  })
  it('heads the proposal with the company once, then the site', () => {
    const base = snap('lump_sum')
    const header = (customer: typeof base.customer) => {
      const s = { ...base, customer }
      const web = page(s).split('\n').map((x) => x.trim()).filter(Boolean)
      const pdf = pdfTexts(proposalPdfDocument(s))
      const after = (all: string[]) => all.slice(all.indexOf('Prepared for') + 1, all.indexOf('Prepared for') + 3)
      expect(after(web)).toEqual(after(pdf))
      return after(web)
    }
    const shamrock = { name: 'Pat Lee', companyName: 'Shamrock', siteAddress: '1 Main St, Phoenix' }
    expect(header({ ...shamrock, siteName: 'Shamrock HQ' })).toEqual(['Shamrock', 'Site: Shamrock HQ, 1 Main St, Phoenix'])
    expect(header({ ...shamrock, siteName: '' })).toEqual(['Shamrock', 'Site: 1 Main St, Phoenix'])
    expect(header({ ...shamrock, companyName: '', siteName: '' })).toEqual(['Pat Lee', 'Site: 1 Main St, Phoenix'])
    // a proposal sent before site names: the company line as now, the site as it was sent
    expect(header(shamrock)).toEqual(['Shamrock', 'Site: 1 Main St, Phoenix'])
  })
})
