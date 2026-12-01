import { describe, expect, it } from 'vitest'
import {
  ARRIVED,
  fetchPoMoneyByPo,
  poLineMoney,
  poMailto,
  sumMoney,
  ZERO_MONEY,
} from './po-cost'

const line = (ordered: number, received = 0) => ({
  quantity_ordered: ordered,
  quantity_received: received,
  item_id: 'item-1',
})

describe('poLineMoney & sumMoney', () => {
  it('commits nothing while waiting_po', () => {
    expect(poLineMoney('waiting_po', line(10, 0), 1000)).toEqual({
      orderedCents: 10000,
      committedCents: 0,
      receivedCents: 0,
      noCostLines: 0,
    })
  })

  it('commits full ordered when po_issued and unreceived', () => {
    expect(poLineMoney('po_issued', line(10, 0), 1000)).toEqual({
      orderedCents: 10000,
      committedCents: 10000,
      receivedCents: 0,
      noCostLines: 0,
    })
  })

  it('commits only the unreceived remainder on a partly received ordered PO', () => {
    expect(poLineMoney('ordered', line(10, 4), 1000)).toEqual({
      orderedCents: 10000,
      committedCents: 6000,
      receivedCents: 4000,
      noCostLines: 0,
    })
  })

  it('clamps over-received committed cost to 0, never negative', () => {
    expect(poLineMoney('ordered', line(5, 7), 1000)).toEqual({
      orderedCents: 5000,
      committedCents: 0,
      receivedCents: 7000,
      noCostLines: 0,
    })
  })

  it('treats all ARRIVED statuses as received with 0 committed even when quantity_received is 0', () => {
    expect(ARRIVED).toEqual(['received_shop', 'ready_pickup', 'pushed_site', 'picked_up', 'on_site'])
    for (const status of ARRIVED) {
      expect(poLineMoney(status, line(4, 0), 2500)).toEqual({
        orderedCents: 10000,
        committedCents: 0,
        receivedCents: 10000,
        noCostLines: 0,
      })
    }
  })

  it('rounds fractional unit costs per line (1250.5 * 3 = 3752)', () => {
    expect(poLineMoney('po_issued', line(3, 0), 1250.5)).toEqual({
      orderedCents: 3752,
      committedCents: 3752,
      receivedCents: 0,
      noCostLines: 0,
    })
  })

  it('counts null or 0 unit cost as a noCostLine', () => {
    expect(poLineMoney('ordered', line(5, 0), null)).toEqual({
      orderedCents: 0,
      committedCents: 0,
      receivedCents: 0,
      noCostLines: 1,
    })
    expect(poLineMoney('ordered', line(5, 0), 0).noCostLines).toBe(1)
  })

  it('sums money lists and returns ZERO_MONEY for an empty list', () => {
    expect(sumMoney([])).toEqual(ZERO_MONEY)
    expect(sumMoney([
      { orderedCents: 1000, committedCents: 600, receivedCents: 400, noCostLines: 0 },
      { orderedCents: 0, committedCents: 0, receivedCents: 0, noCostLines: 1 },
    ])).toEqual({
      orderedCents: 1000,
      committedCents: 600,
      receivedCents: 400,
      noCostLines: 1,
    })
  })
})

describe('poMailto', () => {
  it('encodes address, subject (including &), and body with optional expectedDate', () => {
    const url = poMailto({
      vendorEmail: 'orders@adi.test',
      poNumber: 'PO-101',
      companyName: 'Acme & Sons',
      jobLabel: 'J-1001',
      shipTo: '123 Main St',
      expectedDate: '2026-12-01',
    })
    expect(url.startsWith('mailto:orders%40adi.test?subject=')).toBe(true)
    const params = new URLSearchParams(url.split('?')[1])
    expect(params.get('subject')).toBe('Purchase order PO-101 from Acme & Sons')
    expect(params.get('body')).toBe(
      'Please find purchase order PO-101 attached.\nJob: J-1001. Ship to: 123 Main St.\nNeeded by 2026-12-01.',
    )
  })

  it('omits Needed by line when expectedDate is null and allows blank email', () => {
    const url = poMailto({
      vendorEmail: '',
      poNumber: 'PO-202',
      companyName: 'Acme',
      jobLabel: 'J-1002',
      shipTo: 'Will call',
      expectedDate: null,
    })
    expect(url.startsWith('mailto:?subject=')).toBe(true)
    const params = new URLSearchParams(url.split('?')[1])
    expect(params.get('body')).toBe('Please find purchase order PO-202 attached.\nJob: J-1002. Ship to: Will call.')
  })
})

describe('fetchPoMoneyByPo', () => {
  it('rolls up ordered/committed/received totals per PO across pages', async () => {
    const tables: Record<string, unknown[]> = {
      job_purchase_orders: [{ id: 'po1', job_id: 'j1', status: 'ordered' }],
      job_purchase_order_items: [
        { id: 'i1', po_id: 'po1', job_id: 'j1', item_id: 'cat1', quantity_ordered: 4, quantity_received: 1 },
        { id: 'i2', po_id: 'po1', job_id: 'j1', item_id: null, quantity_ordered: 2, quantity_received: 0 },
      ],
      job_purchase_order_item_costs: [{ po_item_id: 'i1', unit_cost_cents: 500 }],
    }
    const db = {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          order: () => chain,
          range: async () => ({ data: tables[table] ?? [], error: null }),
        }
        return chain
      },
    }
    const byPo = await fetchPoMoneyByPo(db as never)
    expect(byPo.po1).toEqual({
      orderedCents: 2000,
      committedCents: 1500,
      receivedCents: 500,
      noCostLines: 1,
    })
  })
})
