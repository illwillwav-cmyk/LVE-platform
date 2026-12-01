import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobberClient } from './client'
import { createFakeJobberClient } from './fake'
import { importDetailsPage, importItems, importJobsPage, syncCustomers, toDetailsRows, toItemRow, toJobRows } from './sync'
import { JobberReauthRequired } from './tokens'

const fake = createFakeJobberClient()
let db: { rpc: ReturnType<typeof vi.fn> }
beforeEach(() => {
  db = {
    rpc: vi.fn(async (fn: string) => ({
      data: [fn === 'import_jobber_items' ? { imported: 5, skipped: 0 } : { customers: 5, properties: 6, archived: 0 }],
      error: null,
    })),
  }
})
const run = (client: JobberClient) => syncCustomers(client, db as never)

// The fake's customers, except that page 2 (cursor '2') fails with `error`.
const failOnPage2 = (error: Error): JobberClient => ({
  ...fake,
  listCustomers: async (after) => {
    if (after === '2') throw error
    return fake.listCustomers(after)
  },
})

describe('toItemRow', () => {
  it('maps Jobber cost, not Jobber price, into unit cost', () => {
    expect(toItemRow({ id: 'p1', name: 'Cat6', description: null, category: 'PRODUCT', internalUnitCost: 0.185, defaultUnitCost: 0.45 }))
      .toEqual({ jobber_id: 'p1', name: 'Cat6', description: '', category: 'product', unit_cost_cents: 18.5 })
  })
  it('imports a product with no Jobber cost at $0.00', () => {
    expect(toItemRow({ id: 'p2', name: 'Jack', description: 'x', category: 'PRODUCT', internalUnitCost: null, defaultUnitCost: 12 }).unit_cost_cents).toBe(0)
  })
})

describe('importItems', () => {
  it('imports a product with no cost at 0 and counts it', async () => {
    expect(await importItems(fake, db as never)).toEqual({ imported: 5, skippedExisting: 0, missingCost: 1 })
    expect(db.rpc).toHaveBeenCalledTimes(1)
    expect(db.rpc.mock.calls[0][0]).toBe('import_jobber_items')
    expect(db.rpc.mock.calls[0][1].p_items).toHaveLength(5)
  })
  it('writes nothing when a product page fails partway', async () => {
    const client = { ...fake, listProducts: async (after: string | null) => { if (after) throw new Error('fake network failure'); return fake.listProducts(after) } }
    await expect(importItems(client, db as never)).rejects.toThrow('fake network failure')
    expect(db.rpc).not.toHaveBeenCalled()
  })
})

describe('syncCustomers', () => {
  it('sends all customers and properties in one call', async () => {
    expect(await run(fake)).toEqual({ detailsWarning: null, customers: 5, properties: 6, archived: 0 })
    expect(db.rpc).toHaveBeenCalledTimes(1)
    const [fn, args] = db.rpc.mock.calls[0]
    expect(fn).toBe('apply_customer_sync')
    expect(args.p_customers).toHaveLength(5)
    expect(args.p_properties).toHaveLength(6)
    expect(args.p_customers).toContainEqual({ jobber_id: 'fake-client-4', name: 'Casey Archived', company_name: 'Closed Cafe',
      email: 'casey@closed-cafe.example', phone: '555-0104', is_archived: true })
    expect(args.p_properties).toContainEqual({ jobber_id: 'fake-property-4', customer_jobber_id: 'fake-client-3', street1: '3 Fixture Way',
      street2: 'Unit B', city: 'Shelbyville', province: 'ON', postal_code: 'A1A 2B4', country: 'Canada' })
  })

  // Review Focus 2: a pull that fails partway must leave the saved customers exactly as they were.
  it('writes nothing when a page fails partway', async () => {
    await expect(run(createFakeJobberClient({ failOnCustomerPage: 2 }))).rejects.toThrow('fake network failure')
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('writes nothing when Jobber throttles partway', async () => {
    await expect(run(failOnPage2(new Error('Jobber API is throttled; try again in a minute')))).rejects.toThrow('throttled')
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('writes nothing when the Jobber token has expired partway', async () => {
    await expect(run(failOnPage2(new JobberReauthRequired()))).rejects.toBeInstanceOf(JobberReauthRequired)
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('treats an empty reply as a failure, never as "every customer was deleted"', async () => {
    const empty = { ...fake, listCustomers: async () => ({ nodes: [], nextCursor: null }) }
    await expect(run(empty)).rejects.toThrow('Jobber returned no customers')
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('recovers on the next pull after a failed one', async () => {
    await expect(run(createFakeJobberClient({ failOnCustomerPage: 3 }))).rejects.toThrow()
    await run(fake)
    expect(db.rpc).toHaveBeenCalledTimes(1)
    expect(db.rpc.mock.calls[0][1].p_customers).toHaveLength(5)
  })
  it('surfaces a database error', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'office only' } })
    await expect(run(fake)).rejects.toThrow('office only')
  })
})

describe('toJobRows', () => {
  const note = (id: string, kind: 'job' | 'visit' | 'customer') => ({ id, kind, body: 'b', author: 'A', createdAt: '2026-01-01T00:00:00Z', url: 'u' })
  const job = (id: string, instructions: string) => ({
    id, number: 7, title: 't', status: 'active', startAt: null, endAt: null, completedAt: null, totalCents: 100,
    instructions, url: 'ju', updatedAt: '2026-02-02T00:00:00Z', clientId: 'c1', propertyId: null, notes: [note(`n-${id}`, 'visit')],
  })
  it('builds the instructions note, skips it when blank, and tags job and customer notes', () => {
    const { jobs, notes } = toJobRows({ nodes: [job('j1', 'Gate code 1234'), job('j2', '  \n')], clientNotes: { c1: [note('cn1', 'customer')] } })
    expect(jobs[0]).toMatchObject({ jobber_id: 'j1', job_number: 7, client_jobber_id: 'c1', property_jobber_id: null, total_cents: 100 })
    expect(notes.map((n) => n.jobber_id)).toEqual(['instructions:j1', 'n-j1', 'n-j2', 'cn1'])
    expect(notes[0]).toMatchObject({ kind: 'instructions', job_jobber_id: 'j1', body: 'Gate code 1234', created_at: '2026-02-02T00:00:00Z' })
    expect(notes[1]).toMatchObject({ kind: 'visit', job_jobber_id: 'j1', client_jobber_id: null })
    expect(notes[3]).toMatchObject({ kind: 'customer', job_jobber_id: null, client_jobber_id: 'c1' })
  })
  it('keeps a note or job that appears twice once, the first one', () => {
    const j = job('j1', '')
    const { jobs } = toJobRows({ nodes: [j, { ...j, title: 'again' }], clientNotes: {} })
    expect(jobs).toHaveLength(1)
    expect(jobs[0].title).toBe('t')
    const dup = { ...j, notes: [note('same', 'job'), note('same', 'visit')] }
    expect(toJobRows({ nodes: [dup], clientNotes: {} }).notes.map((n) => [n.jobber_id, n.kind])).toEqual([['same', 'job']])
  })
  it('passes a missing timestamp on as null', () => {
    const { jobs, notes } = toJobRows({ nodes: [{ ...job('j1', 'x'), updatedAt: null, notes: [{ ...note('n', 'job'), createdAt: null }] }], clientNotes: {} })
    expect(jobs[0].jobber_updated_at).toBeNull()
    expect(notes.every((n) => n.created_at === null)).toBe(true)
  })
})

describe('importJobsPage', () => {
  it('names the job number when the database refuses', async () => {
    const client = { listJobs: async () => ({ nodes: [], nextCursor: null, total: 0, clientNotes: {}, skipped: [] }) } as unknown as JobberClient
    const bad = { rpc: vi.fn(async () => ({ data: null, error: { message: 'duplicate key (number)=(2298) already exists' } })) }
    await expect(importJobsPage(client, bad as never, null)).rejects.toThrow('job #2298')
  })
})

describe('toDetailsRows', () => {
  it('flattens JobberJobDetails into RPC payloads and preserves sort_order and nulls', () => {
    const rows = toDetailsRows([
      {
        jobId: 'jj-1',
        partial: ['time sheets'],
        lineItems: [
          { id: 'li-1', name: 'Cam', description: '4MP', quantity: 2, unitPriceCents: 10000, totalCents: 20000, taxable: true },
          { id: 'li-2', name: 'Labor', description: '', quantity: 1, unitPriceCents: null, totalCents: 5000, taxable: false },
        ],
        visits: [{ id: 'v-1', title: 'Day 1', status: 'completed', startAt: '2026-10-08T15:00:00Z', endAt: null, completedAt: null, assignees: ['Pat Lee'] }],
        timeEntries: [{ id: 'te-1', userName: 'Pat Lee', startAt: '2026-10-08T15:00:00Z', endAt: null, minutes: null, note: 'On site', visitId: 'v-1' }],
        expenses: [{ id: 'ex-1', title: 'Wire', description: 'HD', totalCents: 1999, date: null, enteredBy: 'Pat Lee' }],
      },
    ])
    expect(rows.jobIds).toEqual(['jj-1'])
    expect(rows.partial).toEqual({ 'jj-1': ['time sheets'] })
    expect(rows.lineItems).toEqual([
      { jobber_id: 'li-1', jobber_job_id: 'jj-1', name: 'Cam', description: '4MP', quantity: 2, unit_price_cents: 10000, total_cents: 20000, taxable: true, sort_order: 0 },
      { jobber_id: 'li-2', jobber_job_id: 'jj-1', name: 'Labor', description: '', quantity: 1, unit_price_cents: null, total_cents: 5000, taxable: false, sort_order: 1 },
    ])
    expect(rows.visits).toEqual([
      { jobber_id: 'v-1', jobber_job_id: 'jj-1', title: 'Day 1', status: 'completed', start_at: '2026-10-08T15:00:00Z', end_at: null, completed_at: null, assigned_names: ['Pat Lee'] },
    ])
    expect(rows.timeEntries).toEqual([
      { jobber_id: 'te-1', jobber_job_id: 'jj-1', user_name: 'Pat Lee', start_at: '2026-10-08T15:00:00Z', end_at: null, duration_minutes: null, note: 'On site', visit_jobber_id: 'v-1' },
    ])
    expect(rows.expenses).toEqual([
      { jobber_id: 'ex-1', jobber_job_id: 'jj-1', title: 'Wire', description: 'HD', total_cents: 1999, expense_date: null, entered_by: 'Pat Lee' },
    ])
  })
})

describe('importDetailsPage', () => {
  function detailsDb(stored: { jobber_id: string; job_number: number }[], rpcJobs = 1) {
    const rpc = vi.fn<(fn: string, args: Record<string, unknown>) => Promise<{ data: { jobs: number }[]; error: null }>>(
      async () => ({ data: [{ jobs: rpcJobs }], error: null }),
    )
    let ltVal: number | null = null
    let limVal = 100
    const from = vi.fn(() => ({
      select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) return Promise.resolve({ count: stored.length, error: null })
        const q = {
          lt: (_col: string, v: number) => { ltVal = v; return q },
          order: () => q,
          limit: (n: number) => {
            limVal = n
            const filtered = stored
              .filter((r) => ltVal === null || r.job_number < ltVal)
              .sort((a, b) => b.job_number - a.job_number)
              .slice(0, limVal)
            return Promise.resolve({ data: filtered, error: null })
          },
        }
        return q
      },
    }))
    return { db: { from, rpc } as never, rpc }
  }

  it('reads DETAILS_PAGE_SIZE (2) jobs descending, passes only returned job ids to RPC, and leaves missing jobs untouched', async () => {
    const stored = [
      { jobber_id: 'fake-job-2300', job_number: 2300 },
      { jobber_id: 'missing-job', job_number: 2299 },
      { jobber_id: 'fake-job-2298', job_number: 2298 },
    ]
    const { db, rpc } = detailsDb(stored, 1)
    const res = await importDetailsPage(fake, db, null)
    expect(res).toEqual({ imported: 1, nextCursor: 2299, total: 3, skipped: [], missing: ['missing-job'] })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][0]).toBe('import_jobber_job_details')
    // missing-job must NOT be in p_job_ids so its existing rows are never wiped
    expect(rpc.mock.calls[0][1].p_job_ids).toEqual(['fake-job-2300'])
  })

  it('finishes with nextCursor: null on the last page', async () => {
    const stored = [
      { jobber_id: 'fake-job-2300', job_number: 2300 },
      { jobber_id: 'fake-job-2298', job_number: 2298 },
    ]
    const { db, rpc } = detailsDb(stored, 1)
    const res = await importDetailsPage(fake, db, 2300)
    expect(res).toEqual({ imported: 1, nextCursor: null, total: 2, skipped: [], missing: [] })
    expect(rpc.mock.calls[0][1].p_job_ids).toEqual(['fake-job-2298'])
  })

  it('skips the RPC when no jobs came back from Jobber so nothing is wiped', async () => {
    const stored = [{ jobber_id: 'gone-job', job_number: 100 }]
    const { db, rpc } = detailsDb(stored, 0)
    const res = await importDetailsPage(fake, db, null)
    expect(res).toEqual({ imported: 0, nextCursor: null, total: 1, skipped: [], missing: ['gone-job'] })
    expect(rpc).not.toHaveBeenCalled()
  })
})
