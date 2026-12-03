import { describe, expect, it } from 'vitest'
import { fetchAllPurchaseOrders, fetchJobPurchaseOrders } from './purchasing'

describe('fetchAllPurchaseOrders', () => {
  it('pages past 1,000 rows and reads item_count from the embedded count', async () => {
    const ranges: [number, number][] = []
    const orders: [string, unknown][] = []
    let selected = ''
    const chain = {
      select: (s: string) => { selected = s; return chain },
      order: (col: string, opts?: unknown) => { orders.push([col, opts]); return chain },
      range: async (from: number, to: number) => {
        ranges.push([from, to])
        const count = from === 0 ? 1000 : 5
        return {
          data: Array.from({ length: count }, (_, i) => ({
            id: `po-${from + i}`,
            job: { id: `j-${from + i}`, job_number: `J-${from + i}`, phase_no: 1, title: 'Job', status: 'active', customer_name: 'Acme', site_address: '123 Main' },
            job_purchase_order_items: [{ count: (from + i) % 7 }],
          })),
          error: null,
        }
      },
    }
    const db = { from: () => chain }

    const rows = await fetchAllPurchaseOrders(db as never)
    expect(rows).toHaveLength(1005)
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
    expect(orders.slice(0, 2)).toEqual([['updated_at', { ascending: false }], ['id', undefined]])
    expect(selected).toContain('job_purchase_order_items(count)')
    expect(rows[3].item_count).toBe(3)
    expect(rows[1004].item_count).toBe(1004 % 7)
  })
})

describe('fetchJobPurchaseOrders', () => {
  it('reads every PO line of a big job, past the 1000-row page', async () => {
    const items = Array.from({ length: 1001 }, (_, i) => ({ id: `i${i}`, po_id: 'po1' }))
    // a query that ends in .range() pages; one that is awaited without it returns PostgREST's first 1000 rows
    const query = (rows: object[]) => {
      const q = {
        select: () => q, eq: () => q, order: () => q,
        range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }),
        then: (ok: (r: { data: object[]; error: null }) => unknown) => Promise.resolve({ data: rows.slice(0, 1000), error: null }).then(ok),
      }
      return q
    }
    const db = { from: (t: string) => query(t === 'job_purchase_orders' ? [{ id: 'po1' }] : items) }
    const pos = await fetchJobPurchaseOrders(db as unknown as Parameters<typeof fetchJobPurchaseOrders>[0], 'j1')
    expect(pos[0].items).toHaveLength(1001)
  })
})
