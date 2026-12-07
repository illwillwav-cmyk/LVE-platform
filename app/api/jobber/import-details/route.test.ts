import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { importDetailsPage } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { POST } from './route'

const { admin, update, conn, connErr } = vi.hoisted(() => {
  const update = vi.fn()
  const conn = { details_cursor: null as number | null }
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
vi.mock('@/lib/jobber/sync', () => ({ importDetailsPage: vi.fn() }))

const post = (body: unknown) => POST(new Request('http://x/api/jobber/import-details', { method: 'POST', body: JSON.stringify(body) }))
const page = { imported: 2, nextCursor: 2299, total: 10, skipped: [] as string[], missing: [] as string[] }

describe('POST /api/jobber/import-details', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    conn.details_cursor = null
    connErr.current = null
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.rpc.mockResolvedValue({ data: true, error: null })
    update.mockResolvedValue({ error: null })
    vi.mocked(importDetailsPage).mockResolvedValue(page)
  })

  it('403 for anyone but the office', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect((await post({})).status).toBe(403)
    expect(importDetailsPage).not.toHaveBeenCalled()
  })

  it('claims the lease with p_force, reads saved cursor, and saves next cursor', async () => {
    conn.details_cursor = 2305
    const res = await post({})
    expect(admin.rpc).toHaveBeenCalledWith('claim_jobber_sync', { p_force: true })
    expect(importDetailsPage).toHaveBeenCalledWith({}, expect.anything(), 2305)
    expect(await res.json()).toEqual({ imported: 2, done: false, total: 10, cursor: 2299, skipped: [], missing: 0 })
    expect(update).toHaveBeenCalledWith({ details_cursor: 2299, last_sync_error: null, sync_started_at: null })
  })

  it('restart ignores the saved cursor and starts from null', async () => {
    conn.details_cursor = 2305
    await post({ restart: true })
    expect(importDetailsPage).toHaveBeenCalledWith({}, expect.anything(), null)
  })

  it('sets details_synced_at, clears details_cursor, and records skipped kinds when done', async () => {
    vi.mocked(importDetailsPage).mockResolvedValue({ ...page, nextCursor: null, skipped: ['time sheets', 'expenses'] })
    const res = await post({})
    expect((await res.json()).done).toBe(true)
    expect(update).toHaveBeenCalledWith({
      details_cursor: null,
      details_synced_at: expect.any(String),
      last_sync_error: 'Imported without: time sheets, expenses',
      sync_started_at: null,
    })
  })

  it('keeps the cursor and records the error when Jobber fails', async () => {
    conn.details_cursor = 2305
    vi.mocked(importDetailsPage).mockRejectedValue(new Error('Jobber API is throttled; try again in a minute'))
    const res = await post({})
    expect(res.status).toBe(502)
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'Jobber API is throttled; try again in a minute', sync_started_at: null })
  })

  it('returns 409 when Jobber needs reauth', async () => {
    vi.mocked(importDetailsPage).mockRejectedValue(new JobberReauthRequired())
    expect((await post({})).status).toBe(409)
  })

  it('returns busy when another sync holds the lease', async () => {
    admin.rpc.mockResolvedValue({ data: false, error: null })
    expect(await (await post({})).json()).toEqual({ busy: true })
    expect(importDetailsPage).not.toHaveBeenCalled()
  })

  it('clears saved cursor when a restart fails', async () => {
    vi.mocked(importDetailsPage).mockRejectedValue(new Error('boom'))
    expect((await post({ restart: true })).status).toBe(502)
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'boom', details_cursor: null, sync_started_at: null })
  })

  it('releases the lease when the cursor cannot be read', async () => {
    connErr.current = { code: 'X' }
    const res = await post({})
    expect(res.status).toBe(502)
    expect(importDetailsPage).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith({ last_sync_error: expect.any(String), sync_started_at: null })
  })
})
