import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ShellHeader } from '@/components/shell-header'

vi.mock('next/navigation', () => ({ usePathname: () => '/estimates/1', useRouter: () => ({ push: vi.fn() }) }))

describe('ShellHeader', () => {
  it('shows the crumb, search trigger with its key hint, and the account menu', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <ShellHeader onOpenSearch={() => {}} name="Pat Office" role="office" onSignOut={() => {}} />
      </QueryClientProvider>,
    )
    expect(html).toContain('aria-label="Search (Ctrl+K)"')
    expect(html).toContain('aria-label="Breadcrumb"')
    expect(html).toContain('Sales')
    expect(html).toMatch(/aria-current="page"[^>]*>Estimates</)
    expect(html).toContain('<kbd')
    expect(html).toContain('aria-label="Account menu: Pat Office"')
    expect(html).toContain('>PO<')
  })
})
