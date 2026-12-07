import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import TimePage from './page'

const job = { id: 'j1', job_number: 1001, phase_no: null, title: 'Lobby' }
const entry = (id: string, user_id: string, user_name: string, started_at: string, ended_at: string | null) => ({
  id, user_id, user_name, job, started_at, ended_at, checkin_lat: null, checkin_lng: null, checkout_lat: null, checkout_lng: null,
  checkin_location_status: null, checkout_location_status: null, checkin_accuracy_m: null, checkout_accuracy_m: null,
})
const day = {
  entries: [entry('e1', 'u1', 'Dev Tech', '2026-12-05T14:00:00Z', '2026-12-05T18:30:00Z'), entry('e2', 'u2', 'Ana Lee', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z')],
  notCheckedOut: [entry('e3', 'u1', 'Dev Tech', '2026-12-01T14:00:00Z', null)],
}
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => ({ data: queryKey[0] === 'time' ? day : undefined, isError: false }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams('day=2026-12-05') }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('TimePage', () => {
  const html = renderToStaticMarkup(<TimePage />)
  it('one h1 Time with the day, in Arizona, as its eyebrow', () => {
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toMatch(/<h1[^>]*>Time</)
    expect(html).toContain('Sat 5 Dec')
  })
  it('a card per tech with an h2 naming the tech, and a Not checked out status card with prog-edged rows', () => {
    expect(html).toMatch(/<section[^>]*><div[^>]*><h2[^>]*>Ana Lee<\/h2>/)
    expect(html).toMatch(/<section[^>]*><div[^>]*><h2[^>]*>Dev Tech<\/h2>/)
    expect(html).toMatch(/<div role="status"><section[^>]*><div[^>]*><h2[^>]*><span[^>]*><svg[^>]*>.*?<\/svg>Not checked out</)
    expect(html).toMatch(/<li class="[^"]*before:bg-status-prog[^"]*"/)
  })
})
