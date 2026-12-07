import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MaterialsList, type MaterialRow } from './materials-list'

const posState = { loaded: true }
const pos = [{ id: 'po1', status: 'ordered', po_number: '10482', vendor_name: 'Anixter',
  items: [{ item_id: 'i-nvr', manufacturer: '', part_number: 'N1', description: 'NVR', unit: 'ea' }] }]
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey[0] === 'job-pos' ? { data: posState.loaded ? pos : undefined, isSuccess: posState.loaded } : { data: { 'i-cable': 1000 } },
  useMutation: () => ({ mutate: () => {}, isPending: false }),
}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const row = (id: string, item_id: string | null, description: string, extra: Partial<MaterialRow> = {}): MaterialRow => ({
  id, item_id, description, manufacturer: 'Axis', part_number: description === 'NVR' ? 'N1' : 'P-' + id, unit: 'ea', quantity: 2,
  task_id: 't1', task: 'Cameras', ...extra,
})
const rows: MaterialRow[] = [
  row('a', 'i-cam', 'Dome camera'),
  row('b', 'i-nvr', 'NVR'),
  row('c', 'i-mount', 'Wall mount', { ordered_at: '2026-12-06T17:00:00Z', ordered_by_name: 'Will', ordered_note: 'Graybar counter' }),
  // two rows of one part: one marked, one not
  row('d', 'i-box', 'Back box', { ordered_at: '2026-12-06T17:00:00Z', ordered_by_name: 'Will' }),
  row('e', 'i-box', 'Back box', { task_id: 't2', task: 'Change order' }),
  { ...row('f', 'i-cable', 'Cat6'), unit: 'ft', quantity: 1200 },
]

describe('MaterialsList', () => {
  it('without ordering renders as before (the tech page)', () => {
    const all = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode="all" />)
    const task = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode="task" text="text-base" />)
    expect(all).toMatchSnapshot()
    expect(task).toMatchSnapshot()
    expect(all + task).not.toMatch(/checkbox|Ordered ·/)
  })

  const ordering = { readOnly: false, onChanged: () => {} }
  it('with ordering: a checkbox, the PO, or Ordered with Undo', () => {
    for (const mode of ['all', 'task'] as const) {
      const html = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode={mode} ordering={ordering} />)
      expect(html).toMatch(/role="checkbox"[^>]*aria-label="Select Dome camera"|aria-label="Select Dome camera"[^>]*role="checkbox"/)
      expect(html).toContain('PO 10482')
      expect(html).not.toContain('Select NVR')
      expect(html).toMatch(/Ordered · Dec 6 · Will/)
      expect(html).toContain('aria-label="Undo ordered for Wall mount"')
      expect(html).not.toContain('Select Wall mount')
    }
    // the merged Back box line is only partly ordered: its checkbox is back, with no Undo
    const all = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode="all" ordering={ordering} />)
    expect(all).toContain('Select Back box')
    expect(all).not.toContain('Undo ordered for Back box')
  })

  it('while the POs load: no checkbox yet, so a line already on a sent PO cannot be marked twice', () => {
    posState.loaded = false
    try {
      const html = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode="all" ordering={ordering} />)
      expect(html).not.toContain('role="checkbox"')
      expect(html).toContain('Ordered · Dec 6 · Will')
    } finally {
      posState.loaded = true
    }
  })

  it('read only (a cancelled job): the marks show, no checkbox and no Undo', () => {
    const html = renderToStaticMarkup(<MaterialsList jobId="j1" rows={rows} mode="all" ordering={{ ...ordering, readOnly: true }} />)
    expect(html).toContain('Ordered · Dec 6 · Will')
    expect(html).toContain('PO 10482')
    expect(html).not.toMatch(/checkbox|Undo/)
  })
})
