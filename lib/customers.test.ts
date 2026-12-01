import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { customerLabel, customersListQuery, fetchCustomer, fetchSite, insertLocal, isLocal, placeCounts, siteAddress, siteTimeline, type PlaceEstimate, type PlaceJob } from '@/lib/customers'

const est = (id: string, status: PlaceEstimate['status'], customer: string | null, site: string | null, extra: Partial<PlaceEstimate> = {}): PlaceEstimate => ({
  id, status, customer_id: customer, property_id: site, estimate_number: null, title: id, value_cents: 0, created_at: '2026-11-01', is_template: false, is_project: false, ...extra,
})
const job = (id: string, number: number, status: PlaceJob['status'], customer: string, site: string | null, date: string): PlaceJob => ({
  id, job_number: number, status, customer_id: customer, property_id: site, title: id, created_at: date, valueCents: 0, phase_no: null,
})

describe('customers', () => {
  it('keeps a null value on the timeline for a job with no estimate', () => {
    expect(siteTimeline([], [{ ...job('j1', 1001, 'active', 'c1', 's1', '2026-11-01'), valueCents: null }])[0].valueCents).toBeNull()
  })

  it('sorts an undated Jobber job last', () => {
    const t = siteTimeline([], [job('j1', 1001, 'active', 'c1', 's1', '2026-11-01')], [{ id: 'row-7', jobber_id: 'x', job_number: 7, title: '', status: 'x', total_cents: 0,
      start_at: null, completed_at: null, jobber_updated_at: null, jobber_url: '', details_partial: [] }])
    expect(t.map((e) => e.label)).toEqual(['J-1001', 'Jobber #7'])
  })
  it('puts a Jobber job in the history, linking to its LVE page and carrying imported hours', () => {
    const t = siteTimeline(
      [],
      [job('j1', 1001, 'active', 'c1', 's1', '2026-11-01')],
      [{ id: 'row-2298', jobber_id: 'x', job_number: 2298, title: 'Rack', status: 'completed', total_cents: 90000,
        start_at: '2026-11-10T00:00:00Z', completed_at: null, jobber_updated_at: null, jobber_url: 'https://jobber.test/j/2298', details_partial: ['time sheets'] }],
      new Map([['x', 450]]),
    )
    expect(t.map((e) => e.label)).toEqual(['Jobber #2298', 'J-1001'])
    expect(t[0]).toMatchObject({ kind: 'jobber', href: '/jobber-jobs/row-2298', valueCents: 90000, status: 'completed', minutes: 450, hoursPartial: true })
    expect(t[1].minutes).toBeNull()
  })
  it('formats an address and drops blanks', () => {
    expect(siteAddress({ street1: '1 Main St', street2: '', city: 'Austin', province: 'TX', postal_code: '' })).toBe('1 Main St, Austin, TX')
    expect(siteAddress({ street1: '', street2: '', city: '', province: '', postal_code: '' })).toBe('')
  })
  it('labels a customer by company first', () => {
    expect(customerLabel({ name: 'Alex', company_name: 'Sample Dental' })).toBe('Sample Dental')
    expect(customerLabel({ name: 'Alex', company_name: '' })).toBe('Alex')
  })
  it('knows a record added here from a Jobber one', () => {
    expect(isLocal({ jobber_id: 'local:abc' })).toBe(true)
    expect(isLocal({ jobber_id: 'fake-client-1' })).toBe(false)
  })
  it('counts open estimates and active jobs per customer and per site', () => {
    const c = placeCounts([est('a', 'draft', 'c1', 's1'), est('b', 'viewed', 'c1', 's1'), est('c', 'accepted', 'c1', 's1'), est('d', 'declined', 'c1', 's2'),
      est('e', 'sent', 'c1', null), est('t', 'draft', null, null, { is_template: true })],
    [job('j1', 1001, 'active', 'c1', 's1', '2026-11-01'), job('j2', 1002, 'complete', 'c1', 's1', '2026-11-02'), job('j3', 1003, 'cancelled', 'c1', 's2', '2026-11-03')])
    expect(c.byCustomer.get('c1')).toEqual({ openEstimates: 3, activeJobs: 1 })
    expect(c.bySite.get('s1')).toEqual({ openEstimates: 2, activeJobs: 1 })
    expect(c.bySite.get('s2')).toEqual({ openEstimates: 0, activeJobs: 0 })
  })
  it('lists a site in date order, newest first, estimates and jobs together', () => {
    const t = siteTimeline([est('a', 'accepted', 'c1', 's1', { estimate_number: 1001, created_at: '2026-10-01', value_cents: 5000 }), est('b', 'draft', 'c1', 's1', { estimate_number: 1002, created_at: '2026-11-05' })],
      [job('j1', 1001, 'active', 'c1', 's1', '2026-10-20')])
    expect(t.map((e) => [e.kind, e.label, e.href])).toEqual([['estimate', 'E-1002', '/estimates/b'], ['job', 'J-1001', '/jobs/j1'], ['estimate', 'E-1001', '/estimates/a']])
    expect(t[2].valueCents).toBe(5000)
  })
  it('does not count or list a project\'s main estimate', () => {
    const main = est('m', 'draft', 'c1', 's1', { is_project: true })
    expect(placeCounts([main, est('a', 'draft', 'c1', 's1')], []).bySite.get('s1')!.openEstimates).toBe(1)
    expect(siteTimeline([main], [])).toEqual([])
  })
  // without this the site History would show two rows both reading J-1001
  it('labels a phase job with its phase on the site timeline', () =>
    expect(siteTimeline([], [{ ...job('j1', 1001, 'active', 'c1', 's1', '2026-11-01'), phase_no: 1 }, { ...job('j2', 1001, 'active', 'c1', 's1', '2026-11-02'), phase_no: 2 }]).map((e) => e.label)).toEqual(['J-1001-2', 'J-1001-1']))
})

// A fake client that records each table's select and answers a write with the error it is given.
let selects: Record<string, string> = {}
let writes: { op: string; table: string; row: Record<string, unknown> }[] = []
let insertError: { code: string; message: string } | null = null
let updated = 1
function fakeDb() {
  return { from: (table: string) => {
    let op = 'select'
    const chain = {
      select: (cols: string) => { if (op === 'select') selects[table] = cols; return chain },
      insert: (row: Record<string, unknown>) => { op = 'insert'; writes.push({ op, table, row }); return chain },
      update: (row: Record<string, unknown>) => { op = 'update'; writes.push({ op, table, row }); return chain },
      eq: () => chain, order: () => chain, range: () => chain,
      maybeSingle: async () => ({ data: { id: 'c1', properties: [], customer: { id: 'c1' } }, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(
        op === 'insert' ? { error: insertError } : op === 'update' ? { data: Array(updated).fill({ id: 'x' }), error: null } : { data: [], error: null }).then(resolve),
    }
    return chain
  } } as unknown as SupabaseClient<Database>
}
vi.mock('@/lib/supabase/client', () => ({ createClient: () => fakeDb() }))

describe('customer loaders', () => {
  it('the list and a customer load counts only, never each job\'s baseline', async () => {
    selects = {}
    await customersListQuery.queryFn()
    expect(selects.jobs).not.toMatch(/job_baseline/)
    expect(selects.estimates).not.toMatch(/value_cents|title/)
    selects = {}
    await fetchCustomer(fakeDb(), 'c1')
    expect(selects.jobs).not.toMatch(/job_baseline/)
  })
  it('a site page still loads the baseline it shows as each job\'s value', async () => {
    selects = {}
    await fetchSite(fakeDb(), 's1')
    expect(selects.jobs).toMatch(/job_baseline/)
  })
})

describe('insertLocal', () => {
  it('on a retried Create that already landed, writes the corrected fields to that row', async () => {
    writes = []; insertError = { code: '23505', message: 'duplicate key' }; updated = 1
    await insertLocal(fakeDb(), 'customers', { id: 'c1', name: 'Corrected' })
    expect(writes).toEqual([{ op: 'insert', table: 'customers', row: { id: 'c1', name: 'Corrected' } },
      { op: 'update', table: 'customers', row: { name: 'Corrected' } }])
  })
  it('a clash with some other row is an error', async () => {
    insertError = { code: '23505', message: 'duplicate key' }; updated = 0
    await expect(insertLocal(fakeDb(), 'properties', { id: 'p1', street1: '1 Main' })).rejects.toThrow()
  })
  it('passes any other error through', async () => {
    insertError = { code: '42501', message: 'denied' }
    await expect(insertLocal(fakeDb(), 'customers', { id: 'c1', name: 'x' })).rejects.toThrow('denied')
  })
})
