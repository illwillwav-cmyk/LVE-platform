import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireOffice } from '@/lib/auth'
import { fetchEstimateData } from '@/lib/estimate-data'
import { viewingAsRefusal } from '@/lib/view-as'
import { POST } from './route'

vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/view-as', () => ({ viewingAsRefusal: vi.fn(async () => null) }))
vi.mock('@/lib/estimate-data', () => ({ fetchEstimateData: vi.fn(), toPricingInput: vi.fn() }))
vi.mock('@/lib/jobber', () => ({ getJobberClient: vi.fn() }))

const post = (body: unknown) => POST(new Request('http://x/api/jobber/push-quote', { method: 'POST', body: JSON.stringify(body) }))

describe('POST /api/jobber/push-quote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
  })

  it('409 while viewing as someone (read only), before reading or pushing anything', async () => {
    vi.mocked(viewingAsRefusal).mockResolvedValueOnce({ ok: false, message: 'Viewing as Sam: read only.' })
    const res = await post({ estimateId: 'e1' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Viewing as Sam: read only.' })
    expect(fetchEstimateData).not.toHaveBeenCalled()
  })

  it('not viewing: goes on to the estimate', async () => {
    expect((await post({})).status).toBe(400)   // estimateId is required: past the guard
    expect(viewingAsRefusal).toHaveBeenCalled()
  })
})
