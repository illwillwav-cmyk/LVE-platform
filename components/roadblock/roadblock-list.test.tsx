import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { RoadblockList } from '@/components/roadblock/roadblock-list'
import type { RoadblockRow } from '@/lib/roadblocks'

vi.mock('next/navigation', () => ({ usePathname: () => '/roadblocks', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const base = { jobId: 'j1', jobNumber: 1001, jobPhase: null, who: 'Devon T.', createdAt: '2026-12-04T15:00:00Z', taskTitle: null, request: null }
const problem = (id: string, open: boolean) => ({
  ...base, kind: 'problem', id, what: `Problem ${id}`, open, status: open ? 'open' : 'resolved',
  roadblock: { photos: [], resolved_by_name: 'Pat', resolution_note: 'Fixed' },
}) as unknown as RoadblockRow
const material = {
  ...base, kind: 'material', id: 'm1', what: '2 box Cat6', open: true, status: 'requested', roadblock: null,
  request: { id: 'm1', status: 'requested', note: '', status_note: '' },
} as unknown as RoadblockRow

const render = (canResolve: boolean) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <RoadblockList rows={[problem('p1', true), problem('p2', false), material]} canResolve={canResolve} canSetRequestStatus={false}
      showJob jobHref={(j) => `/jobs/${j}`} onStatus={() => {}} />
  </QueryClientProvider>,
)
// The direct <li> children of the list, as e2e reads them with :scope > li.
const items = (html: string) => {
  const list = html.slice(html.lastIndexOf('<ul', html.indexOf('aria-label="Roadblocks"')))
  const out: string[] = []
  let depth = 0, start = -1
  for (const m of list.matchAll(/<(\/?)(li|ul)\b[^>]*>/g)) {
    if (m[2] === 'ul') { if (m[1]) { if (--depth < 0) break } else depth++; continue }
    if (!m[1] && depth === 1 && start < 0) start = m.index!
    if (m[1] && depth === 1 && start >= 0) { out.push(list.slice(start, m.index! + 5)); start = -1 }
  }
  return out
}

describe('RoadblockList', () => {
  it('three direct rows: an open problem (block inset edge, Open), a resolved one (done edge, Resolved), and a material request', () => {
    const rows = items(render(true))
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('before:bg-status-block')
    expect(rows[0]).toMatch(/<svg[^>]*>.*<\/svg>Open</)
    expect(rows[1]).toContain('before:bg-status-done')
    expect(rows[1]).toMatch(/<svg[^>]*>.*<\/svg>Resolved</)
    expect(rows[2]).toContain('before:bg-status-todo')
    expect(rows[0]).toMatch(/font-mono[^>]*>J-1001</)
  })
  it('Resolve shows only on the open problem when canResolve', () => {
    const rows = items(render(true))
    expect(rows.map((r) => r.includes('>Resolve<'))).toEqual([true, false, false])
    expect(render(false)).not.toContain('>Resolve<')
  })
})
