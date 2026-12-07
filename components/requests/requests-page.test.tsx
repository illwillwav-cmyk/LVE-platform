import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { RequestsPage } from './requests-page'

const req = (id: string, n: number, status: string, estimate: { id: string; estimate_number: number } | null) => ({
  id, request_number: n, status, caller_name: `Caller ${n}`, what_for: 'Cameras', customer: null, property: null, estimator: null,
  walk: null, estimate, contact_phone: '', contact_email: '', notes: '', site_address: '',
})
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: () => ({ data: [req('r1', 11, 'new', null), req('r2', 12, 'estimating', { id: 'e9', estimate_number: 9 })], isPending: false, isError: false }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('RequestsPage', () => {
  const html = renderToStaticMarkup(<RequestsPage />)
  const list = html.slice(html.indexOf('aria-label="Requests"'))
  const items = list.split(/<li /).slice(1)
  it('one h1 Requests and a Requests list with a card per request', () => {
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toMatch(/<h1[^>]*>Requests</)
    expect(items).toHaveLength(2)
  })
  it('the new request has the scheduled edge and its word; the estimating one opens its estimate', () => {
    expect(items[0]).toContain('before:bg-status-scheduled')
    expect(items[0]).toMatch(/<\/svg>New</)
    expect(items[0]).toMatch(/font-mono[^>]*>R-<!-- -->11<|font-mono[^>]*>R-11</)
    expect(items[1]).toContain('before:bg-status-prog')
    expect(items[1]).toContain('Open estimate')
    expect(items[1]).toContain('href="/estimates/e9"')
  })
})
