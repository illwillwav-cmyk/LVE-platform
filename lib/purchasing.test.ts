import { describe, expect, it } from 'vitest'
import { fetchAllPurchaseOrders } from './purchasing'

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
