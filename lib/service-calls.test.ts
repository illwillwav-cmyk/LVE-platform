import { describe, expect, it } from 'vitest'
import { callRefusal, serviceWarranty, type SiteDevice, type SiteInstallJob } from '@/lib/service-calls'

const today = '2026-12-01'
const cam = (o: Partial<SiteDevice> = {}): SiteDevice => ({
  id: 'd1', label: 'CAM-01', location: 'Lobby', device_type: 'camera', warranty_ends: null, installed_on: '2025-01-15',
  item_warranty_months: null, install_job_id: null, ...o,
})
const job = (o: Partial<SiteInstallJob> = {}): SiteInstallJob => ({
  id: 'j1', job_number: 1001, phase_no: null, status: 'complete', completed_at: '2025-06-01T17:00:00Z',
  warranty_start: '2025-06-01', warranty_months: 12, ...o,
})

describe('serviceWarranty', () => {
  it('ticks Warranty for a camera whose warranty ends next month', () =>
    expect(serviceWarranty(cam({ warranty_ends: '2027-01-01' }), [], today)).toEqual({ warranty: true, ends: '2027-01-01', jobId: null }))
  it('ticks it on the last day of the warranty, not the day after', () => {
    expect(serviceWarranty(cam({ warranty_ends: today }), [], today).warranty).toBe(true)
    expect(serviceWarranty(cam({ warranty_ends: '2026-11-30' }), [], today).warranty).toBe(false)
  })
  it('uses the item\'s months from the install day when the device has no date', () =>
    expect(serviceWarranty(cam({ item_warranty_months: 24 }), [], today)).toMatchObject({ warranty: true, ends: '2027-01-15' }))
  it('falls back to the site\'s last completed install job', () => {
    const jobs = [job({ id: 'j2', warranty_start: '2026-03-01', warranty_months: 12 }), job()]
    expect(serviceWarranty(null, jobs, today)).toEqual({ warranty: true, ends: '2027-03-01', jobId: 'j2' })
  })
  it('names the device\'s installing job over the last one at the site', () => {
    const jobs = [job({ id: 'j2', warranty_start: '2026-03-01' }), job({ id: 'j1' })]
    expect(serviceWarranty(cam({ install_job_id: 'j1' }), jobs, today)).toEqual({ warranty: false, ends: '2026-06-01', jobId: 'j1' })
  })
  it('takes the later of the device\'s and the job\'s ends', () =>
    expect(serviceWarranty(cam({ warranty_ends: '2026-12-20', install_job_id: 'j1' }), [job({ warranty_start: '2026-01-10' })], today).ends)
      .toBe('2027-01-10'))
  it('is not warranty with no dates at all, or an active install job only', () => {
    expect(serviceWarranty(null, [], today)).toEqual({ warranty: false, ends: null, jobId: null })
    expect(serviceWarranty(null, [job({ status: 'active', warranty_start: null, completed_at: null })], today)).toEqual({ warranty: false, ends: null, jobId: null })
  })
})

it('turns the database\'s refusals into plain words', () => {
  expect(callRefusal('that device is not at this site')).toBe('That device is not at this site. Pick the device again.')
  expect(callRefusal('Another call took that number just now. Try again.')).toBe('Another call took that number just now. Try again.')
  expect(callRefusal('something else')).toBe('Couldn’t take the call. Try again.')
})
