import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { InventoryBoard } from './inventory-board'

const loc = { id: 'l1', name: 'Main Warehouse', location_type: 'warehouse', notes: null }
const item = { id: 'i1', name: 'Dome camera', part_number: 'DC-1', unit: 'ea', manufacturer: '' }
const stock = [{ id: 's1', location_id: 'l1', item_id: 'i1', quantity: 1, min_quantity: 2, bin_location: 'A1' }]
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
    const k = String(queryKey[1] ?? queryKey[0])
    const data = k.includes('location') ? [loc] : k.includes('stock') ? stock : k.includes('catalog') ? [item] : undefined
    return { data, isLoading: false, isError: false }
  },
}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('InventoryBoard', () => {
  it('office: one h1 in the page head, Add Van / Site, and a low-stock chip with an icon and words', () => {
    const html = renderToStaticMarkup(<InventoryBoard canManage />)
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toContain('data-page-head')
    expect(html).toContain('Add Van / Site')
    expect(html).toMatch(/bg-status-prog-50[^>]*><svg[^>]*>.*?<\/svg>1 low stock</)
    expect(html).toContain('before:bg-status-prog') // the low row's inset status edge
  })
  it('phone, crew: a LargeTitle, no page head, no Add Van / Site', () => {
    const html = renderToStaticMarkup(<InventoryBoard canManage={false} phone />)
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).not.toContain('data-page-head')
    expect(html).toMatch(/<h1[^>]*text-\[30px\]/)
    expect(html).not.toContain('Add Van / Site')
  })
  it('the four stock views are one Segmented group', () => {
    const html = renderToStaticMarkup(<InventoryBoard canManage />)
    const group = html.slice(html.indexOf('aria-label="Stock view"'))
    expect(group.slice(0, group.indexOf('</div>')).match(/<button/g)).toHaveLength(4)
  })
})
