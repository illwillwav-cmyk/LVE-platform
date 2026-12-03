import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, it } from 'vitest'
import type { Database } from './database.types'
import { addEntry, CHECK_IN_REFUSED, checkIn, checkOut, checkOutTap, CLOCK_WRONG, dayRows, describeChange, fetchDayTime, elapsedLabel, entryHours, entryProblem,
  hoursDiffer, hoursOn, isStale, keptCheckIn, leftAtProblem, officeTag, prefillHours, saveEntry, STALE_CHECK_OUT, TIME_MUTATION,
  TIME_OVERLAP, type TimeChange, type TimeEntry } from './time'

// Local time, so the tests pass in any time zone.
const at = (d: number, h: number, m = 0) => new Date(Date.UTC(2026, 10, d, h + 7, m))   // Arizona time (UTC-7), on any machine
const span = (start: Date, end: Date | null) => ({ started_at: start.toISOString(), ended_at: end?.toISOString() ?? null })

// A hand-rolled fake that behaves like the database where lib/time cares: the primary key refuses a second row with
// the same id, check_out closes an open entry and answers null for anything else.
type Row = Record<string, unknown>
type Failure = { code?: string; message: string }
let stored: Row[]
let calls: unknown[]
let rpcCalls: unknown[]
let abortSignals: AbortSignal[]
let failure: Failure | null   // the next insert or check_out is refused with this
const fail = (e: Failure) => { failure = e }
const open = (id: string, job_id = 'j') => ({ id, job_id, user_id: 'u', ended_at: null })

function answer(run: () => { data: unknown; error: Failure | null }) {
  const b = {
    select: () => b,
    abortSignal: (s: AbortSignal) => { abortSignals.push(s); return b },
    single: async () => run(),
    then: (done: (r: unknown) => unknown, failed: (e: unknown) => unknown) => Promise.resolve().then(run).then(done, failed),
  }
  return b
}
const db = {
  from: (table: string) => ({
    insert: (row: Row) => answer(() => {
      calls.push({ table, op: 'insert', row })
      if (failure) return { data: null, error: failure }
      if (stored.some((r) => r.id === row.id)) return { data: null, error: { code: '23505', message: 'duplicate key value' } }
      stored.push({ ...row, user_id: 'u', ended_at: null })
      return { data: stored.at(-1), error: null }
    }),
    update: (row: Row) => ({ eq: () => answer(() => {
      calls.push({ table, op: 'update', row })
      return failure ? { data: null, error: failure } : { data: [{ id: 'e1' }], error: null }
    }) }),
    select: () => {
      const wanted: ((r: Row) => boolean)[] = []
      const q = {
        eq: (column: string, value: unknown) => { wanted.push((r) => r[column] === value); return q },
        is: (column: string, value: null) => { wanted.push((r) => r[column] === value); return q },
        gte: (column: string, value: string) => { wanted.push((r) => String(r[column]) >= value); return q },
        lt: (column: string, value: string) => { wanted.push((r) => String(r[column]) < value); return q },
        order: () => q,
        range: async () => ({ data: stored.filter((r) => wanted.every((w) => w(r))), error: null }),
        abortSignal: (s: AbortSignal) => { abortSignals.push(s); return q },
        maybeSingle: async () => ({ data: stored.find((r) => wanted.every((w) => w(r))) ?? null, error: null }),
      }
      return q
    },
  }),
  rpc: (fn: string, args: { p_entry_id: string; p_left_at?: string }) => answer(() => {
    rpcCalls.push({ fn, args })
    if (failure) return { data: null, error: failure }
    const entry = stored.find((r) => r.id === args.p_entry_id && r.ended_at === null)
    if (entry) entry.ended_at = args.p_left_at ?? 'the database clock'
    return { data: entry ?? null, error: null }
  }),
} as unknown as SupabaseClient<Database>

beforeEach(() => { stored = []; calls = []; rpcCalls = []; abortSignals = []; failure = null })

it('counts a closed visit and a running one', () => { expect(entryHours(span(at(14, 7), at(14, 11, 30)), at(14, 18))).toBe(4.5)
  expect(entryHours(span(at(14, 12), null), at(14, 14, 15))).toBe(2.25) })
// Review Focus 6
it('a stale check-in counts for nothing until it is closed', () => { const e = span(at(14, 7), null)
  expect(isStale(e, at(14, 22, 59))).toBe(false); expect(isStale(e, at(15, 9))).toBe(true); expect(entryHours(e, at(15, 9))).toBe(0)
  expect(hoursOn([e], '2026-11-14', at(15, 9))).toBe(0) })
it('adds up one day on this device’s calendar, lunch break and all', () =>
  expect(hoursOn([span(at(14, 7), at(14, 11, 30)), span(at(14, 12, 15), at(14, 16)), span(at(13, 8), at(13, 12))], '2026-11-14', at(14, 18))).toBe(8.25))
it('a visit past midnight belongs to the day it started', () => { const e = span(at(14, 20), at(15, 2))
  expect(hoursOn([e], '2026-11-14', at(15, 9))).toBe(6); expect(hoursOn([e], '2026-11-15', at(15, 9))).toBe(0) })
it('pre-fills to a quarter hour and leaves a zero blank', () => { expect(prefillHours(4.6)).toBe(4.5); expect(prefillHours(0.13)).toBe(0.25); expect(prefillHours(0.05)).toBeNull() })
it('says when the report and the clock disagree by more than a quarter hour', () => { expect(hoursDiffer(6, 4.5)).toBe(true); expect(hoursDiffer(4.75, 4.5)).toBe(false); expect(hoursDiffer(4.5, 4.6)).toBe(false) })
it('labels elapsed time', () => { expect(elapsedLabel(at(14, 7).toISOString(), at(14, 7, 7))).toBe('7 min'); expect(elapsedLabel(at(14, 7).toISOString(), at(14, 9, 5))).toBe('2 h 05 min') })
it('checks the time a tech says they left', () => { const e = span(at(13, 7), null); const now = at(14, 9)
  expect(leftAtProblem(e, at(13, 6, 59), now)).toMatch(/before you checked in/); expect(leftAtProblem(e, at(14, 9, 1), now)).toMatch(/not happened/)
  expect(leftAtProblem(e, at(13, 23, 1), now)).toMatch(/16 hours/); expect(leftAtProblem(e, at(13, 15, 30), now)).toBeNull() })

it('sends only its id, the job and the task; the database stamps the rest', async () => { await checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })
  expect(calls).toEqual([{ table: 'time_entries', op: 'insert', row: { id: 'e1', job_id: 'j', task_id: null } }]) })
it('a retried check-in with the same id is one entry', async () => {
  stored = [open('e1')]   // the earlier try landed, so this insert is refused with 23505
  expect((await checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).id).toBe('e1'); expect(stored).toHaveLength(1) })
it('a check-in id seen open is spent, so checking in again after a check-out is a new entry', async () => {
  let attempt: { id: string } | null = { id: 'e1' }
  stored = [open('e1')]   // the try landed, its answer was lost, and the re-read shows the entry: Retry is never tapped
  expect(keptCheckIn(attempt, null)).toBe(attempt); expect(keptCheckIn(attempt, open('e0'))).toBe(attempt)   // outcome unknown: kept
  attempt = keptCheckIn(attempt, open('e1')); expect(attempt).toBeNull()
  await checkOut(db, 'e1')
  expect((await checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).ended_at).not.toBeNull()   // why the id must go: re-sent, it only finds the closed visit
  expect((await checkIn(db, 'u', { id: attempt?.id ?? 'e2', jobId: 'j', taskId: null })).id).toBe('e2'); expect(stored).toHaveLength(2) })
// The try landed with its answer lost, and the entry was closed before the page saw it open: Retry is that visit, done.
it('a retried check-in whose entry was already closed is that closed visit, not an error or a new visit', async () => {
  stored = [{ ...open('e1'), ended_at: at(14, 15).toISOString() }, open('e0', 'j0')]   // and now checked in somewhere else
  expect(await checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).toMatchObject({ id: 'e1', ended_at: at(14, 15).toISOString() })
  expect(stored).toHaveLength(2) })
it('says where the tech is already checked in', async () => {
  stored = [open('e0', 'j0')]; fail({ code: '23P01', message: 'conflicting key value violates exclusion constraint "time_entries_no_overlap"' })
  await expect(checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).rejects.toMatchObject({ entry: { id: 'e0', job_id: 'j0' } }) })
it('a refused check-in says why in plain words', async () => {
  fail({ code: '42501', message: 'new row violates row-level security policy' })
  await expect(checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).rejects.toThrow(CHECK_IN_REFUSED) })
it('a dropped connection is said plainly, never the raw error', async () => {
  fail({ message: 'TypeError: Failed to fetch' })
  await expect(checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null })).rejects.toThrow('Couldn’t check in. Check your connection and try again.') })
it('checks out at the server’s clock unless a time is given', async () => {
  stored = [open('e1')]
  await checkOut(db, 'e1'); await checkOut(db, 'e1', at(14, 15, 30))
  expect(rpcCalls).toEqual([{ fn: 'check_out', args: { p_entry_id: 'e1' } }, { fn: 'check_out', args: { p_entry_id: 'e1', p_left_at: at(14, 15, 30).toISOString() } }]) })
it('a check-out that changed nothing is fine when the entry is already closed', async () => {
  stored = [{ ...open('e1'), ended_at: at(14, 15).toISOString() }]   // check_out answers null; the entry read by id is closed
  expect((await checkOut(db, 'e1')).ended_at).not.toBeNull() })
it('and an error when the entry is gone', async () => expect(checkOut(db, 'e1')).rejects.toThrow(/no longer exists/))
it('asks for the leaving time when the check-in is too old to close at "now"', async () => {
  fail({ code: '23514', message: 'new row for relation "time_entries" violates check constraint "time_entries_max_length"' })
  await expect(checkOut(db, 'e1')).rejects.toThrow(STALE_CHECK_OUT) })
it('tells the three refusals of a typed leaving time apart by the constraint named', async () => {
  fail({ code: '23514', message: 'new row … violates check constraint "time_entries_end_after_start"' })
  await expect(checkOut(db, 'e1', at(14, 6))).rejects.toThrow('That is before you checked in.')
  fail({ code: '23514', message: 'new row … violates check constraint "time_entries_max_length"' })
  await expect(checkOut(db, 'e1', at(15, 9))).rejects.toThrow(/16 hours at most/)
  fail({ code: '23514', message: 'the time you left cannot be in the future' })
  await expect(checkOut(db, 'e1', at(14, 23))).rejects.toThrow('That time has not happened yet.')
  fail({ code: '23514', message: 'some other check' })
  await expect(checkOut(db, 'e1', at(14, 15))).rejects.toThrow('Couldn’t check out. Try again.') })
// Review Focus 6: no signal
it('a first check-out tap is the server’s clock', async () => { stored = [open('e1')]; await checkOutTap(db, 'e1', at(14, 15), true)
  expect(rpcCalls).toEqual([{ fn: 'check_out', args: { p_entry_id: 'e1' } }]) })
it('a retried check-out sends the time of the first tap, not the time of the retry', async () => { stored = [open('e1')]; await checkOutTap(db, 'e1', at(14, 15), false)
  expect(rpcCalls).toEqual([{ fn: 'check_out', args: { p_entry_id: 'e1', p_left_at: at(14, 15).toISOString() } }]) })
it('a retried tap the server calls the future means the phone’s clock is wrong', async () => {
  fail({ code: '23514', message: 'the time you left cannot be in the future' })
  await expect(checkOutTap(db, 'e1', at(14, 15), false)).rejects.toThrow(CLOCK_WRONG) })
it('check-in and check-out are never queued for later', () => expect(TIME_MUTATION).toEqual({ networkMode: 'always', retry: false }))
it('times out instead of hanging', async () => { await checkIn(db, 'u', { id: 'e1', jobId: 'j', taskId: null }); await checkOut(db, 'e1')
  expect(abortSignals).toHaveLength(2) })   // the fake records each .abortSignal(…) it is handed
it('tags what the office did for the tech to read', () => { expect(officeTag({ corrected_at: null, correction_note: '' })).toBeNull()
  expect(officeTag({ corrected_at: 'x', correction_note: '' })).toBe('Entered by the office')
  expect(officeTag({ corrected_at: 'x', correction_note: ' forgot to tap ' })).toBe('Corrected by the office: forgot to tap') })

// The office's side (Task 13)
const entry = (user: string, start: Date, end: Date | null) => ({ ...span(start, end), id: crypto.randomUUID(), job_id: 'j', user_id: user, user_name: user }) as TimeEntry
const report = (user: string, date: string, hours: number) => ({ author_id: user, author_name: user, report_date: date, hours })
const change = (action: string, who: string, old_row: Row | null, new_row: Row | null) => ({ action, changed_by_name: who, old_row, new_row }) as TimeChange

it('gives one row per person per day with time on site beside what they reported', () => {
  const rows = dayRows([entry('t', at(14, 7), at(14, 11, 30)), entry('t', at(14, 12), at(14, 16)), entry('t2', at(14, 8), null), entry('t', at(13, 8), at(13, 12))],
    [report('t', '2026-11-14', 10), report('t', '2026-11-13', 4)], at(14, 10))
  expect(rows.map((r) => [r.day, r.userId, r.onSite, r.reported, r.differs, r.open])).toEqual([
    ['2026-11-14', 't', 8.5, 10, true, false], ['2026-11-14', 't2', 2, null, false, true], ['2026-11-13', 't', 4, 4, false, false]]) })
it('shows a report filed with no check-in', () => expect(dayRows([], [report('t', '2026-11-14', 6)], at(14, 18))[0]).toMatchObject({ onSite: 0, reported: 6, differs: true }))
it('marks a check-in nobody closed and counts nothing for it', () => expect(dayRows([entry('t', at(12, 7), null)], [], at(14, 9))[0]).toMatchObject({ onSite: 0, stale: true, open: true }))
it('checks an office edit', () => { const before = entry('t', at(14, 7), at(14, 11)); const e = { jobId: before.job_id, userId: 't', taskId: null, reason: '' }
  const now = at(14, 18)
  expect(entryProblem({ ...e, start: at(14, 9), end: at(14, 8) }, null, now)).toMatch(/after start/); expect(entryProblem({ ...e, start: at(14, 0), end: at(14, 17) }, null, now)).toMatch(/16 hours/)
  expect(entryProblem({ ...e, start: at(14, 6), end: at(14, 11) }, before, now)).toMatch(/Say why/); expect(entryProblem({ ...e, start: at(14, 6), end: at(14, 11), reason: 'forgot to tap' }, before, now)).toBeNull()
  expect(entryProblem({ ...e, start: at(14, 7), end: at(14, 11) }, null, now)).toBeNull() })   // a new entry needs no reason
// Review Focus 6: the office cannot enter hours that have not happened (today 07:00 to 15:30, typed at 10:00)
it('refuses an end or a start that is still ahead', () => { const e = { jobId: 'j', userId: 't', taskId: null, reason: '' }
  expect(entryProblem({ ...e, start: at(14, 7), end: at(14, 15, 30) }, null, at(14, 10))).toBe('That time has not happened yet.')
  expect(entryProblem({ ...e, start: at(14, 11), end: null }, null, at(14, 10))).toBe('That time has not happened yet.')
  expect(entryProblem({ ...e, start: at(14, 7), end: null }, null, at(14, 10))).toBeNull() })   // open, started earlier: on site now
it('says in plain words when an edit would double-book someone', async () => {
  fail({ code: '23P01', message: 'conflicting key value violates exclusion constraint "time_entries_no_overlap"' })   // update → 23P01
  await expect(saveEntry(db, 'e1', { jobId: 'j', userId: 't', start: at(14, 7), end: at(14, 11), taskId: null, reason: 'forgot to tap' }, entry('t', at(14, 8), at(14, 11)))).rejects.toThrow(TIME_OVERLAP) })
// The database keeps microseconds and compares exactly: a time sent back through a JS Date reads as changed and is refused for want of a reason.
it('sends back only what the office changed, so a time left alone keeps its microseconds', async () => {
  const before = { ...entry('t', at(14, 8), at(14, 11)), started_at: '2026-11-14T08:02:11.123456+00:00', ended_at: '2026-11-14T11:00:00.654321+00:00', task_id: null }
  const same = { jobId: 'j', userId: 't', start: new Date(before.started_at), end: new Date(before.ended_at), taskId: null, reason: '' }
  expect(entryProblem({ ...same, taskId: 'k' }, before, at(14, 18))).toBeNull()
  await saveEntry(db, 'e1', { ...same, taskId: 'k' }, before)
  await saveEntry(db, 'e1', same, before)   // nothing changed: nothing sent
  await saveEntry(db, 'e1', { ...same, end: at(14, 12), reason: ' left later ' }, before)
  expect(calls).toEqual([{ table: 'time_entries', op: 'update', row: { task_id: 'k' } },
    { table: 'time_entries', op: 'update', row: { ended_at: at(14, 12).toISOString(), correction_note: 'left later' } }]) })
// The dialog holds the entry as it was when opened; the tech may check out before the office presses Save.
it('does not reopen an entry the tech closed while the dialog was open', async () => {
  const before = { ...entry('t', at(14, 8), null), task_id: null }   // still open when the dialog opened
  await saveEntry(db, 'e1', { jobId: 'j', userId: 't', start: new Date(before.started_at), end: null, taskId: 'k', reason: '' }, before)
  expect(calls).toEqual([{ table: 'time_entries', op: 'update', row: { task_id: 'k' } }]) })
it('describes a change for the history', () => expect(describeChange(change('update', 'Dana', { started_at: at(14, 7, 2).toISOString() }, { started_at: at(14, 6).toISOString() })))
  .toMatch(/^Dana changed the start from 7:02 am to 6:00 am$/i))
// A 10 pm check-in still on site at 1 am is on site today; only a forgotten one (over 16 h) is "Not checked out".
it('lists an open entry from before midnight as on site today unless it is stale', async () => {
  const late = { ...entry('t', at(14, 22), null), job: {} }, forgotten = { ...entry('t2', at(13, 7), null), job: {} }
  const closed = { ...entry('t3', at(14, 20), at(14, 23)), job: {} }, todays = { ...entry('t4', at(15, 0, 30), null), job: {} }
  stored = [late, forgotten, closed, todays]
  const day = await fetchDayTime(db, '2026-11-15', at(15, 1))
  expect(day.notCheckedOut.map((e) => e.user_id)).toEqual(['t2'])
  expect(day.entries.map((e) => e.user_id).sort()).toEqual(['t', 't4'])
  const tomorrow = await fetchDayTime(db, '2026-11-16', at(15, 1))   // a later day never shows today's visits
  expect(tomorrow.entries.map((e) => e.user_id)).not.toContain('t') })
// The Save's answer was lost after it landed: the retry sends the same id and is that saved entry, not an overlap.
it('a retried office Save with the same id is the entry already saved', async () => {
  const e = { jobId: 'j', userId: 't', start: at(14, 7), end: at(14, 11), taskId: null, reason: '' }
  await addEntry(db, 'n1', e)
  await addEntry(db, 'n1', e)   // refused by the primary key: 23505
  expect(stored).toHaveLength(1); expect(calls).toMatchObject([{ op: 'insert', row: { id: 'n1' } }, { op: 'insert', row: { id: 'n1' } }])
  stored = []; fail({ code: '23P01', message: 'conflicting key value violates exclusion constraint "time_entries_no_overlap"' })
  await expect(addEntry(db, 'n2', e)).rejects.toThrow(TIME_OVERLAP) })
