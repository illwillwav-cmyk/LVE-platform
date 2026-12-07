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

describe('parsePastedLines (Receive items: paste from a spreadsheet or packing slip)', () => {
  it('reads PART#, tab or comma, QTY per line, skipping blank lines', async () => {
    const { parsePastedLines } = await import('./inventory')
    expect(parsePastedLines('DC-1\t4\n\nJ6, 10\r\n  AX 200 ,2.5  ')).toEqual([
      { part: 'DC-1', qty: 4 }, { part: 'J6', qty: 10 }, { part: 'AX 200', qty: 2.5 },
    ])
  })
  it('a line with no quantity is one; a bad quantity is kept as null so the row is flagged', async () => {
    const { parsePastedLines } = await import('./inventory')
    expect(parsePastedLines('DC-1\nJ6\tabc\nX1,0\nX2,-3')).toEqual([
      { part: 'DC-1', qty: 1 }, { part: 'J6', qty: null }, { part: 'X1', qty: null }, { part: 'X2', qty: null },
    ])
  })
  it('drops a spreadsheet header row', async () => {
    const { parsePastedLines } = await import('./inventory')
    expect(parsePastedLines('Part #\tQty\nDC-1\t4')).toEqual([{ part: 'DC-1', qty: 4 }])
    expect(parsePastedLines('SKU,Quantity\nDC-1,4')).toEqual([{ part: 'DC-1', qty: 4 }])
  })
  it('nothing pasted, nothing read', async () => {
    const { parsePastedLines } = await import('./inventory')
    expect(parsePastedLines('  \n\t\n')).toEqual([])
  })
})

describe('matchPart (a typed, scanned or pasted part number)', () => {
  const items = [
    { id: 'a', part_number: 'DC-1' },
    { id: 'b', part_number: 'J6' },
    { id: 'c', part_number: 'TWIN' },
    { id: 'd', part_number: 'twin' },
    { id: 'e', part_number: '' },
  ]
  const vendor = [{ item_id: 'b', vendor_part_number: 'ADX-J6-BLU' }, { item_id: 'a', vendor_part_number: '' }]
  it('matches the part number, ignoring case, spaces and dashes', async () => {
    const { matchPart } = await import('./inventory')
    expect(matchPart('dc-1', items)?.id).toBe('a')
    expect(matchPart(' DC1 ', items)?.id).toBe('a')
    expect(matchPart('j 6', items)?.id).toBe('b')
  })
  it('falls back to a vendor part number', async () => {
    const { matchPart } = await import('./inventory')
    expect(matchPart('adx j6 blu', items, vendor)?.id).toBe('b')
  })
  it('two items with the same part number, a blank or an unknown part: no match', async () => {
    const { matchPart } = await import('./inventory')
    expect(matchPart('twin', items)).toBeUndefined()
    expect(matchPart('', items, vendor)).toBeUndefined()
    expect(matchPart('nope', items, vendor)).toBeUndefined()
  })
})

describe('receiveInventory', () => {
  it('sends every line to receive_inventory in one call and gives back the count', async () => {
    const { receiveInventory } = await import('./inventory')
    const calls: unknown[] = []
    const db = { rpc: async (fn: string, args: unknown) => { calls.push([fn, args]); return { data: 2, error: null } } }
    expect(await receiveInventory(db as never, 'loc', [{ itemId: 'a', quantity: 4, bin: ' A1 ' }, { itemId: 'b', quantity: 1, bin: '' }])).toBe(2)
    expect(calls).toEqual([['receive_inventory', { p_location: 'loc', p_lines: [{ item_id: 'a', quantity: 4, bin: 'A1' }, { item_id: 'b', quantity: 1, bin: '' }] }]])
  })
  it('passes the refusal through', async () => {
    const { receiveInventory } = await import('./inventory')
    const db = { rpc: async () => ({ data: null, error: { message: 'Line 2: unknown item' } }) }
    await expect(receiveInventory(db as never, 'loc', [{ itemId: 'a', quantity: 1, bin: '' }])).rejects.toMatchObject({ message: 'Line 2: unknown item' })
  })
})
