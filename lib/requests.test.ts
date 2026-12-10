import { describe, expect, it } from 'vitest'
import { REQUEST_STATUSES, bookingProblem, requestSite, requestTone, walkFromRequest, whoCalled, type RequestListRow } from './requests'

const req = (over: Partial<RequestListRow> = {}): RequestListRow => ({
  id: 'r1', request_number: 3, created_at: '', updated_at: '', created_by: null, customer_id: null, property_id: null,
  contact_name: 'Pat Caller', contact_phone: '602-555-0101', contact_email: '', site_address: '12 Main St, Mesa',
  what_for: 'Two gate cameras', source: 'call', notes: 'Gate code 1234. Call first.', estimator_id: 'u-est', status: 'new',
  walk_id: null, estimate_id: null, customer: null, property: null, estimator: null, walk: null, estimate: null, ...over,
})

describe('a request becomes a walk', () => {
  it('carries who, where and the notes, and books it in Arizona time', () => {
    const w = walkFromRequest(req(), { day: '2026-12-03', start: '09:00', end: '10:30' })
    expect(w).toMatchObject({
      title: 'Two gate cameras', customer_id: null, property_id: null, customer_name: 'Pat Caller', site_address: '12 Main St, Mesa',
      site_contact: 'Pat Caller 602-555-0101', scope_notes: 'Gate code 1234. Call first.',
      visit_starts_at: '2026-12-03T16:00:00.000Z', visit_ends_at: '2026-12-03T17:30:00.000Z',
    })
    expect(w).not.toHaveProperty('visit_assignee_id')   // who walks it goes on job_walk_assignees (startWalk)
  })
  it('a known customer and site win over the typed ones; no booking leaves the schedule alone', () => {
    const r = req({ customer_id: 'c1', property_id: 'p1', customer: { name: 'Acme', company_name: 'Acme HOA', phone: '480', email: '' },
      property: { street1: '1 Gate Rd', street2: '', city: 'Gilbert' } })
    const w = walkFromRequest(r, null)
    expect(w).toMatchObject({ customer_id: 'c1', property_id: 'p1', customer_name: 'Acme HOA', site_address: '1 Gate Rd, Gilbert' })
    expect(w).not.toHaveProperty('visit_starts_at')
    expect(whoCalled(r)).toBe('Acme HOA')
    expect(requestSite(r)).toBe('1 Gate Rd, Gilbert')
  })
  it('refuses a booking that ends before it starts', () => {
    expect(bookingProblem({ day: '2026-12-03', start: '10:00', end: '09:00' })).toBe('The end must be after the start.')
    expect(bookingProblem({ day: '', start: '10:00', end: '11:00' })).toBe('Pick a day.')
    expect(bookingProblem({ day: '2026-12-03', start: '10:00', end: '11:00' })).toBeNull()
  })
})

describe('requestTone', () => {
  it('requestTone covers REQUEST_STATUSES', () => {
    expect(Object.fromEntries(REQUEST_STATUSES.map((s) => [s.value, requestTone(s.value)]))).toEqual({
      new: 'scheduled', walk_scheduled: 'review', estimating: 'prog', won: 'done', lost: 'todo',
    })
    expect(requestTone('mystery')).toBe('todo')
  })
})
