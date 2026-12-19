import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import PurchasingPage from './page'

const po = {
  id: 'po1', status: 'waiting_po', vendor_name: 'Anixter', po_number: 'PO-9001', fulfillment_method: 'pickup', staging_location: null,
  expected_date: '2026-12-01', item_count: 3, job: { id: 'j1', job_number: 1007, phase_no: null, title: 'Lobby cameras', customer_name: 'Acme' },
}
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey[0] === 'purchasing-queue' ? { data: [po], isLoading: false, isError: false }
      : queryKey[1] === 'next-visit-days' ? { data: new Map([['j1', '2026-12-01']]) } : { data: { po1: { orderedCents: 123456 } } },
}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

describe('PurchasingPage', () => {
  it('one h1 Purchasing, the status as a chip with an icon, the job link and the Total', () => {
    const html = renderToStaticMarkup(<PurchasingPage />)
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toMatch(/<h1[^>]*>Purchasing</)
    expect(html).toMatch(/bg-status-todo-50[^>]*><svg[^>]*>.*?<\/svg>Waiting for PO</)
    expect(html).toContain('href="/jobs/j1?tab=materials"')
    expect(html).toContain('$1,234.56')
  })
  it('tags a PO Late when it will not arrive before the job\'s next visit', () => {
    const html = renderToStaticMarkup(<PurchasingPage />)
    expect(html.match(/>Late</g)).toHaveLength(2)   // the phone row and the table row
  })
})
