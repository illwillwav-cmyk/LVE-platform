import { describe, expect, it } from 'vitest'
import { buildJobberQuotePayload, jobberShow, JobberQuoteUpdateUnsupported, pushMessage, pushQuote } from '@/lib/jobber/quote'
import { showFor, type ProposalSnapshot } from '@/lib/proposal'

const baseSnapshot: ProposalSnapshot = {
  company: { name: 'Acme Solutions', address: '', phone: '', email: '' },
  customer: { name: 'Clover', companyName: 'Clover Farms', siteAddress: '123 Dairy Rd' },
  number: 'E-1002 v6',
  title: 'Barn 1 Camera Upgrade',
  date: '2026-11-27',
  priceDisplay: 'itemised',
  show: { ...showFor('itemised'), separateLabour: true, linePrices: true, unitPrices: true },
  scope: 'Install 2x dome cameras and conduit.',
  inclusions: 'All mounting hardware included.',
  exclusions: '120V power by others.',
  terms: 'Net 30.',
  sections: [
    {
      id: 'sec-1',
      name: 'Barn 1',
      priceCents: 39170,
      lines: [
        {
          description: 'Hanwha ANV-L7012R Camera',
          quantity: 2,
          unit: 'ea',
          priceCents: 39170,
          unitPriceCents: 19585,
          manufacturer: 'Hanwha',
          partNumber: 'ANV-L7012R',
        },
      ],
    },
    {
      id: '__labour__',
      name: 'Labor',
      priceCents: 156000,
      lines: [
        {
          description: 'Total Labour',
          quantity: 10,
          unit: 'hrs',
          priceCents: 156000,
          unitPriceCents: 15600,
        },
      ],
    },
  ],
  alternates: [],
  subtotalCents: 195170,
  taxCents: 3369,
  totalCents: 198539,
}

describe('buildJobberQuotePayload for a change order', () => {
  it('titles it CO-n for the job and names the job in the message', () => {
    const payload = buildJobberQuotePayload(baseSnapshot, 'c', 'p', { no: 2, jobLabel: 'J-1003' })
    expect(payload.title).toBe(`CO-2 for J-1003: ${baseSnapshot.title} (${baseSnapshot.number})`)
    expect(payload.message).toContain(`Change order to LVE job J-1003\n\nLVE Estimate: ${baseSnapshot.number}`)
  })
  it('falls back to "Change order" with no title and slices to 250', () => {
    expect(buildJobberQuotePayload({ ...baseSnapshot, title: '' }, 'c', 'p', { no: 1, jobLabel: 'J-1' }).title)
      .toBe(`CO-1 for J-1: Change order (${baseSnapshot.number})`)
    expect(buildJobberQuotePayload({ ...baseSnapshot, title: 'x'.repeat(300) }, 'c', 'p', { no: 1, jobLabel: 'J-1' }).title).toHaveLength(250)
  })
  it('leaves a non-CO payload unchanged', () =>
    expect(buildJobberQuotePayload(baseSnapshot, 'c', 'p', undefined)).toEqual(buildJobberQuotePayload(baseSnapshot, 'c', 'p')))
  it('a non-CO message has no change-order line', () =>
    expect(buildJobberQuotePayload(baseSnapshot, 'c', 'p').message).not.toContain('Change order'))
})

describe('buildJobberQuotePayload', () => {
  it('builds a quote like Jobber #907: a line per part, one Labor line, then Exclusions and Inclusions as text rows', () => {
    const payload = buildJobberQuotePayload(baseSnapshot, 'gid://jobber/Client/1', 'gid://jobber/Property/2')
    expect([payload.clientId, payload.propertyId, payload.title]).toEqual(['gid://jobber/Client/1', 'gid://jobber/Property/2', 'Barn 1 Camera Upgrade'])
    expect(payload.message).toContain('LVE Estimate: E-1002 v6')
    expect(payload.message).not.toContain('Install 2x dome cameras')
    expect(payload.introduction).toEqual({ title: 'Barn 1 Camera Upgrade', body: 'Install 2x dome cameras and conduit.' })
    expect(payload.lineItems).toEqual([
      { name: 'Hanwha ANV-L7012R Camera', description: 'Hanwha (ANV-L7012R)', quantity: 2, unitPrice: 195.85, taxable: true, saveToProductsAndServices: false },
      { name: 'Labor', description: 'Installation and labor (10 hours total)', quantity: 10, unitPrice: 156, taxable: true, saveToProductsAndServices: false },
      { name: 'Exclusions:', description: '120V power by others.', quantity: 1, unitPrice: 0, taxable: true, textOnly: true, saveToProductsAndServices: false },
      { name: 'Inclusions:', description: 'All mounting hardware included.', quantity: 1, unitPrice: 0, taxable: true, textOnly: true, saveToProductsAndServices: false },
    ])
  })
  it('marks lines not taxable when the tax line is off, and skips a labor-only line', () => {
    const snap: ProposalSnapshot = {
      ...baseSnapshot, show: { ...baseSnapshot.show!, tax: false },
      sections: [{ ...baseSnapshot.sections[0], lines: [...baseSnapshot.sections[0].lines, { description: 'Programming', quantity: 1, unit: 'ea', priceCents: null }] }],
    }
    const payload = buildJobberQuotePayload(snap, 'c', null)
    expect(payload.lineItems.filter((l) => !l.textOnly).map((l) => [l.name, l.taxable])).toEqual([['Hanwha ANV-L7012R Camera', false]])
  })
  it('jobberShow forces the itemised switches but keeps the proposal tax and wording switches', () => {
    expect(jobberShow({ tax: true, inclusions: false, separateLabour: false, alternates: 'priced' }))
      .toMatchObject({ tax: true, inclusions: false, separateLabour: true, linePrices: true, partNumbers: true, alternates: 'hidden' })
  })
})

describe('pushQuote (Dec 16: update the quote already in Jobber)', () => {
  const input = { clientId: 'c1', title: 'Gate', lineItems: [] }
  const q = (n: string) => ({ id: `q${n}`, quoteNumber: n, webUri: '', title: 'Gate' })
  const client = (update: () => Promise<unknown>) => {
    const calls: string[] = []
    return { calls, c: {
      createDraftQuote: async () => { calls.push('create'); return q('921') },
      updateDraftQuote: async (id: string) => { calls.push(`update ${id}`); return update() as never },
    } }
  }
  it('makes a new draft when the estimate has none', async () => {
    const { c, calls } = client(async () => q('918'))
    expect(await pushQuote(c, null, null, input)).toEqual({ quote: q('921'), mode: 'created' })
    expect(calls).toEqual(['create'])
  })
  it('rewrites the draft it made before', async () => {
    const { c, calls } = client(async () => q('918'))
    expect(await pushQuote(c, 'q918', '918', input)).toEqual({ quote: q('918'), mode: 'updated' })
    expect(calls).toEqual(['update q918'])
  })
  it('makes a fresh draft when that quote was already sent, and says which it replaced', async () => {
    const { c, calls } = client(async () => null)
    expect(await pushQuote(c, 'q918', '918', input)).toEqual({ quote: q('921'), mode: 'replaced', previous: '918' })
    expect(calls).toEqual(['update q918', 'create'])
  })
  it('makes a fresh draft when Jobber cannot edit quotes from here', async () => {
    const { c } = client(async () => { throw new JobberQuoteUpdateUnsupported('no quoteCreateLineItems') })
    expect((await pushQuote(c, 'q918', '918', input)).mode).toBe('replaced')
  })
  it('passes any other failure on, making nothing', async () => {
    const { c, calls } = client(async () => { throw new Error('Jobber is down') })
    await expect(pushQuote(c, 'q918', '918', input)).rejects.toThrow('Jobber is down')
    expect(calls).toEqual(['update q918'])
  })
})

it('pushMessage says what happened in Jobber', () => {
  expect(pushMessage({ quote: { id: 'q', quoteNumber: '921', webUri: '', title: '' }, mode: 'created' })).toBe('Pushed Draft Quote #921 to Jobber')
  expect(pushMessage({ quote: { id: 'q', quoteNumber: '918', webUri: '', title: '' }, mode: 'updated' })).toBe('Updated Jobber Quote #918 to match')
  expect(pushMessage({ quote: { id: 'q', quoteNumber: '921', webUri: '', title: '' }, mode: 'replaced', previous: '918' }))
    .toBe('Quote #918 was already sent, so made Draft Quote #921')
})

it('api-1: keeps enough unit price decimals that quantity x unit price is the LVE line total to the cent', () => {
  const snap: ProposalSnapshot = { ...baseSnapshot, sections: [{ id: 's', name: 'Cable', priceCents: 134356, lines: [
    { description: 'Cat6', quantity: 1000, unit: 'ft', priceCents: 134356, unitPriceCents: 134.356 },
    { description: 'Cat6 no unit', quantity: 4999, unit: 'ft', priceCents: 987654 },
  ] }] }
  for (const l of buildJobberQuotePayload(snap, 'c', null).lineItems.filter((x) => !x.textOnly))
    expect(Math.round(l.quantity * l.unitPrice * 100)).toBe(l.quantity === 1000 ? 134356 : 987654)
})

describe('the LVE sign link in the Jobber message (audit #1)', () => {
  it('puts the link to review and sign in the message when the proposal has one', () => {
    const { message } = buildJobberQuotePayload(baseSnapshot, 'c', 'p', undefined, 'https://lve.example/p/tok')
    expect(message).toContain('Review and sign online: https://lve.example/p/tok')
    expect(message).toContain('LVE Estimate: E-1002 v6')
  })
  it('leaves it out when there is no link yet', () =>
    expect(buildJobberQuotePayload(baseSnapshot, 'c', 'p').message).not.toContain('sign online'))
})
