import { describe, expect, it } from 'vitest'
import { PO_STATUSES, PO_STEPS, bomLinePo, fetchAllPurchaseOrders, fetchJobPurchaseOrders, poLogistics, poStep, poStepChoices, poTone } from './purchasing'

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

describe('poTone', () => {
  it('poTone covers every PO_STATUSES value and falls back to todo', () => {
    expect(Object.fromEntries(PO_STATUSES.map((s) => [s.value, poTone(s.value)]))).toEqual({
      waiting_po: 'todo', po_issued: 'scheduled', ordered: 'scheduled', received_shop: 'prog', ready_pickup: 'prog',
      pushed_site: 'prog', picked_up: 'done', on_site: 'done',
    })
    expect(poTone('mystery')).toBe('todo')
  })
})

describe('PO steps', () => {
  it('every status sits on exactly one step', () => {
    const all = PO_STEPS.flatMap((s) => s.statuses)
    expect([...all].sort()).toEqual(PO_STATUSES.map((s) => s.value).sort())
    expect(poStep('ordered')).toBe('sent')
    expect(poStep('mystery')).toBe('not_sent')
  })
  it('offers Delivered to site for site delivery, the shop steps for pickup', () => {
    const site = poStepChoices('site_delivery').map((c) => c.label)
    expect(site).toContain('Delivered to site')
    expect(site).not.toContain('Arrived at shop')
    expect(poStepChoices('pickup').map((c) => c.label)).toEqual(['Not sent', 'Sent', 'Arrived at shop', 'Ready for pickup', 'Picked up', 'On site'])
  })
})

describe('poLogistics', () => {
  const base = { status: 'po_issued', po_number: '10482', sent_on: '2026-12-06', sent_how: null, carrier: '', tracking_number: '', expected_date: null,
    pickup_location: '', pickup_ready_at: null, pickup_ref: '' }
  it('is empty until sent', () => expect(poLogistics({ ...base, sent_on: null })).toBe(''))
  it('is empty once set back to Not sent', () => expect(poLogistics({ ...base, status: 'waiting_po', sent_how: 'pickup' })).toBe(''))
  it('reads a pickup', () => expect(poLogistics({ ...base, sent_how: 'pickup', pickup_location: 'Anixter Tempe',
    pickup_ready_at: new Date(2026, 11, 8, 7, 0).toISOString(), pickup_ref: '88123' }))
    .toBe('PO 10482 sent Dec 6 · Pickup at Anixter Tempe, ready Tue Dec 8 7:00 AM, order #88123'))
  it('reads a shipment', () => expect(poLogistics({ ...base, sent_how: 'shipping', carrier: 'UPS', tracking_number: '1Z999',
    expected_date: '2026-12-09' })).toBe('PO 10482 sent Dec 6 · Shipping UPS 1Z999, expected Dec 9'))
  it('drops empty parts and never shifts the date a day (a date, read as local)', () => {
    expect(poLogistics({ ...base, sent_how: 'shipping' })).toBe('PO 10482 sent Dec 6 · Shipping')
    expect(poLogistics({ ...base, sent_how: 'pickup' })).toBe('PO 10482 sent Dec 6 · Pickup')
  })
})

describe('bomLinePo', () => {
  const po = (status: string, items: object[]) => ({ id: status, status, items }) as never
  const line = { item_id: null, manufacturer: 'Axis', part_number: 'P1', description: 'Dome camera', unit: 'ea' }
  it('finds a draft PO, but a sent PO first', () => {
    expect(bomLinePo({ ...line, item_id: 'i1' }, [po('waiting_po', [{ item_id: 'i1' }])])?.id).toBe('waiting_po')
    expect(bomLinePo({ ...line, item_id: 'i1' }, [po('waiting_po', [{ item_id: 'i1' }]), po('po_issued', [{ item_id: 'i1' }])])?.id).toBe('po_issued')
  })
  it('matches on the item', () =>
    expect(bomLinePo({ ...line, item_id: 'i1' }, [po('ordered', [{ ...line, item_id: 'i1', description: 'other' }])])?.id).toBe('ordered'))
  it('matches a no-item line on all four text fields, not description alone', () => {
    expect(bomLinePo(line, [po('po_issued', [{ ...line }])])?.id).toBe('po_issued')
    expect(bomLinePo(line, [po('po_issued', [{ ...line, part_number: 'P2' }])])).toBeNull()
  })
})
