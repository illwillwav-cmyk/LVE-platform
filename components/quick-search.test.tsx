import { Command } from 'cmdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PermsProvider } from '@/components/perms'
import { PaletteFooter, PaletteList } from '@/components/quick-search'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const render = (props: Partial<Parameters<typeof PaletteList>[0]>) =>
  renderToStaticMarkup(
    <PermsProvider perms={['settings.edit', 'money.costs', 'money.labor', 'money.sell', 'purchasing.requests', 'purchasing.po', 'purchasing.receive'] as const}>
      <Command shouldFilter={false}>
        <Command.List>
          <PaletteList text="" rows={[]} status={null} onPage={() => {}} onHit={() => {}} {...props} />
        </Command.List>
      </Command>
    </PermsProvider>,
  )

describe('PaletteList', () => {
  it('blank text lists every page under Go to', () => {
    const html = render({})
    expect(html).toContain('Go to')
    expect(html).toContain('Estimates')
    expect(html).toContain('From the field')
  })
  it('filters pages and shows search hits by group, numbers in mono', () => {
    const html = render({ text: 'jo', rows: [{ kind: 'job', id: 'j1', label: 'J-1001 Gate cameras', detail: 'Okapi HOA' }] })
    expect(html).toContain('Jobs')
    expect(html).toContain('Job walks')
    expect(html).not.toContain('Estimates')
    expect(html).toMatch(/font-mono[^>]*>J-1001</)
    expect(html).toContain('Okapi HOA')
  })
  it('puts a phased job number in mono', () => {
    const html = render({ text: 'jo', rows: [{ kind: 'job', id: 'j2', label: 'J-1001-2 Phase two', detail: 'Okapi HOA' }] })
    expect(html).toMatch(/font-mono[^>]*>J-1001-2</)
  })
  it('says when search failed', () => {
    expect(render({ text: 'zz', status: 'Couldn’t search. Try again.' })).toContain('Couldn’t search. Try again.')
  })
})

describe('PaletteFooter', () => {
  it('shows the key hints', () => {
    const html = renderToStaticMarkup(<PaletteFooter />)
    expect(html).toContain('<kbd')
    expect(html).toContain('open')
    expect(html).toContain('close')
  })
})
