import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireOffice } from '@/lib/auth'
import { syncCustomers } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { viewingAsRefusal } from '@/lib/view-as'
import { POST } from './route'

const { admin, update } = vi.hoisted(() => {
  const update = vi.fn()
  const admin = { rpc: vi.fn(), from: vi.fn(() => ({ update: (patch: unknown) => ({ eq: () => update(patch) }) })) }
  return { admin, update }
})
vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/view-as', () => ({ viewingAsRefusal: vi.fn(async () => null) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }))
vi.mock('@/lib/jobber', () => ({ getJobberClient: () => ({}) }))
vi.mock('@/lib/jobber/sync', () => ({ syncCustomers: vi.fn() }))

const post = (body: unknown) => POST(new Request('http://x/api/jobber/sync', { method: 'POST', body: JSON.stringify(body) }))

describe('POST /api/jobber/sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.rpc.mockResolvedValue({ data: true, error: null })
    update.mockResolvedValue({ error: null })
  })

  it('409 while viewing as someone (read only), touching nothing', async () => {
    vi.mocked(viewingAsRefusal).mockResolvedValueOnce({ ok: false, message: 'Viewing as Sam: read only.' })
    const res = await post({})
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Viewing as Sam: read only.' })
    expect(admin.rpc).not.toHaveBeenCalled()
    expect(syncCustomers).not.toHaveBeenCalled()
  })

  it('skips when the lease or freshness check says so, without pulling', async () => {
    admin.rpc.mockResolvedValue({ data: false, error: null })
    expect(await (await post({})).json()).toEqual({ skipped: true })
    expect(admin.rpc).toHaveBeenCalledWith('claim_jobber_sync', { p_force: false })
    expect(syncCustomers).not.toHaveBeenCalled()
  })

  it('records success, clears the last error and the lease', async () => {
    vi.mocked(syncCustomers).mockResolvedValue({ customers: 5, properties: 6, archived: 0, detailsWarning: null })
    const res = await post({ force: true })
    expect(admin.rpc).toHaveBeenCalledWith('claim_jobber_sync', { p_force: true })
    expect(await res.json()).toEqual({ customers: 5, properties: 6, archived: 0, detailsWarning: null })
    expect(update).toHaveBeenCalledWith({ customers_synced_at: expect.any(String), last_sync_error: null, sync_started_at: null })
  })

  it('shows a failed pull: stores the error, returns 502, frees the lease so the next pull can run', async () => {
    vi.mocked(syncCustomers).mockRejectedValue(new Error('Jobber API is throttled; try again in a minute'))
    const res = await post({ force: true })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Jobber API is throttled; try again in a minute' })
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'Jobber API is throttled; try again in a minute', sync_started_at: null })
  })

  it('asks for a reconnect when the Jobber token is no longer accepted', async () => {
    vi.mocked(syncCustomers).mockRejectedValue(new JobberReauthRequired())
    const res = await post({})
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Reconnect Jobber in Settings' })
    expect(update).toHaveBeenCalledWith({ last_sync_error: 'Reconnect Jobber in Settings', sync_started_at: null })
  })
})
