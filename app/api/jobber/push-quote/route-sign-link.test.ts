import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireOffice } from '@/lib/auth'
import { fetchEstimateData } from '@/lib/estimate-data'
import { example } from '@/lib/estimate-fixture'
import type { JobberQuoteInput } from '@/lib/jobber/client'
import { POST } from './route'

vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/view-as', () => ({ viewingAsRefusal: vi.fn(async () => null) }))
vi.mock('@/lib/estimate-data', async (orig) => ({ ...(await orig<typeof import('@/lib/estimate-data')>()), fetchEstimateData: vi.fn() }))
vi.mock('@/lib/proposal', async (orig) => ({ ...(await orig<typeof import('@/lib/proposal')>()), fetchProposalParts: vi.fn(async () => ({})) }))
const sent: JobberQuoteInput[] = []
vi.mock('@/lib/jobber', () => ({
  getJobberClient: () => ({
    createDraftQuote: async (input: JobberQuoteInput) => { sent.push(input); return { id: 'q1', quoteNumber: '1', webUri: 'https://jobber/q1', title: '' } },
    updateDraftQuote: async () => null,
  }),
}))

// Every read answers with a row; `proposal` is the version's proposals row.
const db = (proposal: unknown) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {}
    const row = table === 'customers' ? { id: 'c1', name: 'C', jobber_id: 'gid://jobber/Client/1' } : table === 'proposals' ? proposal : null
    for (const k of ['select', 'eq', 'update']) q[k] = () => q
    q.single = q.maybeSingle = async () => ({ data: row, error: null })
    q.then = (res: (v: unknown) => void) => res(table === 'estimates' ? { data: [{ id: 'e1' }], error: null } : { data: null, error: null })
    return q
  },
})
const push = () => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ estimateId: 'e1' }) }))

describe('POST /api/jobber/push-quote: the LVE sign link (audit #1)', () => {
  beforeEach(() => {
    sent.length = 0
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://lve.example')
    vi.mocked(fetchEstimateData).mockResolvedValue(sentEstimate)
  })
  const sentEstimate = { ...example, estimate: { ...example.estimate, status: 'sent' as const } }
  const signed = () => vi.mocked(requireOffice).mockResolvedValue({ supabase: db({ token: 'tok', sent_at: '2026-12-19T00:00:00Z', options: {} }) as never, userId: 'u1' })
  it('a viewed proposal keeps its link', async () => {
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...example, estimate: { ...example.estimate, status: 'viewed' } })
    signed()
    expect((await push()).status).toBe(200)
    expect(sent[0].message).toContain('https://lve.example/p/tok')
  })
  it('an older version (not the current one): no link', async () => {
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...sentEstimate, isCurrent: false, version: { ...example.version, id: 'v0' } })
    signed()
    expect((await push()).status).toBe(200)
    expect(sent[0].message).not.toContain('sign online')
  })
  it.each(['draft', 'accepted', 'declined'] as const)('estimate %s: no link', async (status) => {
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...example, estimate: { ...example.estimate, status } })
    signed()
    expect((await push()).status).toBe(200)
    expect(sent[0].message).not.toContain('sign online')
  })
  it('no site URL set: no link (never undefined/p/…)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '')
    signed()
    expect((await push()).status).toBe(200)
    expect(sent[0].message).not.toContain('/p/tok')
  })
  it('a sent proposal: its link goes in the Jobber message', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db({ token: 'tok', sent_at: '2026-12-19T00:00:00Z', options: {} }) as never, userId: 'u1' })
    expect((await push()).status).toBe(200)
    expect(sent[0].message).toContain('Review and sign online: https://lve.example/p/tok')
  })
  it('not sent yet (no live link): no link in the message', async () => {
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db({ token: 'tok', sent_at: null, options: {} }) as never, userId: 'u1' })
    expect((await push()).status).toBe(200)
    expect(sent[0].message).not.toContain('sign online')
  })
})
