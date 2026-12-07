import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Nav } from '@/components/nav'
import { PermsProvider } from '@/components/perms'

const nav = vi.hoisted(() => ({ path: '/' }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const render = (path: string) => {
  nav.path = path
  return renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><PermsProvider perms={['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] as const}><Nav /></PermsProvider></QueryClientProvider>)
}

describe('Nav sidebar', () => {
  it('home: the short list with G hints kept out of link names; Other pages closed; red Field mode', () => {
    const html = render('/')
    expect(html).toMatch(/aria-current="page"[^>]*>.*?Home<\/span>/)
    expect(html).toContain('<span aria-hidden="true" class="ml-auto pointer-coarse:hidden"><kbd')
    expect(html).toContain('>G J</kbd>')
    expect(html).toContain('>From the field<')
    expect(html).toMatch(/aria-expanded="false"[^>]*>.*?Other pages/)
    expect(html).not.toContain('>Purchasing<')
    expect(html).toContain('bg-brand-red')
    expect(html).not.toContain('Pin this job')
  })
  it('a page that lives under Other pages opens it', () => {
    const html = render('/purchasing')
    expect(html).toMatch(/aria-expanded="true"[^>]*>.*?Other pages/)
    expect(html).toMatch(/aria-current="page"[^>]*>.*?Purchasing</)
  })
  it('a job page shows the job section with its groups, Overview current', () => {
    const html = render('/jobs/abc')
    expect(html).toContain('This job')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/jobs\/abc"/)
    expect(html).not.toMatch(/aria-current="page"[^>]*href="\/jobs"/)
    expect(html).toContain('href="/jobs/abc?tab=money"')
    expect(html).not.toContain('tab=closeout') // hidden until the job loads and is an install
  })
})
