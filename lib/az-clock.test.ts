import { expect, test } from 'vitest'
import {
  addCalendarDays, azMidnight, fromPhoenixInput, phoenixClockText, phoenixDay, phoenixHhmm, phoenixInput, phoenixTime,
} from '@/lib/az-clock'

// 11:30 pm Tuesday Dec 1 in Phoenix is already Wednesday Dec 2 in UTC (and on a server or device set to UTC).
const lateTuesday = new Date('2026-12-02T06:30:00Z')
// Just after midnight UTC Dec 2 is still 5:05 pm Tuesday Dec 1 in Phoenix.
const justAfterUtcMidnight = new Date('2026-12-02T00:05:00Z')

test('at 11:30 pm Phoenix it is still that day in Phoenix, though UTC has moved on', () => {
  expect(lateTuesday.toISOString().slice(0, 10)).toBe('2026-12-02')
  expect(phoenixDay(lateTuesday)).toBe('2026-12-01')
  expect(phoenixHhmm(lateTuesday)).toBe('23:30')
  expect(phoenixInput(lateTuesday)).toBe('2026-12-01T23:30')
  expect(phoenixClockText(lateTuesday)).toBe('11:30 pm')
})

test('just after midnight UTC it is the afternoon before in Phoenix', () => {
  expect(phoenixDay(justAfterUtcMidnight)).toBe('2026-12-01')
  expect(phoenixHhmm(justAfterUtcMidnight)).toBe('17:05')
})

test('a Phoenix day starts at 7 am UTC, all year (no daylight saving)', () => {
  expect(azMidnight('2026-12-01').toISOString()).toBe('2026-12-01T07:00:00.000Z')
  expect(azMidnight('2026-07-01').toISOString()).toBe('2026-07-01T07:00:00.000Z')
  expect(phoenixTime('2026-12-01', 23, 30).toISOString()).toBe(lateTuesday.toISOString())
})

test('datetime-local values round-trip on Phoenix time; a zoned value is read as it is', () => {
  expect(fromPhoenixInput('2026-12-01T23:30').toISOString()).toBe(lateTuesday.toISOString())
  expect(fromPhoenixInput(phoenixInput(justAfterUtcMidnight)).toISOString()).toBe(justAfterUtcMidnight.toISOString())
  expect(fromPhoenixInput('2026-12-02T06:30:00.000Z').toISOString()).toBe(lateTuesday.toISOString())
})

test('calendar days add across month and year ends', () => {
  expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28')
})
