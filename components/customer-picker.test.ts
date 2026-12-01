import { describe, expect, it } from 'vitest'
import { PICKER_CAP, pickCustomers } from './customer-picker'

const makeCustomer = (i: number) => ({
  id: `c-${i}`,
  name: `Customer ${i}`,
  company_name: `Company ${i}`,
  email: `c${i}@example.test`,
  phone: `480-555-${String(i).padStart(4, '0')}`,
  emails: [],
  phones: [],
  properties: [
    {
      id: `p-${i}`,
      name: `Site ${i}`,
      street1: i === 110 ? '742 Evergreen Terrace' : `${i} Oak Ave`,
      street2: '',
      city: i === 110 ? 'Springfield' : 'Phoenix',
    },
  ],
})

const all = Array.from({ length: 120 }, (_, idx) => makeCustomer(idx + 1))

describe('pickCustomers', () => {
  it('caps an empty query at 50 shown and reports the full total', () => {
    const res = pickCustomers(all, '')
    expect(PICKER_CAP).toBe(50)
    expect(res.shown).toHaveLength(50)
    expect(res.total).toBe(120)
  })

  it('finds a customer past the cap by its site street', () => {
    const res = pickCustomers(all, '742 Evergreen')
    expect(res.total).toBe(1)
    expect(res.shown.map((c) => c.id)).toEqual(['c-110'])
  })

  it('requires every search word to match', () => {
    expect(pickCustomers(all, 'Customer 110 Springfield').shown.map((c) => c.id)).toEqual(['c-110'])
    expect(pickCustomers(all, 'Customer 110 Phoenix').shown).toEqual([])
  })
})
