import { describe, expect, it } from 'vitest'
import { fetchCrewCatalogItems, fetchInventoryStock, pickedPart, recordInventoryTransaction } from './inventory'

function pagedFake(prefix: string) {
  const ranges: [number, number][] = []
  const orders: [string, unknown][] = []
  const chain = {
    select: () => chain,
    order: (col: string, opts?: unknown) => { orders.push([col, opts]); return chain },
    range: async (from: number, to: number) => {
      ranges.push([from, to])
      const count = from === 0 ? 1000 : 5
      return { data: Array.from({ length: count }, (_, i) => ({ id: `${prefix}-${from + i}` })), error: null }
    },
  }
  return { chain, ranges, orders }
}

describe('fetchInventoryStock', () => {
  it('pages past 1,000 rows using fetchAll', async () => {
    const { chain, ranges, orders } = pagedFake('s')
    const db = { from: () => chain }

    const rows = await fetchInventoryStock(db as never)
    expect(rows).toHaveLength(1005)
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
    expect(orders.slice(0, 2)).toEqual([['updated_at', { ascending: false }], ['id', undefined]])
  })
})

describe('fetchCrewCatalogItems', () => {
  it('pages past 1,000 rows using fetchAll', async () => {
    const { chain, ranges, orders } = pagedFake('c')
    const db = { rpc: () => chain }

    const rows = await fetchCrewCatalogItems(db as never)
    expect(rows).toHaveLength(1005)
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
    expect(orders.slice(0, 2)).toEqual([['name', undefined], ['id', undefined]])
  })
})

// Parts used: recording the last of a part must not leave another part picked behind the tech's back.
describe('pickedPart', () => {
  const a = { id: 'a' }, b = { id: 'b' }
  it('is the first part until one is picked', () => expect(pickedPart([a, b], '')).toBe(a))
  it('is the picked part while it is there', () => expect(pickedPart([a, b], 'b')).toBe(b))
  it('is nothing once the picked part has run out here, never another part', () => expect(pickedPart([b], 'a')).toBeUndefined())
})

describe('recordInventoryTransaction', () => {
  it('sends the submission key, so a resend takes stock once', async () => {
    let args: Record<string, unknown> = {}
    const db = { rpc: async (_fn: string, a: Record<string, unknown>) => { args = a; return { data: {}, error: null } } }
    await recordInventoryTransaction(db as never, { type: 'consume', itemId: 'i', quantity: 1, fromLocationId: 'l', requestId: 'r1' })
    expect(args.p_request_id).toBe('r1')
  })
})
