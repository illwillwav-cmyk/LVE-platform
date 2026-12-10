import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Nav } from '@/components/nav'
import { PermsProvider } from '@/components/perms'
import type { Permission } from '@/lib/permissions'

const nav = vi.hoisted(() => ({ path: '/' }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const ALL = ['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] as const
const render = (path: string, perms: readonly Permission[] = ALL) => {
  nav.path = path
  return renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><PermsProvider perms={perms}><Nav /></PermsProvider></QueryClientProvider>)
}
// The desktop sidebar and the phone bottom bar are both in the markup (CSS shows one); split them to check each.
const sidebar = (html: string) => html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))
const bottomBar = (html: string) => html.slice(html.indexOf('data-office-bar'), html.indexOf('</nav>', html.indexOf('data-office-bar')))

describe('Nav sidebar', () => {
  it('home: every page in the new groups, no Other pages fold; G hints kept out of link names; red Field mode', () => {
    const html = sidebar(render('/'))
    expect(html).toMatch(/aria-current="page"[^>]*>.*?Home<\/span>/)
    expect(html).toContain('<span aria-hidden="true" class="ml-auto pointer-coarse:hidden"><kbd')
    expect(html).toContain('>G J</kbd>')
    expect(html).not.toContain('Other pages')
    for (const label of ['Sales', 'Jobs', 'Money &amp; supplies', 'Catalog']) expect(html).toContain(`>${label}</p>`)
    expect(html).not.toContain('>Job walks</span>')
    const order = ['Home', 'Requests', 'Estimates', 'Customers', 'Sites', 'Jobs', 'Schedule', 'Service calls', 'Tasks',
      'From the field', 'Purchasing', 'Inventory', 'Time', 'Job costs', 'Items', 'Assemblies', 'Field guide', 'Vault', 'Settings']
    const at = order.map((l) => html.indexOf(`>${l}</span>`))
    expect(at.every((i) => i > 0)).toBe(true)
    expect([...at].sort((x, y) => x - y)).toEqual(at)
    expect(html).toContain('Search pages, jobs, customers…')
    expect(html).toContain('bg-brand-red')
    expect(html).not.toContain('Pin this job')
  })
  it('without purchasing or money permissions those pages are gone from the sidebar and the bar', () => {
    const html = render('/', ['settings.edit'])
    for (const l of ['Purchasing', 'Estimates', 'Job costs']) expect(html).not.toContain(`>${l}</span>`)
    expect(html).toContain('>Inventory</span>')
  })
  it('phone bottom bar: Home, Jobs, Schedule, Estimates and Menu; the current page highlighted', () => {
    const bar = bottomBar(render('/schedule'))
    expect([...bar.matchAll(/<span[^>]*>([^<]+)<\/span><\/(?:a|button)>/g)].map((m) => m[1])).toEqual(['Home', 'Jobs', 'Schedule', 'Estimates', 'Menu'])
    expect(bar).toMatch(/aria-current="page"[^>]*href="\/schedule"/)
    expect(bar).toMatch(/aria-label="Menu"[^>]*aria-expanded="false"/)
  })
  it('on a job walk, Jobs is current in the sidebar and the phone bar', () => {
    const all = render('/walks/w1')
    expect(sidebar(all)).toMatch(/aria-current="page"[^>]*href="\/jobs"/)
    expect(bottomBar(all)).toMatch(/aria-current="page"[^>]*href="\/jobs"/)
  })
  it('a job page shows the job section with its groups, Overview current', () => {
    const all = render('/jobs/abc')
    const html = sidebar(all)
    expect(bottomBar(all)).toMatch(/aria-current="page"[^>]*href="\/jobs"/) // the phone bar still says you are in Jobs
    expect(html).toContain('This job')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/jobs\/abc"/)
    expect(html).not.toMatch(/aria-current="page"[^>]*href="\/jobs"/)
    expect(html).toContain('href="/jobs/abc?tab=money"')
    expect(html).not.toContain('tab=closeout') // hidden until the job loads and is an install
  })
})
