import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PhoneTabBar } from '@/components/tech/ui/phone-tab-bar'

const nav = vi.hoisted(() => ({ pathname: '/my/jobs/j1', search: 'view=plans' }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const render = (el: React.ReactElement) =>
  renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>)

describe('PhoneTabBar', () => {
  it('draws the tech tabs with Plans active on a job and the red +', () => {
    nav.pathname = '/my/jobs/j1'
    nav.search = 'view=plans'
    const html = render(<PhoneTabBar app="tech" label="Tech quick navigation" readOnly={false} className="md:hidden" />)
    expect(html).toContain('aria-label="Tech quick navigation"')
    for (const name of ['Today', 'Jobs', 'Plans', 'Inbox']) expect(html).toContain(`>${name}</span>`)
    expect(html).toMatch(/<a[^>]*href="\/my\/jobs\/j1\?view=plans"[^>]*aria-current="page"|<a[^>]*aria-current="page"[^>]*href="\/my\/jobs\/j1\?view=plans"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Quick actions"')
    expect(html).toContain('aria-label="Notifications, Inbox"') // starts like the bell's name, ends with the visible label
  })

  it('has no + and no Inbox when read only (View as)', () => {
    const html = render(<PhoneTabBar app="tech" label="Tech quick navigation" readOnly className="md:hidden" />)
    expect(html).not.toContain('Quick actions')
    expect(html).not.toContain('Inbox')
    expect(html).not.toContain('Notifications')
  })

  it('carries the field Today badge', () => {
    nav.pathname = '/field'
    nav.search = ''
    const html = render(<PhoneTabBar app="field" label="Field quick navigation" readOnly={false} todayBadge={3} className="lg:hidden" />)
    expect(html).toMatch(/href="\/field"[^>]*>.*?>3<span class="sr-only"> need you<\/span><\/span>.*?>Today<\/span><\/a>/)
  })
})
