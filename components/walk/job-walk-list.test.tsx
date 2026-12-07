import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { JobWalkList } from './job-walk-list'

const walk = (id: string, status: string) => ({ id, status, title: `Walk ${id}`, customer_name: 'Acme', site_address: '1 Main St', walk_date: '2026-12-05' })
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: () => ({ data: [walk('w1', 'draft'), walk('w2', 'converted')], isLoading: false, isError: false }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('JobWalkList', () => {
  it('office: one h1 Job walks in the page head; each walk is a row link with a status edge and chip', () => {
    const html = renderToStaticMarkup(<JobWalkList basePath="/walks" />)
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toMatch(/<h1[^>]*>Job walks</)
    expect(html).toContain('data-page-head')
    expect(html).toContain('href="/walks/w1"')
    expect(html).toContain('href="/walks/w2"')
    expect(html).toMatch(/<li[^>]*before:bg-status-prog[^>]*><a[^>]*href="\/walks\/w1"/)
    expect(html).toMatch(/<\/svg>Walking Site</)
    expect(html).toMatch(/<li[^>]*before:bg-status-done[^>]*><a[^>]*href="\/walks\/w2"/)
  })
  it('field: a LargeTitle, no page head, links stay under /field/walks', () => {
    const html = renderToStaticMarkup(<JobWalkList basePath="/field/walks" />)
    expect(html).not.toContain('data-page-head')
    expect(html).toMatch(/<h1[^>]*text-\[30px\][^>]*>Job walks</)
    expect(html).toContain('href="/field/walks/w1"')
  })
})
