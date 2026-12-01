import { expect, it } from 'vitest'
import { matchesPlace, parsePlaceFilter, placeFilterParams } from './place-filter'

const C = '11111111-1111-4111-8111-111111111111'
const S = '22222222-2222-4222-8222-222222222222'

it('reads and writes the URL', () => { const f = parsePlaceFilter(new URLSearchParams(`customer=${C}&site=${S}&assignee=me`))
  expect(f).toEqual({ customerId: C, siteId: S }); expect(placeFilterParams(f)).toBe(`customer=${C}&site=${S}`)
  expect(placeFilterParams({ customerId: null, siteId: null })).toBe('') })
it('ignores a value that is not an id', () => expect(parsePlaceFilter(new URLSearchParams('customer=x&site=1'))).toEqual({ customerId: null, siteId: null }))
it('matches on customer, on site, on both, and on nothing', () => { const row = { customer_id: C, property_id: S }
  expect(matchesPlace(row, { customerId: null, siteId: null })).toBe(true); expect(matchesPlace(row, { customerId: C, siteId: null })).toBe(true)
  expect(matchesPlace(row, { customerId: C, siteId: 'other' })).toBe(false); expect(matchesPlace({ customer_id: C, property_id: null }, { customerId: null, siteId: S })).toBe(false) })
