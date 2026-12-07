import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { MaterialPickupCard } from './material-pickup-card'

const po = {
  id: 'po1', status: 'po_issued', vendor_name: 'Anixter', po_number: 'QB-10482', fulfillment_method: 'pickup', staging_location: '',
  expected_date: null, notes: '', picked_up_at: null, verified_on_site_at: null, sent_on: '2026-12-06', sent_how: 'pickup', carrier: '',
  tracking_number: '', pickup_location: 'Anixter Tempe', pickup_ready_at: null, pickup_ref: '88123', items: [],
}
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: [po] }),
  useMutation: () => ({ mutate: () => {}, isPending: false }),
  useQueryClient: () => ({ invalidateQueries: () => {} }),
}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/components/view-as/context', () => ({ useReadOnly: () => ({ readOnly: false }) }))

it('the crew sees how the PO is coming, and no price', () => {
  const html = renderToStaticMarkup(<MaterialPickupCard jobId="j1" />)
  expect(html).toContain('PO QB-10482 sent Dec 6 · Pickup at Anixter Tempe, order #88123')
  expect(html).not.toContain('$')
})

it('a shipping PO says when it is expected once', () => {
  Object.assign(po, { sent_how: 'shipping', carrier: 'UPS', expected_date: '2026-12-09', pickup_location: '', pickup_ref: '' })
  const html = renderToStaticMarkup(<MaterialPickupCard jobId="j1" />)
  expect(html).toContain('Shipping UPS, expected Dec 9')
  expect(html).not.toContain('Expected: 2026-12-09')
})
