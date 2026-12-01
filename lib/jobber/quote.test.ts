import { describe, expect, it } from 'vitest'
import { buildJobberQuotePayload } from '@/lib/jobber/quote'
import { showFor, type ProposalSnapshot } from '@/lib/proposal'

const baseSnapshot: ProposalSnapshot = {
  company: { name: 'Acme Solutions', address: '', phone: '', email: '' },
  customer: { name: 'Shamrock', companyName: 'Shamrock Farms', siteAddress: '123 Dairy Rd' },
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
      id: '__separate_labour__',
      name: 'Labour',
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
  it('maps itemised lines, marks separate labour non-taxable, and appends INCLUSIONS/EXCLUSIONS', () => {
    const payload = buildJobberQuotePayload(baseSnapshot, 'gid://jobber/Client/1', 'gid://jobber/Property/2')
    expect(payload.clientId).toBe('gid://jobber/Client/1')
    expect(payload.propertyId).toBe('gid://jobber/Property/2')
    expect(payload.title).toContain('Barn 1 Camera Upgrade')
    expect(payload.title).toContain('E-1002 v6')
    expect(payload.lineItems).toHaveLength(4)

    expect(payload.lineItems[0]).toMatchObject({
      name: 'Hanwha ANV-L7012R Camera',
      quantity: 2,
      unitPrice: 195.85,
      taxable: true,
    })
    expect(payload.lineItems[1]).toMatchObject({
      name: 'Total Labour',
      quantity: 10,
      unitPrice: 156,
      taxable: false,
    })
    expect(payload.lineItems[2]).toMatchObject({ name: 'INCLUSIONS', unitPrice: 0, taxable: false })
    expect(payload.lineItems[3]).toMatchObject({ name: 'EXCLUSIONS', unitPrice: 0, taxable: false })
  })

  it('collapses to one line per section in by_section mode', () => {
    const bySec: ProposalSnapshot = {
      ...baseSnapshot,
      priceDisplay: 'by_section',
      show: { ...showFor('by_section'), inclusions: false, exclusions: false },
    }
    const payload = buildJobberQuotePayload(bySec, 'cid', null)
    expect(payload.lineItems).toHaveLength(2)
    expect(payload.lineItems[0]).toMatchObject({ name: 'Barn 1', quantity: 1, unitPrice: 391.7, taxable: true })
    expect(payload.lineItems[1]).toMatchObject({ name: 'Labour', quantity: 1, unitPrice: 1560, taxable: false })
  })
})
