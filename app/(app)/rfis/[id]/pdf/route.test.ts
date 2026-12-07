import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ role: null as string | null, row: null as Record<string, unknown> | null }))
const db = vi.hoisted(() => ({
  auth: {
    getClaims: async () => ({ data: state.role ? { claims: { sub: 'u1' } } : null }),
    getUser: async () => ({ data: { user: state.role ? { id: 'u1' } : null } }),
  },
  rpc: async () => ({ data: (state.role === 'office' ? ['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] : state.role === 'supervisor' ? ['money.costs', 'purchasing.receive'] : []), error: null }),   // my_permissions: the seeded roles' defaults
  from: (table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => table === 'profiles'
          ? { data: state.role ? { role: state.role } : null, error: null }
          : table === 'rfis' ? { data: state.row, error: null }
          : { data: { customer_id: 'c1', title: 'Job', estimate_number: 5, customer: { name: 'Pat', company_name: 'Acme' }, property: null }, error: null },
      }),
    }),
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => db }))
vi.mock('@/lib/rfi-pdf', () => ({ renderRfiPdf: vi.fn(async () => Buffer.from('%PDF-1')) }))
import { renderRfiPdf } from '@/lib/rfi-pdf'
import { GET } from './route'

const call = () => GET(new Request('http://x/rfis/r1/pdf'), { params: Promise.resolve({ id: 'r1' }) })
const draft = { id: 'r1', status: 'draft', number: null, estimate_id: 'e1', job_id: null, subject: 'Door', sections: [], snapshot: null }

describe('RFI PDF route', () => {
  beforeEach(() => { state.role = null; state.row = draft; vi.mocked(renderRfiPdf).mockClear() })

  it.each([['tech'], [null]])('refuses %s with 403', async (role) => {
    state.role = role
    expect((await call()).status).toBe(403)
    expect(renderRfiPdf).not.toHaveBeenCalled()
  })

  it('renders a draft from the live row, marked as a draft', async () => {
    state.role = 'office'
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''DRAFT%20Door.pdf")
    expect(vi.mocked(renderRfiPdf).mock.calls[0][0]).toMatchObject({ subject: 'Door', customerLine: 'Acme' })
    expect(vi.mocked(renderRfiPdf).mock.calls[0][1]).toMatchObject({ draft: true })
  })

  it('renders an answered RFI from its snapshot with the answers', async () => {
    state.role = 'office'
    state.row = { ...draft, status: 'answered', number: 'ALV-RFI-AC-001', snapshot: { subject: 'Door', number: 'ALV-RFI-AC-001' }, answers: { q: { choices: [0], text: '' } }, answered_name: 'Pat', answered_email: 'p@x.test', answered_at: '2026-12-04T00:00:00Z' }
    const res = await call()
    expect(res.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''ALV-RFI-AC-001%20Door.pdf")
    expect(vi.mocked(renderRfiPdf).mock.calls[0][1]).toMatchObject({ draft: false, answered: { name: 'Pat', email: 'p@x.test' } })
  })

  it('?inline=1 opens in the browser (Preview PDF)', async () => {
    state.role = 'office'
    const res = await GET(new Request('http://x/rfis/r1/pdf?inline=1'), { params: Promise.resolve({ id: 'r1' }) })
    expect(res.headers.get('content-disposition')).toBe("inline; filename*=UTF-8''DRAFT%20Door.pdf")
  })

  it('404s a missing RFI', async () => {
    state.role = 'office'; state.row = null
    expect((await call()).status).toBe(404)
  })
})
