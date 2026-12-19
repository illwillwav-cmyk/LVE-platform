import { describe, expect, it, vi } from 'vitest'
import { requireOffice } from '@/lib/auth'
import { fetchEstimateData } from '@/lib/estimate-data'
import { example } from '@/lib/estimate-fixture'
import { POST } from './route'

vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/view-as', () => ({ viewingAsRefusal: vi.fn(async () => null) }))
vi.mock('@/lib/estimate-data', async (orig) => ({ ...(await orig<typeof import('@/lib/estimate-data')>()), fetchEstimateData: vi.fn() }))
vi.mock('@/lib/proposal', async (orig) => ({ ...(await orig<typeof import('@/lib/proposal')>()), fetchProposalParts: vi.fn(async () => ({})) }))
vi.mock('@/lib/jobber', () => ({
  getJobberClient: () => ({
    createDraftQuote: async () => ({ id: 'q950', quoteNumber: '950', webUri: 'https://jobber/q950', title: '' }),
    updateDraftQuote: async () => ({ id: 'q950', quoteNumber: '950', webUri: 'https://jobber/q950', title: '' }),
  }),
}))

// A Supabase stand-in: every read answers with a row, and the estimates write-back answers with `writeError` and `rows`.
const db = (writeError: unknown, rows: unknown[] = [{ id: 'e1' }]) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {}
    const row = table === 'customers' ? { id: 'c1', name: 'C', jobber_id: 'gid://jobber/Client/1' } : null
    for (const k of ['select', 'eq', 'update']) q[k] = () => q
    q.single = q.maybeSingle = async () => ({ data: row, error: null })
    q.then = (res: (v: unknown) => void) => res(table === 'estimates' ? { data: writeError ? null : rows, error: writeError } : { data: null, error: null })
    return q
  },
})

describe('POST /api/jobber/push-quote write-back (api-2)', () => {
  it('reports a failed save of the new Jobber quote id instead of saying it worked', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db({ message: 'permission denied' }) as never, userId: 'u1' })
    vi.mocked(fetchEstimateData).mockResolvedValue(example)
    const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ estimateId: 'e1' }) }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/#950/)
  })
  it('still answers with the quote when the save works', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db(null) as never, userId: 'u1' })
    vi.mocked(fetchEstimateData).mockResolvedValue(example)
    const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ estimateId: 'e1' }) }))
    expect(res.status).toBe(200)
    expect((await res.json()).quoteNumber).toBe('950')
  })
  // RLS that filters the row out gives no error and no rows: the link is not saved either.
  it('reports a write-back that saved no row on a new quote', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db(null, []) as never, userId: 'u1' })
    vi.mocked(fetchEstimateData).mockResolvedValue(example)
    const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ estimateId: 'e1' }) }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/#950 was made.*Don't push again/)
  })
  it('on an update that saved no row, just says the link could not be saved', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db(null, []) as never, userId: 'u1' })
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...example, estimate: { ...example.estimate, jobber_quote_id: 'q950', jobber_quote_number: '950' } })
    const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ estimateId: 'e1' }) }))
    expect(res.status).toBe(500)
    const { error } = await res.json()
    expect(error).toMatch(/couldn't save/)
    expect(error).not.toMatch(/was made|push again/)
  })
})
