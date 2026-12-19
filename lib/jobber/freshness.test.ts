import { describe, expect, it } from 'vitest'
import { jobberDataAsOf } from './freshness'

const now = Date.parse('2026-12-19T20:00:00Z')

describe('jobberDataAsOf', () => {
  it('is as old as the older of customers and the jobs list; job details are shown on their own', () => {
    expect(jobberDataAsOf({ customersSyncedAt: '2026-12-19T19:00:00Z', jobsSyncedAt: '2026-12-19T18:00:00Z', detailsSyncedAt: '2026-12-15T19:30:00Z' }, now))
      .toEqual({ asOf: '2026-12-19T18:00:00.000Z', stale: false, detailsAsOf: '2026-12-15T19:30:00Z' })
  })
  it('is stale once over 24 hours old', () => {
    expect(jobberDataAsOf({ customersSyncedAt: '2026-12-19T19:00:00Z', jobsSyncedAt: '2026-12-18T19:59:00Z', detailsSyncedAt: '2026-12-19T19:30:00Z' }, now).stale).toBe(true)
  })
  it('old job details alone do not turn it red (a details round takes days)', () => {
    expect(jobberDataAsOf({ customersSyncedAt: '2026-12-19T19:00:00Z', jobsSyncedAt: '2026-12-19T19:00:00Z', detailsSyncedAt: null }, now))
      .toEqual({ asOf: '2026-12-19T19:00:00.000Z', stale: false, detailsAsOf: null })
  })
  it('is stale with no date while customers or jobs were never imported', () => {
    expect(jobberDataAsOf({ customersSyncedAt: '2026-12-19T19:00:00Z', jobsSyncedAt: null, detailsSyncedAt: null }, now)).toEqual({ asOf: null, stale: true, detailsAsOf: null })
  })
})
