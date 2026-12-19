import { describe, expect, it } from 'vitest'
import { nextVisitDays, poLate } from '@/lib/po-late'

const today = '2026-12-15'
describe('poLate', () => {
  it('a PO not yet arrived that is expected on or after the job\'s next visit is Late', () => {
    expect(poLate({ status: 'ordered', expected_date: '2026-12-18' }, '2026-12-17', today)).toBe(true)
    expect(poLate({ status: 'po_issued', expected_date: '2026-12-17' }, '2026-12-17', today)).toBe(true)
    expect(poLate({ status: 'ordered', expected_date: '2026-12-16' }, '2026-12-17', today)).toBe(false)
  })
  it('a PO past its expected day and not arrived is Late, visit or not', () =>
    expect(poLate({ status: 'ordered', expected_date: '2026-12-14' }, null, today)).toBe(true))
  it('with no expected day it is Late only when the visit is within two days', () => {
    expect(poLate({ status: 'waiting_po', expected_date: null }, '2026-12-17', today)).toBe(true)
    expect(poLate({ status: 'waiting_po', expected_date: null }, '2026-12-18', today)).toBe(false)
    expect(poLate({ status: 'waiting_po', expected_date: null }, null, today)).toBe(false)
  })
  it('an arrived or picked-up PO is never Late', () => {
    for (const status of ['received_shop', 'ready_pickup', 'pushed_site', 'picked_up', 'on_site'])
      expect(poLate({ status, expected_date: '2026-12-01' }, '2026-12-15', today)).toBe(false)
  })
})

it('nextVisitDays keeps each job\'s earliest visit, as an Arizona day', () =>
  expect(nextVisitDays([
    { job_id: 'j1', starts_at: '2026-12-20T15:00:00Z' }, { job_id: 'j1', starts_at: '2026-12-17T05:00:00Z' },
    { job_id: 'j2', starts_at: '2026-12-16T15:00:00Z' },
  ])).toEqual(new Map([['j1', '2026-12-16'], ['j2', '2026-12-16']])))
