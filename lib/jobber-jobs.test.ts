import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Database } from './database.types'
import {
  fetchJobberJobPage,
  fetchUnlinkedJobberJobs,
  formatHours,
  groupTimeByTech,
  JOBBER_JOB_GONE,
  jobHoursByJob,
  jobberJobOption,
  siteJobsFirst,
} from './jobber-jobs'

const j = (n: number, property_id: string | null) => ({ job_number: n, property_id })

it('puts the site’s jobs first and keeps each group in the order given', () =>
  expect(siteJobsFirst([j(2299, 's2'), j(2298, 's1'), j(2200, null), j(2100, 's1')], 's1').map((x) => x.job_number))
    .toEqual([2298, 2100, 2299, 2200]))
it('keeps the order when no site is given', () =>
  expect(siteJobsFirst([j(2, 's1'), j(1, 's2')], null).map((x) => x.job_number)).toEqual([2, 1]))
it('labels an option with number, title and status', () =>
  expect(jobberJobOption({ job_number: 2298, title: 'AZ Foods - Dry Dock - Low Light Issue', status: 'unscheduled' }))
    .toBe('#2298 AZ Foods - Dry Dock - Low Light Issue (unscheduled)'))

// from('jobber_jobs') pages through eq/is/order/range; from('jobs').select().in('job_number', chunk) answers the numbers LVE uses.
function fakeDb(jobber: { jobber_id: string; job_number: number }[], used: number[]) {
  const inCalls: number[][] = []
  const table = (rows: unknown[]) => {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'is', 'order']) c[m] = () => c
    c.range = async () => ({ data: rows, error: null })
    c.in = async (_col: string, nums: number[]) => (inCalls.push(nums), { data: used.filter((n) => nums.includes(n)).map((job_number) => ({ job_number })), error: null })
    return c
  }
  const db = { from: (name: string) => table(name === 'jobber_jobs' ? jobber : []) } as unknown as SupabaseClient<Database>
  return { db, inCalls }
}
it('leaves out a Jobber job whose number an LVE job already uses: it could never be linked', async () => {
  const { db } = fakeDb([2298, 1042, 5].map((n) => ({ jobber_id: `jj-${n}`, job_number: n })), [1042])
  expect((await fetchUnlinkedJobberJobs(db, 'c1')).map((x) => x.job_number)).toEqual([2298, 5])
})
it('asks about the numbers 100 at a time', async () => {
  const { db, inCalls } = fakeDb(Array.from({ length: 250 }, (_, i) => ({ jobber_id: `jj-${i}`, job_number: i + 1 })), [])
  await fetchUnlinkedJobberJobs(db, 'c1')
  expect(inCalls.map((c) => c.length)).toEqual([100, 100, 50])
})

describe('formatHours', () => {
  it('formats minutes as hours with h suffix', () => {
    expect(formatHours(450)).toBe('7.5 h')
    expect(formatHours(90)).toBe('1.5 h')
    expect(formatHours(60)).toBe('1 h')
    expect(formatHours(0)).toBe('0 h')
    expect(formatHours(45)).toBe('0.8 h')
  })
})

describe('groupTimeByTech', () => {
  const te = (id: string, user_name: string, duration_minutes: number | null) => ({
    id, jobber_id: id, jobber_job_id: 'jj-1', user_name, start_at: null, end_at: null, duration_minutes, note: '', visit_jobber_id: null,
  })

  it('groups entries by tech name, sums minutes, and sorts by minutes desc', () => {
    const groups = groupTimeByTech([
      te('t1', 'Sam Cruz', 120),
      te('t2', 'Pat Lee', 300),
      te('t3', 'Pat Lee', 150),
      te('t4', 'Sam Cruz', null),
      te('t5', '  ', 30),
    ])
    expect(groups.map((g) => [g.name, g.minutes, g.entries.map((e) => e.id)])).toEqual([
      ['Pat Lee', 450, ['t2', 't3']],
      ['Sam Cruz', 120, ['t1', 't4']],
      ['Unknown', 30, ['t5']],
    ])
  })

  it('returns empty array for no entries', () => {
    expect(groupTimeByTech([])).toEqual([])
  })
})

describe('jobHoursByJob', () => {
  it('sums non-null duration_minutes per jobber_job_id in 100-id chunks', async () => {
    const inCalls: string[][] = []
    const rows = [
      { id: '1', jobber_job_id: 'jj-0', duration_minutes: 300 },
      { id: '2', jobber_job_id: 'jj-0', duration_minutes: 150 },
      { id: '3', jobber_job_id: 'jj-1', duration_minutes: null },
      { id: '4', jobber_job_id: 'jj-120', duration_minutes: 60 },
    ]
    const db = {
      from: () => {
        let ids: string[] = []
        const q = {
          select: () => q,
          in: (_col: string, chunk: string[]) => { ids = chunk; inCalls.push(chunk); return q },
          order: () => q,
          range: async () => ({ data: rows.filter((r) => ids.includes(r.jobber_job_id)), error: null }),
        }
        return q
      },
    } as unknown as SupabaseClient<Database>

    const map = await jobHoursByJob(db, Array.from({ length: 125 }, (_, i) => `jj-${i}`))
    expect(inCalls.map((c) => c.length)).toEqual([100, 25])
    expect(map.get('jj-0')).toBe(450)
    expect(map.has('jj-1')).toBe(false)
    expect(map.get('jj-120')).toBe(60)
  })
})

describe('fetchJobberJobPage', () => {
  function pageDb(jobRow: Record<string, unknown> | null) {
    const tables: Record<string, unknown[]> = {
      jobber_line_items: [{ id: 'li1', name: 'Cam', quantity: 2, unit_price_cents: 1000, total_cents: 2000, taxable: true, sort_order: 0 }],
      jobber_visits: [{ id: 'v1', title: 'Day 1', status: 'completed', assigned_names: ['Pat'] }],
      jobber_time_entries: [{ id: 'te1', user_name: 'Pat', duration_minutes: 120 }],
      jobber_expenses: [{ id: 'ex1', title: 'Wire', total_cents: 500 }],
      jobber_notes: [{ id: 'n1', kind: 'job', body: 'Gate 1234' }],
    }
    return {
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          order: () => q,
          maybeSingle: async () => ({ data: table === 'jobber_jobs' ? jobRow : null, error: null }),
          range: async () => ({ data: tables[table] ?? [], error: null }),
        }
        return q
      },
    } as unknown as SupabaseClient<Database>
  }

  it('loads the job, customer, site, and all five detail lists', async () => {
    const res = await fetchJobberJobPage(
      pageDb({
        id: 'row-1',
        jobber_id: 'jj-1',
        job_number: 2298,
        title: 'Cameras',
        status: 'completed',
        total_cents: 2000,
        customer: { id: 'c1', name: 'Alex', company_name: 'Acme' },
        property: { id: 'p1', street1: '1 Main St', street2: '', city: 'Mesa', province: 'AZ', postal_code: '85201', name: '' },
      }),
      'row-1',
    )
    expect(res.job.job_number).toBe(2298)
    expect(res.customer.id).toBe('c1')
    expect(res.site?.id).toBe('p1')
    expect(res.lineItems).toHaveLength(1)
    expect(res.visits).toHaveLength(1)
    expect(res.timeEntries).toHaveLength(1)
    expect(res.expenses).toHaveLength(1)
    expect(res.notes).toHaveLength(1)
  })

  it('throws JOBBER_JOB_GONE when the row does not exist', async () => {
    await expect(fetchJobberJobPage(pageDb(null), 'missing')).rejects.toThrow(JOBBER_JOB_GONE)
  })
})
