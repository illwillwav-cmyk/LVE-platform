import { describe, expect, it } from 'vitest'
import { activeSpecialCosts, isExpired, phoenixDay, specialCostFor, specialCostMisses, type SpecialCostRow } from '@/lib/special-costs'

// 6 pm Nov 30 in Phoenix is already Dec 1 in UTC: expiry is by the Phoenix day, as in the database.
const today = new Date('2026-12-01T01:00:00Z')
const row = (over: Partial<SpecialCostRow> = {}): SpecialCostRow => ({
  customer_id: 'clover', item_id: 'cam', unit_cost_cents: 15000, supplier_id: null, note: '', expires_on: null,
  created_at: '', updated_at: '', ...over,
})

describe('special costs', () => {
  it('dates by Phoenix', () => expect(phoenixDay(today)).toBe('2026-11-30'))
  it('an expiry is the last day it counts', () => {
    expect(isExpired(row({ expires_on: '2026-11-30' }), today)).toBe(false)
    expect(isExpired(row({ expires_on: '2026-11-29' }), today)).toBe(true)
    expect(isExpired(row(), today)).toBe(false)
  })
  it('only the customer’s own unexpired cost applies (Review focus 2)', () => {
    const rows = [row(), row({ customer_id: 'other', item_id: 'nvr', unit_cost_cents: 9000 })]
    expect(specialCostFor('clover', 'cam', rows, today)).toBe(15000)
    expect(specialCostFor('other', 'cam', rows, today)).toBeNull()
    expect(specialCostFor('clover', 'nvr', rows, today)).toBeNull()
    expect(specialCostFor(null, 'cam', rows, today)).toBeNull()
    expect(specialCostFor('clover', 'cam', [row({ expires_on: '2026-11-01' })], today)).toBeNull()
    expect(activeSpecialCosts('clover', rows, today)).toEqual(new Map([['cam', 15000]]))
    expect(activeSpecialCosts('clover', [row({ expires_on: '2026-11-01' })], today).size).toBe(0)
  })
  it('flags only lines still at the catalog cost when the special cost is lower', () => {
    const lines = [
      { id: 'a', item_id: 'cam', unit_cost_cents: 20000, description: 'Dome' },     // catalog cost: flagged
      { id: 'b', item_id: 'cam', unit_cost_cents: 15000, description: 'Dome' },     // already special
      { id: 'c', item_id: null, unit_cost_cents: 20000, description: 'Free text' },
      { id: 'd', item_id: 'nvr', unit_cost_cents: 20000, description: 'NVR' },      // no special cost
      { id: 'e', item_id: 'cam', unit_cost_cents: 18000, description: 'Dome' },     // priced by hand: left alone
    ]
    const catalog = new Map([['cam', 20000], ['nvr', 20000]])
    expect(specialCostMisses(lines, catalog, new Map([['cam', 15000]]), []).map((m) => [m.line.id, m.cost, m.use])).toEqual([['a', 15000, 'special']])
    // a special cost above the catalog cost is not offered
    expect(specialCostMisses(lines, catalog, new Map([['cam', 25000]]), [])).toEqual([])
  })
  it('flags a line at another customer’s special cost after the customer changes (finding 3)', () => {
    const lines = [{ id: 'a', item_id: 'cam', unit_cost_cents: 15000, description: 'Dome' }]
    const catalog = new Map([['cam', 20000]])
    const others = [{ item_id: 'cam', unit_cost_cents: 15000 }]
    expect(specialCostMisses(lines, catalog, new Map(), others).map((m) => [m.cost, m.use])).toEqual([[20000, 'catalog']])
    expect(specialCostMisses(lines, catalog, new Map([['cam', 17000]]), others).map((m) => [m.cost, m.use])).toEqual([[17000, 'special']])
    // the line is this customer's own special cost: nothing to do
    expect(specialCostMisses(lines, catalog, new Map([['cam', 15000]]), others)).toEqual([])
    // a hand price no customer has: left alone
    expect(specialCostMisses([{ ...lines[0], unit_cost_cents: 16000 }], catalog, new Map(), others)).toEqual([])
  })
})
