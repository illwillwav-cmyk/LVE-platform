import { describe, expect, it } from 'vitest'
import { stockValue } from './inventory-value'

const locations = [{ id: 'w', name: 'Main warehouse' }, { id: 'v', name: 'Van 2' }, { id: 'empty', name: 'Shed' }]
const stock = [
  { location_id: 'w', item_id: 'cam', quantity: 3 },
  { location_id: 'w', item_id: 'jack', quantity: 100 },
  { location_id: 'v', item_id: 'cam', quantity: 1 },
  { location_id: 'v', item_id: 'free', quantity: 5 },
  { location_id: 'v', item_id: 'gone', quantity: 0 },
  { location_id: 'w', item_id: 'unknown', quantity: 2 },
  { location_id: 'closed', item_id: 'cam', quantity: 50 },   // an inactive location: not listed, not counted
]
const costs = new Map([['cam', 12500], ['jack', 18.5], ['free', 0], ['gone', 999]])

describe('stockValue (value on hand at catalog cost)', () => {
  it('totals quantity × unit cost, per location and in all, to the cent', () => {
    const v = stockValue(stock, costs, locations)
    expect(v.totalCents).toBe(3 * 12500 + 1850 + 12500)
    expect(v.byLocation).toEqual([{ id: 'w', name: 'Main warehouse', cents: 37500 + 1850 }, { id: 'v', name: 'Van 2', cents: 12500 }])
  })
  it('an item with no catalog cost counts as $0 and is listed once, to be fixed', () => {
    expect(stockValue(stock, costs, locations).noCost).toEqual(['free', 'unknown'])
  })
  it('rounds once, at the end: fractional cents add up before rounding', () => {
    const v = stockValue([{ location_id: 'w', item_id: 'x', quantity: 3 }], new Map([['x', 0.5]]), locations)
    expect(v.totalCents).toBe(2)   // 1.5 cents rounds to 2
  })
  it('nothing in stock is $0 with no locations listed', () => {
    expect(stockValue([], costs, locations)).toEqual({ totalCents: 0, byLocation: [], noCost: [] })
  })
})
