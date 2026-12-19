import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextStep, runAutoSync, syncCustomersStep } from './auto-sync'
import { importDetailsPage, importJobsPage, syncCustomers } from './sync'

vi.mock('./sync', () => ({ syncCustomers: vi.fn(), importJobsPage: vi.fn(), importDetailsPage: vi.fn() }))

const IDLE = { customers_synced_at: null, jobs_cursor: null, jobs_synced_at: null, details_cursor: null, details_synced_at: null }

// An in-memory jobber_connection row; every update is kept so tests can see what was saved, in order.
function fakeAdmin(row: Record<string, unknown> = {}, claimed = true) {
  const conn: Record<string, unknown> = { account_id: 'acc', needs_reauth: false, ...IDLE, sync_started_at: null, last_sync_error: null, ...row }
  const updates: Record<string, unknown>[] = []
  const admin = {
    rpc: vi.fn(async () => ({ data: claimed, error: null })),
    from: () => ({
      select: () => ({ single: async () => ({ data: { ...conn }, error: null }) }),
      update: (p: Record<string, unknown>) => ({ eq: async () => { updates.push(p); Object.assign(conn, p); return { error: null } } }),
    }),
  }
  return { admin: admin as never, rpc: admin.rpc, conn, updates }
}

// Each Jobber call takes 5 "seconds" on this clock, so the budget decides how many steps fit.
let clock = 0
const now = () => clock
const tick = <T>(v: T) => async () => { clock += 5_000; return v }
const opts = (budgetMs = 60_000) => ({ stripIncoming: vi.fn(async (r) => r), restrip: vi.fn(async () => 0), budgetMs, now })
const client = vi.fn(() => ({}) as never)

beforeEach(() => {
  vi.clearAllMocks()
  clock = 0
  vi.mocked(syncCustomers).mockImplementation(tick({ customers: 5, properties: 6, archived: 0, detailsWarning: null }) as never)
  vi.mocked(importJobsPage).mockImplementation(async (_c, _db, cursor) => {
    clock += 5_000
    return { imported: 10, nextCursor: cursor === null ? 'c2' : null, total: 20, skipped: [] }
  })
  vi.mocked(importDetailsPage).mockImplementation(tick({ imported: 2, nextCursor: null, total: 2, skipped: [], missing: [] }) as never)
})

const T = Date.parse('2026-12-19T20:00:00Z')
const ago = (min: number) => new Date(T - min * 60_000).toISOString()

describe('nextStep', () => {
  it('continues a saved jobs cursor first, and a details cursor when the jobs list is current', () => {
    expect(nextStep({ ...IDLE, jobs_cursor: 'c5', details_cursor: 2210 }, T)).toEqual({ phase: 'jobs', cursor: 'c5' })
    expect(nextStep({ ...IDLE, customers_synced_at: ago(60), jobs_synced_at: ago(30), details_cursor: 2210 }, T)).toEqual({ phase: 'details', cursor: 2210 })
  })
  it('syncs customers once a day, before a fresh pass of the jobs list', () => {
    expect(nextStep(IDLE, T)).toEqual({ phase: 'customers' })
    expect(nextStep({ ...IDLE, customers_synced_at: ago(25 * 60), jobs_synced_at: ago(30) }, T)).toEqual({ phase: 'customers' })
  })
  it('re-reads the jobs list (schedule and status) once it is over an hour old', () => {
    expect(nextStep({ ...IDLE, customers_synced_at: ago(60), jobs_synced_at: ago(61) }, T)).toEqual({ phase: 'jobs', cursor: null })
    expect(nextStep({ ...IDLE, customers_synced_at: ago(60), jobs_synced_at: ago(59) }, T)).toEqual({ phase: 'details', cursor: null })
  })
  it('gives job details their turn even while a jobs pass is going', () => {
    expect(nextStep({ ...IDLE, jobs_cursor: 'c5', details_cursor: 2210 }, T, false)).toEqual({ phase: 'details', cursor: 2210 })
  })
})

describe('runAutoSync', () => {
  it('does nothing while Jobber is not connected or needs reconnecting', async () => {
    for (const row of [{ account_id: null }, { needs_reauth: true }]) {
      const { admin, rpc, updates } = fakeAdmin(row)
      expect(await runAutoSync(admin, client, opts())).toEqual({ skipped: expect.any(String) })
      expect(rpc).not.toHaveBeenCalled()
      expect(updates).toEqual([])
    }
    expect(client).not.toHaveBeenCalled()
  })

  it('skips while another sync holds the lease, pulling nothing', async () => {
    const { admin, rpc, updates } = fakeAdmin({}, false)
    expect(await runAutoSync(admin, client, opts())).toEqual({ skipped: 'Another Jobber sync is running' })
    expect(rpc).toHaveBeenCalledWith('claim_jobber_sync', { p_force: true })
    expect(syncCustomers).not.toHaveBeenCalled()
    expect(updates).toEqual([])
  })

  it('runs customers, every jobs page and a details round, then stops and frees the lease', async () => {
    const { admin, conn, updates } = fakeAdmin()
    const o = opts()
    expect(await runAutoSync(admin, client, o)).toEqual({ steps: ['customers', 'jobs', 'jobs', 'details'], error: null })
    expect(vi.mocked(importJobsPage).mock.calls.map((c) => c[2])).toEqual([null, 'c2'])
    expect(o.restrip).toHaveBeenCalledTimes(2)
    // Passwords moved to the vault are taken out of each jobs page before it is written.
    expect(vi.mocked(importJobsPage).mock.calls[0][3]).toBe(o.stripIncoming)
    expect(conn).toMatchObject({ jobs_cursor: null, details_cursor: null, last_sync_error: null, sync_started_at: null })
    for (const k of ['customers_synced_at', 'jobs_synced_at', 'details_synced_at']) expect(conn[k]).toEqual(expect.any(String))
    expect(updates.at(-1)).toEqual({ sync_started_at: null })
  })

  it('stops when the time is up and saves where it stopped; the next run carries on from there', async () => {
    const first = fakeAdmin()
    expect(await runAutoSync(first.admin, client, opts(8_000))).toEqual({ steps: ['customers', 'jobs'], error: null })
    expect(first.conn.jobs_cursor).toBe('c2')

    clock = 0
    const second = fakeAdmin({ ...first.conn })
    expect(await runAutoSync(second.admin, client, opts(8_000))).toEqual({ steps: ['jobs', 'details'], error: null })
    expect(vi.mocked(importJobsPage).mock.calls.at(-1)![2]).toBe('c2')
    expect(second.conn.jobs_cursor).toBeNull()
  })

  it('spends the last third of the time on job details while a long jobs pass is going', async () => {
    vi.mocked(importJobsPage).mockImplementation(async (_c, _db, cursor) => {
      clock += 5_000
      return { imported: 10, nextCursor: `${cursor}+`, total: 2000, skipped: [] }
    })
    const { admin, conn } = fakeAdmin({ customers_synced_at: new Date().toISOString(), jobs_cursor: 'c2' })
    expect(await runAutoSync(admin, client, opts(30_000))).toEqual({ steps: ['jobs', 'jobs', 'jobs', 'jobs', 'details'], error: null })
    expect(conn.jobs_cursor).toBe('c2++++')
    expect(conn.details_synced_at).toEqual(expect.any(String))
  })

  it('records a failure, keeps the cursor for the next run and still frees the lease', async () => {
    vi.mocked(importJobsPage).mockRejectedValueOnce(new Error('Jobber API is throttled; try again in a minute'))
    const { admin, conn, updates } = fakeAdmin({ jobs_cursor: 'c2' })
    expect(await runAutoSync(admin, client, opts())).toEqual({ steps: [], error: 'Jobber API is throttled; try again in a minute' })
    expect(conn).toMatchObject({ jobs_cursor: 'c2', last_sync_error: 'Jobber API is throttled; try again in a minute', sync_started_at: null })
    expect(updates.at(-1)).toEqual({ sync_started_at: null })
  })

  it('stops with an error when Jobber hands back the same cursor', async () => {
    vi.mocked(importJobsPage).mockResolvedValueOnce({ imported: 0, nextCursor: 'c2', total: 20, skipped: [] })
    const { admin, conn } = fakeAdmin({ jobs_cursor: 'c2' })
    expect((await runAutoSync(admin, client, opts())).error).toMatch(/not moving forward/)
    expect(conn.jobs_cursor).toBe('c2')
  })

  it('names what a jobs or details page imported without', async () => {
    vi.mocked(importJobsPage).mockResolvedValueOnce({ imported: 10, nextCursor: null, total: 10, skipped: ['visit', 'customer'] })
    const { admin, updates } = fakeAdmin({ jobs_cursor: 'c2' }, true)
    await runAutoSync(admin, client, opts(1))
    expect(updates[0]).toMatchObject({ jobs_cursor: null, last_sync_error: 'Imported without: visit notes, customer notes' })
  })
})

describe('syncCustomersStep', () => {
  it('stamps the sync and keeps Jobber’s detail warning', async () => {
    vi.mocked(syncCustomers).mockResolvedValueOnce({ customers: 1, properties: 1, archived: 0, detailsWarning: 'no tags' } as never)
    const { patch } = await syncCustomersStep({} as never, {} as never)
    expect(patch).toEqual({ customers_synced_at: expect.any(String), last_sync_error: 'Synced without contact details: no tags' })
  })
})
