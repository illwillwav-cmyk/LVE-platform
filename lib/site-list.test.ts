import { describe, expect, it } from 'vitest'
import { filterSites, groupByCustomer, pinned, siteAddressLine, siteTitle, sortSites, type SiteSummary } from '@/lib/site-list'

const site = (over: Partial<SiteSummary>): SiteSummary => ({
  id: 'x', name: '', street1: '1 Main St', city: 'Phoenix', province: 'AZ', postal_code: '85001', customer_id: 'c1',
  customer_name: 'Clover', open_jobs: 0, last_job_on: null, device_count: 0, warranty_devices: 0, pin_lat: null, pin_lng: null, checkins: 0,
  ...over,
})
const a = site({ id: 'a', name: 'Plant', open_jobs: 2, last_job_on: '2026-11-01', device_count: 5, warranty_devices: 1, pin_lat: 33.4, pin_lng: -112 })
const b = site({ id: 'b', street1: '9 Side St', last_job_on: '2025-11-29', device_count: 3 })
const c = site({ id: 'c', street1: '4 B St', city: 'Mesa', customer_id: 'c2', customer_name: 'Acme' })
const today = '2026-11-30'

describe('site list', () => {
  it('names a site by its name, else its street', () => {
    expect(siteTitle(a)).toBe('Plant')
    expect(siteTitle(b)).toBe('9 Side St')
    expect(siteTitle(site({ street1: '' }))).toBe('No address')
    expect(siteAddressLine(a)).toBe('1 Main St, Phoenix, AZ 85001')
  })
  it('filters by chips, all of which must hold', () => {
    const ids = (chips: Parameters<typeof filterSites>[1]['chips']) => filterSites([a, b, c], { text: '', chips, today }).map((s) => s.id)
    expect(ids(['open'])).toEqual(['a'])
    expect(ids(['devices'])).toEqual(['a', 'b'])
    expect(ids(['warranty'])).toEqual(['a'])
    expect(ids(['quiet'])).toEqual(['b', 'c']) // a year and a day ago, and never
    expect(ids(['devices', 'quiet'])).toEqual(['b'])
  })
  it('searches name, address and customer, plus what search_sites found', () => {
    expect(filterSites([a, b, c], { text: 'mesa', chips: [], today }).map((s) => s.id)).toEqual(['c'])
    expect(filterSites([a, b, c], { text: 'clover side', chips: [], today }).map((s) => s.id)).toEqual(['b'])
    expect(filterSites([a, b, c], { text: '1234', chips: [], today, found: new Set(['a']) }).map((s) => s.id)).toEqual(['a'])
  })
  it('sorts either way, ties by title', () => {
    expect(sortSites([b, c, a], 'device_count', true).map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(sortSites([a, b, c], 'customer', false).map((s) => s.id)).toEqual(['c', 'b', 'a'])
    expect(sortSites([a, b, c], 'last_job_on', true).map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
  it('groups by customer, A to Z', () => {
    expect(groupByCustomer([a, b, c]).map((g) => [g.name, g.sites.length])).toEqual([['Acme', 1], ['Clover', 2]])
  })
  it('only sites with a pin go on the map', () => expect(pinned([a, b, c]).map((s) => s.id)).toEqual(['a']))
})
