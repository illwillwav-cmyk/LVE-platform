import { describe, expect, it } from 'vitest'
import { checkoutReport, checkoutSendPlan, checkoutTimeProblem, LEFT_AT_EMPTY, leavingNowAt, STALE_LEAVING_NOW } from '@/lib/checkout'

// Mon 2026-12-14 7:00 am Arizona
const entry = { started_at: '2026-12-14T07:00:00-07:00', ended_at: null }
const tueMorning = new Date('2026-12-15T08:00:00-07:00')
const monAfternoon = new Date('2026-12-14T15:00:00-07:00')

describe('checkoutTimeProblem', () => {
  it('blocks "Leaving now" on a forgotten (stale) check-in', () => {
    expect(checkoutTimeProblem(entry, null, tueMorning)).toBe(STALE_LEAVING_NOW)
  })
  it('allows "Leaving now" on a normal visit', () => {
    expect(checkoutTimeProblem(entry, null, monAfternoon)).toBeNull()
  })
  it('blocks a cleared leave-time field with a clear message', () => {
    expect(checkoutTimeProblem(entry, '', monAfternoon)).toBe(LEFT_AT_EMPTY)
  })
  it('accepts a real leave time on a stale visit', () => {
    expect(checkoutTimeProblem(entry, '2026-12-14T16:00', tueMorning)).toBeNull()
  })
  it('still rejects a leave time over 16 h', () => {
    expect(checkoutTimeProblem(entry, '2026-12-15T08:00', tueMorning)).toMatch(/16 hours/)
  })
})

describe('checkoutReport', () => {
  it('dates the report by the day the visit started, not the day it was sent', () => {
    const late = { started_at: '2026-12-14T22:00:00-07:00' }
    expect(checkoutReport(late.started_at, new Date('2026-12-15T01:30:00-07:00'))).toEqual({ reportDate: '2026-12-14', hours: 3.5 })
  })
  it('a fixed forgotten check-out reports the real hours on the start day', () => {
    expect(checkoutReport(entry.started_at, new Date('2026-12-14T16:00:00-07:00'))).toEqual({ reportDate: '2026-12-14', hours: 9 })
  })
})

describe('stale "Leaving now" message', () => {
  it('tells the tech which button to tap, with the real threshold', () => {
    expect(STALE_LEAVING_NOW).toBe('You checked in over 16 hours ago. Tap I left earlier and enter the time you left.')
  })
})

describe('leavingNowAt', () => {
  it('is the first Send on a retry, else now', () => {
    expect(leavingNowAt('2026-12-14T15:00:00-07:00', tueMorning).getTime()).toBe(monAfternoon.getTime())
    expect(leavingNowAt(undefined, tueMorning)).toBe(tueMorning)
  })
})

describe('checkoutSendPlan', () => {
  it('blocks a stale "Leaving now" on Send', () => {
    expect(checkoutSendPlan(entry, null, undefined, tueMorning)).toEqual({ problem: STALE_LEAVING_NOW })
  })
  it('a retry of a Send made in time is judged at the first Send, not now', () => {
    const plan = checkoutSendPlan(entry, null, monAfternoon.toISOString(), tueMorning)
    expect(plan).toEqual({ problem: null, sentAt: monAfternoon.toISOString(), leftAt: monAfternoon.toISOString(), reportDate: '2026-12-14', hours: 8 })
  })
  it('dates the report by the visit start day when sent after midnight', () => {
    const late = { started_at: '2026-12-14T22:00:00-07:00', ended_at: null }
    const plan = checkoutSendPlan(late, null, undefined, new Date('2026-12-15T01:30:00-07:00'))
    expect(plan).toMatchObject({ problem: null, reportDate: '2026-12-14', hours: 3.5 })
  })
  it('uses the entered leave time for the report', () => {
    expect(checkoutSendPlan(entry, '2026-12-14T16:00', undefined, tueMorning)).toMatchObject({ problem: null, leftAt: '2026-12-14T16:00', reportDate: '2026-12-14', hours: 9 })
  })
})
