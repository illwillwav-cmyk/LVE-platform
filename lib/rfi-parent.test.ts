import { describe, expect, it } from 'vitest'
import { fetchRfiParent } from './rfi-parent'

const dbOf = (data: unknown) => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error: null }) }) }) }),
}) as never
const customer = { name: 'Pat', company_name: 'Clover' }

describe('fetchRfiParent site', () => {
  it('fills the site with the property name and address, and keeps the short form in the customer line', async () => {
    const p = await fetchRfiParent(dbOf({
      customer_id: 'c1', title: 'Barn', customer, estimate_number: 4,
      property: { name: 'Clover Dairy Farm', street1: '100 Farm Rd', city: 'Greenfield', province: 'AZ' },
    }), { estimate_id: 'e1', job_id: null })
    expect(p?.site).toBe('Clover Dairy Farm, 100 Farm Rd, Greenfield, AZ')
    expect(p?.customerLine).toBe('Clover · Clover Dairy Farm')
  })
  it('skips empty parts and a name that is only the street', async () => {
    const p = await fetchRfiParent(dbOf({
      customer_id: 'c1', title: 'Barn', customer, estimate_number: 4,
      property: { name: '100 Farm Rd', street1: '100 Farm Rd', city: 'Greenfield', province: '' },
    }), { estimate_id: 'e1', job_id: null })
    expect(p?.site).toBe('100 Farm Rd, Greenfield')
    expect(p?.customerLine).toBe('Clover · Greenfield')
  })
  it('falls back to the job\'s site address when the job has no property', async () => {
    const p = await fetchRfiParent(dbOf({
      customer_id: 'c1', title: 'Barn', customer, job_number: 1200, phase_no: null, property: null, site_address: '1 Main St, Mesa, AZ',
    }), { estimate_id: null, job_id: 'j1' })
    expect(p?.site).toBe('1 Main St, Mesa, AZ')
    expect(p?.customerLine).toBe('Clover')
  })
})
