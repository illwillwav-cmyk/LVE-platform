import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, it } from 'vitest'
import type { Database } from './database.types'
import { jobLabel } from './job-common'
import { fetchNextJobNumber, fetchProjectJobNumber, jobNumberInput, jobNumberRefusal, jobNumberWarning, parseJobNumber } from './job-number'

// Review Focus 2. A hand-rolled database: rpc(name) records the call and resolves to what the test sets.
let calls: string[]
let answer: { data: number | null; error: { message: string } | null }
let rows: { job_number: number }[][] = []
// from('jobs').select(...).eq(...).limit(1) resolves to the next queued rows
const chain = { select: () => chain, eq: () => chain, limit: async () => ({ data: rows.shift() ?? [], error: null }) }
const db = { rpc: async (name: string) => (calls.push(name), answer), from: () => chain } as unknown as SupabaseClient<Database>
beforeEach(() => {
  calls = []
})

it('reads a typed job number with or without the J-', () => {
  expect(['1042', 'J-1042', 'j1042', ' J-0042 ', '999999'].map(parseJobNumber)).toEqual([1042, 1042, 1042, 42, 999999])
  expect(['', 'J-', '0', '-5', '12.5', '1000000', 'J-12a', '24-017'].map(parseJobNumber)).toEqual(Array(8).fill(null))
})
it('shows the suggestion until the box is typed in, then leaves the typing alone', () => {
  expect(jobNumberInput(null, null)).toEqual({ text: '', value: null, error: null }) // still loading: nothing to send
  expect(jobNumberInput(null, 1005)).toEqual({ text: 'J-1005', value: 1005, error: null })
  expect(jobNumberInput(null, 1006).text).toBe('J-1006') // a fresh suggestion replaces an untouched box
  expect(jobNumberInput('420', 1006)).toEqual({ text: '420', value: 420, error: null }) // typed over: the suggestion no longer matters
  expect(jobNumberInput('24-017', 1006)).toEqual({ text: '24-017', value: null, error: 'Use a number from 1 to 999999, like J-1042.' })
  expect(jobNumberInput('', 1006)).toEqual({ text: '', value: null, error: null }) // emptied: nothing to send
  expect(jobNumberInput(null, 1000000)).toEqual({ text: '', value: null, error: null }) // the run is used up: an empty box, not 'J-1000000' with an error
})
it('warns about a typed number far above the run, and only then', () => {
  expect(jobNumberWarning(2500, 1002)).toBe('J-2500 is far above the next number, J-1002. Every later job will be numbered after it, and a job number can never be changed or reused.')
  expect([jobNumberWarning(1102, 1002), jobNumberWarning(1002, 1002), jobNumberWarning(40, 1002), jobNumberWarning(2500, null)]).toEqual([null, null, null, null])
})
it('fetches the suggestion with one read and nothing else', async () => {
  answer = { data: 1005, error: null }
  expect(await fetchNextJobNumber(db)).toBe(1005)
  expect(calls).toEqual(['next_job_number'])
})
it('turns a taken number into a message and a fresh suggestion', async () => {
  answer = { data: 1006, error: null }
  expect(await jobNumberRefusal(db, { message: 'job number is already in use' }, 1005))
    .toEqual({ message: 'J-1005 is already used by another job. Pick another number.', next: 1006 })
})
it('still gives the message when the fresh suggestion cannot be read', async () => {
  answer = { data: null, error: { message: 'x' } }
  expect(await jobNumberRefusal(db, { message: 'job number is already in use' }, 1005))
    .toEqual({ message: 'J-1005 is already used by another job. Pick another number.', next: null })
})
it('leaves every other refusal alone', async () => {
  expect(await jobNumberRefusal(db, { message: 'estimate has a job' }, 1005)).toBeNull()
  expect(calls).toEqual([])
})
it('labels a phase job with its phase and a plain job without', () => {
  expect(jobLabel(1001, 2)).toBe('J-1001-2'); expect(jobLabel(1001)).toBe('J-1001'); expect(jobLabel(1001, null)).toBe('J-1001')
})
it('reads a project\'s number from any of its jobs, or null', async () => {
  rows = [[{ job_number: 1500 }], []]
  expect(await fetchProjectJobNumber(db, 'P')).toBe(1500); expect(await fetchProjectJobNumber(db, 'P')).toBeNull()
})

it('warns that a typed number is an unlinked Jobber job’s, to be picked rather than typed', () => {
  expect(jobNumberWarning(2298, 1002, [2297, 2298])).toBe('J-2298 is Jobber job #2298. Pick it above to link it.')
  expect(jobNumberWarning(2298, 2300, [2298])).toBe('J-2298 is Jobber job #2298. Pick it above to link it.') // even when not far above
  expect(jobNumberWarning(2296, 1002, [2297, 2298])).toContain('far above') // otherwise the old warning
  expect(jobNumberWarning(1050, 1002, [2297])).toBeNull()
})
