import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { importJobsPage, syncCustomers } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { restripJobberNotes, stripIncoming } from '@/lib/vault-strip'
import { viewingAsRefusal } from '@/lib/view-as'
import { POST } from './route'

const { admin, update, conn, connErr } = vi.hoisted(() => {
  const update = vi.fn()
  const conn = { jobs_cursor: null as string | null }
  const connErr = { current: null as { code: string } | null }
  const admin = {
    rpc: vi.fn(),
    from: vi.fn(() => ({
      update: (patch: unknown) => ({ eq: () => update(patch) }),
      select: () => ({ single: async () => ({ data: connErr.current ? null : conn, error: connErr.current }) }),
    })),
  }
  return { admin, update, conn, connErr }
})
vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/view-as', () => ({ viewingAsRefusal: vi.fn(async () => null) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }))
vi.mock('@/lib/jobber', () => ({ getJobberClient: () => ({}) }))
vi.mock('@/lib/jobber/sync', () => ({ syncCustomers: vi.fn(), importJobsPage: vi.fn() }))
vi.mock('@/lib/vault-strip', () => ({ restripJobberNotes: vi.fn(async () => 0), stripIncoming: vi.fn(async (_a: unknown, rows: unknown) => rows) }))

const post = (body: unknown) => POST(new Request('http://x/api/jobber/import-jobs', { method: 'POST', body: JSON.stringify(body) }))
const page = { imported: 10, nextCursor: 'c2', total: 25, skipped: [] as string[] }

describe('POST /api/jobber/import-jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    conn.jobs_cursor = null
    connErr.current = null
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.rpc.mockResolvedValue({ data: true, error: null })
    update.mockResolvedValue({ error: null })
    vi.mocked(importJobsPage).mockResolvedValue(page)
  })

  it('409 while viewing as someone (read only), touching nothing', async () => {
    vi.mocked(viewingAsRefusal).mockResolvedValueOnce({ ok: false, message: 'Viewing as Sam: read only.' })
    const res = await post({})
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Viewing as Sam: read only.' })
    expect(admin.rpc).not.toHaveBeenCalled()
    expect(importJobsPage).not.toHaveBeenCalled()
  })

  it('403 for anyone but the office', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect((await post({})).status).toBe(403)
    expect(importJobsPage).not.toHaveBeenCalled()
  })

  it('writes one page from the saved cursor and saves the next cursor', async () => {
    conn.jobs_cursor = 'c1'
    const res = await post({})
    expect(admin.rpc).toHaveBeenCalledWith('claim_jobber_sync', { p_force: true })
    expect(importJobsPage).toHaveBeenCalledWith({}, expect.anything(), 'c1', expect.any(Function))
    expect(syncCustomers).not.toHaveBeenCalled()
    expect(await res.json()).toEqual({ imported: 10, done: false, total: 25, cursor: 'c2', skipped: [] })
    expect(update).toHaveBeenCalledWith({ jobs_cursor: 'c2', last_sync_error: null, sync_started_at: null })
  })

  it('takes vault-moved lines out of the Jobber notes again after every page; a failure keeps the cursor for a retry', async () => {
    conn.jobs_cursor = 'c1'
    await post({})
    expect(restripJobberNotes).toHaveBeenCalledWith(admin)
    // the page's rows go through the vault strip before import_jobber_jobs writes them
    const prepare = vi.mocked(importJobsPage).mock.calls[0][3]!
    const rows = { jobs: [], notes: [] }
    expect(await prepare(rows)).toBe(rows)
    expect(stripIncoming).toHaveBeenCalledWith(admin, rows)
    vi.mocked(restripJobberNotes).mockRejectedValueOnce(new Error('Could not clean a Jobber note.'))
    const res = await post({})
    expect(res.status).toBe(502)
    expect(update).toHaveBeenLastCalledWith({ last_sync_error: 'Could not clean a Jobber note.', sync_started_at: null })
  })

  it('restart starts from the first page without syncing customers (the tab syncs them in its own request)', async () => {
    conn.jobs_cursor = 'c1'
    await post({ restart: true })
    expect(syncCustomers).not.toHaveBeenCalled()
    expect(importJobsPage).toHaveBeenCalledWith({}, expect.anything(), null, expect.any(Function))
  })

  it('the last page sets jobs_synced_at, clears the cursor and records skipped kinds', async () => {
    vi.mocked(importJobsPage).mockResolvedValue({ ...page, nextCursor: null, skipped: ['visit', 'customer'] })
    const res = await post({})
    expect((await res.json()).done).toBe(true)
    expect(update).toHaveBeenCalledWith({
      jobs_cursor: null, jobs_synced_at: expect.any(String),
      last_sync_error: 'Imported without: visit notes, customer notes', sync_started_at: null,
    })
  })

  it('when Jobber throws the cursor stays and the error is stored', async () => {
    conn.jobs_cursor = 'c1'
    vi.mocked(importJobsPage).mockRejectedValue(new Error('Jobber API is throttled; try again in a minute'))
    const res = await post({})
    expect(res.status).toBe(502)
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'Jobber API is throttled; try again in a minute', sync_started_at: null })
  })

  it('names a database refusal and does not move the cursor', async () => {
    vi.mocked(importJobsPage).mockRejectedValue(new Error('Could not save the jobs (job #2298): duplicate key'))
    const res = await post({})
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('job #2298')
    expect(update).toHaveBeenCalledWith({ last_sync_error: expect.stringContaining('job #2298'), sync_started_at: null })
  })

  it('asks for a reconnect on 409', async () => {
    vi.mocked(importJobsPage).mockRejectedValue(new JobberReauthRequired())
    expect((await post({})).status).toBe(409)
  })

  it('skips when another import holds the lease', async () => {
    admin.rpc.mockResolvedValue({ data: false, error: null })
    expect(await (await post({})).json()).toEqual({ busy: true })
    expect(importJobsPage).not.toHaveBeenCalled()
  })

  it('a failed restart also clears the saved cursor', async () => {
    vi.mocked(importJobsPage).mockRejectedValue(new Error('boom'))
    expect((await post({ restart: true })).status).toBe(502)
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'boom', jobs_cursor: null, sync_started_at: null })
  })

  it('fails the request, frees the lease and imports nothing when the cursor cannot be read', async () => {
    connErr.current = { code: 'X' }
    const res = await post({})
    expect(res.status).toBe(502)
    expect(importJobsPage).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith({ last_sync_error: expect.any(String), sync_started_at: null })
  })
})
