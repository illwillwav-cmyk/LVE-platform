import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PoSentForm } from './po-sent-dialog'
import { PoCard } from './purchasing-panel'

vi.mock('@tanstack/react-query', () => ({
  useMutation: () => ({ mutate: () => {}, isPending: false }),
  useQueryClient: () => ({ invalidateQueries: () => {} }),
}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const po = {
  id: 'po1', job_id: 'j1', status: 'waiting_po', vendor_name: 'Anixter', po_number: '', fulfillment_method: 'pickup', supplier_id: null,
  staging_location: '', expected_date: null, tracking_number: '', notes: '', receive_location_id: null, picked_up_at: null, picked_up_by: null,
  verified_on_site_at: null, verified_on_site_by: null, sent_on: null, sent_how: null, sent_by_name: '', carrier: '', pickup_location: '',
  pickup_ready_at: null, pickup_ref: '', created_at: '', updated_at: '', items: [],
} as unknown as Parameters<typeof PoCard>[0]['po']

describe('PoSentForm', () => {
  it('shows the pickup fields for a pickup, and Save is off with a blank PO #', () => {
    const html = renderToStaticMarkup(<PoSentForm po={{ ...po, sent_how: 'pickup' }} onSaved={() => {}} />)
    expect(html).toContain('Pickup location')
    expect(html).toContain('placeholder="Branch / will-call counter"')
    expect(html).toContain('type="datetime-local"')
    expect(html).not.toContain('Carrier')
    expect(html).not.toContain('Enter the QuickBooks PO number')   // not until they leave the field
    expect(html).toMatch(/<button type="submit"[^>]* disabled=""/)
  })
  it('shows the shipping fields for shipping', () => {
    const html = renderToStaticMarkup(<PoSentForm po={{ ...po, sent_how: 'shipping', po_number: 'QB-1' }} onSaved={() => {}} />)
    expect(html).toContain('Carrier')
    expect(html).toContain('Tracking #')
    expect(html).not.toContain('Pickup location')
    expect(html).not.toContain('Enter the QuickBooks PO number')
    expect(html).not.toMatch(/<button type="submit"[^>]* disabled=""/)
  })
})

const card = (p: Partial<typeof po>) => renderToStaticMarkup(
  <PoCard po={{ ...po, ...p }} jobId="j1" jobCode="J-1" siteAddress="" companyName="" vendorEmail="" readOnly={false} names={new Map()}
    locations={[]} poMoney={{ orderedCents: 0, committedCents: 0, receivedCents: 0, noCostLines: 0 } as never} costs={{}} />)
const radios = (html: string) => [...html.matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1] === 'true'])

describe('PoCard', () => {
  it('a Status group of plain steps, no Status select, the PO # field once', () => {
    const html = card({})
    expect(html).toContain('role="group" aria-label="Status"')
    expect(radios(html).map(([l]) => l)).toEqual(['Not sent', 'Sent', 'Arrived at shop', 'Ready for pickup', 'Picked up', 'On site'])
    expect(html).not.toMatch(/<select[^>]*>[^]*?Waiting for PO<\/option>/)
    expect(html.match(/>PO #<input/g)).toHaveLength(1)
    expect(html).toContain('>PO sent<')
    expect(html).toContain('aria-label="More actions for Anixter"')
  })
  it('site delivery offers Delivered to site; a legacy Ordered shows under Sent', () => {
    expect(radios(card({ fulfillment_method: 'site_delivery' })).map(([l]) => l)).toContain('Delivered to site')
    expect(radios(card({ status: 'ordered' })).find(([, on]) => on)?.[0]).toBe('Sent')
  })
  it('a status not on this fulfillment\'s steps presses none (the chip names it)', () =>
    expect(radios(card({ status: 'pushed_site', fulfillment_method: 'pickup' })).filter(([, on]) => on)).toEqual([]))
  it('the chip keeps PO Issued, and the sent summary shows once sent', () => {
    const html = card({ status: 'po_issued', po_number: 'QB-10482', sent_on: '2026-12-06', sent_how: 'pickup', pickup_location: 'Anixter Tempe' })
    expect(html).toContain('PO Issued')
    expect(html).toContain('PO QB-10482 sent Dec 6 · Pickup at Anixter Tempe')
    expect(html).toContain('>Edit sent details<')
    // once sent, PO #, Expected and Tracking are edited in the dialog only
    expect(html).not.toMatch(/>PO #<input|>Expected Date<input|>Tracking #<input/)
  })
})
