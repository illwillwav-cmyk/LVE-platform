import { describe, expect, it } from 'vitest'
import { estimateFlow, jobFlow, serviceFlow, walkFlow } from '@/lib/flow'

describe('walkFlow', () => {
  it('shows Walk current and Convert to estimate when not converted and canConvert is true', () => {
    const flow = walkFlow({ converted_estimate_id: null, customer_id: 'c1' }, true)
    expect(flow.steps.map((s) => [s.step, s.state])).toEqual([
      ['walk', 'current'],
      ['estimate', 'upcoming'],
      ['job', 'upcoming'],
      ['invoice', 'upcoming'],
    ])
    expect(flow.next).toEqual({ label: 'Convert to estimate', action: 'convert' })
  })

  it('hides Convert button when canConvert is false', () => {
    const flow = walkFlow({ converted_estimate_id: null, customer_id: 'c1' }, false)
    expect(flow.next).toBeNull()
  })

  it('shows Walk done and Open estimate E-n when converted', () => {
    const flow = walkFlow({ converted_estimate_id: 'est-1', customer_id: 'c1', estimateNumber: 1006 }, true)
    expect(flow.steps[0].state).toBe('done')
    expect(flow.steps[1]).toMatchObject({ step: 'estimate', state: 'current', href: '/estimates/est-1' })
    expect(flow.next).toEqual({ label: 'Open estimate E-1006', href: '/estimates/est-1' })
  })
})

describe('estimateFlow', () => {
  it('returns null for a template estimate', () => {
    expect(
      estimateFlow(
        { id: 't1', status: 'draft', is_template: true, parent_estimate_id: null, estimate_number: null, jobber_quote_url: null },
        null,
        null,
      ),
    ).toBeNull()
  })

  it('marks Walk as skipped ("No walk") when there is no walk, and shows Send proposal for draft', () => {
    const flow = estimateFlow(
      { id: 'e1', status: 'draft', is_template: false, parent_estimate_id: null, estimate_number: 1001, jobber_quote_url: null },
      null,
      null,
    )!
    expect(flow.steps[0]).toMatchObject({ step: 'walk', state: 'skipped', label: 'No walk', href: null })
    expect(flow.steps[1]).toMatchObject({ step: 'estimate', state: 'current' })
    expect(flow.steps[3]).toMatchObject({ step: 'invoice', state: 'upcoming', label: 'In Jobber', href: null })
    expect(flow.next).toEqual({ label: 'Send proposal', action: 'send', reason: 'The customer hasn’t been sent this yet.' })
  })

  it('marks Walk as done with link when created from a walk, and shows Follow up (Accept beside it) for sent/viewed', () => {
    for (const status of ['sent', 'viewed'] as const) {
      const flow = estimateFlow(
        { id: 'e2', status, is_template: false, parent_estimate_id: null, estimate_number: 1002, jobber_quote_url: 'https://secure.getjobber.com/quotes/906' },
        { id: 'w1' },
        null,
      )!
      expect(flow.steps[0]).toMatchObject({ step: 'walk', state: 'done', href: '/walks/w1' })
      expect(flow.steps[3]).toMatchObject({ step: 'invoice', label: 'In Jobber', href: 'https://secure.getjobber.com/quotes/906' })
      expect(flow.next).toMatchObject({ label: 'Follow up with customer', action: 'follow_up' })
      expect(flow.also).toEqual({ label: 'Accept and create job', action: 'accept' })
    }
  })

  it('shows Open job J-n for an accepted estimate with a job', () => {
    const flow = estimateFlow(
      { id: 'e3', status: 'accepted', is_template: false, parent_estimate_id: null, estimate_number: 1003, jobber_quote_url: null },
      null,
      { id: 'j1', job_number: 1001, phase_no: null },
    )!
    expect(flow.steps[1].state).toBe('done')
    expect(flow.steps[2]).toMatchObject({ step: 'job', state: 'current', href: '/jobs/j1' })
    expect(flow.next).toMatchObject({ label: 'Open job J-1001', href: '/jobs/j1' })
  })

  it('shows Revise for declined or expired estimates', () => {
    for (const status of ['declined', 'expired'] as const) {
      const flow = estimateFlow(
        { id: 'e4', status, is_template: false, parent_estimate_id: null, estimate_number: 1004, jobber_quote_url: null },
        null,
        null,
      )!
      expect(flow.next).toMatchObject({ label: 'Revise', action: 'revise' })
    }
  })

  it('shows Open project for a phase estimate (not Send)', () => {
    const flow = estimateFlow(
      { id: 'e5', status: 'draft', is_template: false, parent_estimate_id: 'proj-1', estimate_number: 1005, jobber_quote_url: null },
      null,
      null,
    )!
    expect(flow.next).toMatchObject({ label: 'Open project', href: '/estimates/proj-1' })
  })
})

describe('estimateFlow for a change order', () => {
  const co = (status: 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined' | 'expired') => estimateFlow(
    { id: 'co1', status, is_template: false, parent_estimate_id: null, estimate_number: 1015, jobber_quote_url: null,
      change_order_job_id: 'j1', change_order_no: 2 },
    null,
    { id: 'j1', job_number: 1003, phase_no: null },
  )!
  it('links the job step to its job from the start', () => {
    expect(co('draft').steps[2]).toMatchObject({ step: 'job', href: '/jobs/j1', label: 'J-1003' })
    expect(co('draft').steps[1]).toMatchObject({ step: 'estimate', state: 'current' })
  })
  it('Draft: Send proposal', () => expect(co('draft').next).toMatchObject({ label: 'Send proposal', action: 'send' }))
  it('Sent or viewed: Follow up, with Approve change order beside it', () => {
    expect(co('sent').next).toMatchObject({ label: 'Follow up with customer', action: 'follow_up' })
    expect(co('viewed').also).toEqual({ label: 'Approve change order', action: 'approve' })
  })
  it('Accepted: Open job', () => {
    expect(co('accepted').next).toMatchObject({ label: 'Open job J-1003', href: '/jobs/j1' })
    expect(co('accepted').steps[1]).toMatchObject({ step: 'estimate', state: 'done' })
  })
  it('Declined or expired: Revise', () => {
    expect(co('declined').next).toMatchObject({ label: 'Revise', action: 'revise' })
    expect(co('expired').next).toMatchObject({ label: 'Revise', action: 'revise' })
  })
})

describe('jobFlow', () => {
  it('shows See problems (n) for an active job with open problems', () => {
    const flow = jobFlow(
      { status: 'active', estimate_id: 'e1', job_number: 1001 },
      { id: 'w1' },
      { estimate_number: 1002, jobber_quote_url: null },
      2,
    )
    expect(flow.steps.map((s) => [s.step, s.state])).toEqual([
      ['walk', 'done'],
      ['estimate', 'done'],
      ['job', 'current'],
      ['invoice', 'upcoming'],
    ])
    expect(flow.steps[0].href).toBe('/walks/w1')
    expect(flow.steps[1].href).toBe('/estimates/e1')
    expect(flow.next).toEqual({ label: 'See problems (2)', href: '/roadblocks?kind=problem', reason: '2 open problems are holding up the crew.' })
  })

  it('shows Invoice in Jobber for a complete job', () => {
    const flow = jobFlow(
      { status: 'complete', estimate_id: 'e1', job_number: 1001 },
      null,
      { estimate_number: 1002, jobber_quote_url: 'https://secure.getjobber.com/quotes/906' },
      0,
    )
    expect(flow.steps[0]).toMatchObject({ step: 'walk', state: 'skipped', label: 'No walk' })
    expect(flow.steps[2].state).toBe('done')
    expect(flow.steps[3]).toMatchObject({ step: 'invoice', state: 'current', label: 'In Jobber', href: 'https://secure.getjobber.com/quotes/906' })
    expect(flow.next).toEqual({ label: 'Invoice in Jobber', href: 'https://secure.getjobber.com/quotes/906', reason: 'Closed out. Ready to invoice.' })
  })

  it('skips the walk and estimate steps for a job with no estimate', () => {
    const flow = jobFlow({ id: 'j1', status: 'active', estimate_id: null, job_number: 2298 }, null, null, 1)
    expect(flow.steps.map((s) => [s.step, s.state, s.label, s.href])).toEqual([
      ['walk', 'skipped', 'No walk', null],
      ['estimate', 'skipped', 'No estimate', null],
      ['job', 'current', 'J-2298', null],
      ['invoice', 'upcoming', 'In Jobber', null],
    ])
    expect(flow.next).toEqual({ label: 'See problems (1)', href: '/jobs/j1?tab=roadblocks', reason: '1 open problem is holding up the crew.' })
  })

  it('an active job with no open problems: Close out job opens the Closeout tab', () => {
    const flow = jobFlow({ id: 'j1', status: 'active', estimate_id: null, job_number: 2298 }, null, null, 0, { hasVisit: true, hasCrew: true, unordered: 0 })
    expect(flow.next).toMatchObject({ label: 'Close out job', href: '/jobs/j1?tab=closeout' })
  })

  it('a job just accepted: Schedule first visit, then Assign crew, then Close out', () => {
    const job = { id: 'j1', status: 'active' as const, estimate_id: 'e1', job_number: 2298 }
    expect(jobFlow(job, null, null, 0, { hasVisit: false, hasCrew: false }).next)
      .toMatchObject({ label: 'Schedule first visit', href: '/jobs/j1?tab=plan&visit=new' })
    expect(jobFlow(job, null, null, 0, { hasVisit: true, hasCrew: false }).next).toMatchObject({ label: 'Assign crew', href: '/jobs/j1?tab=tasks' })
    expect(jobFlow(job, null, null, 0, { hasVisit: true, hasCrew: true }).next).toMatchObject({ label: 'Close out job', href: '/jobs/j1?tab=closeout' })
    expect(jobFlow(job, null, null, 2, { hasVisit: false, hasCrew: false }).next?.label).toBe('See problems (2)')   // problems still come first
    expect(jobFlow({ ...job, status: 'complete' }, null, null, 0, { hasVisit: false, hasCrew: false }).next?.label).toBe('Invoice in Jobber')
  })

  it('a completed install job offers New service call for its customer and site', () => {
    const job = { id: 'j1', estimate_id: 'e1', job_number: 2298, customer_id: 'c1', property_id: 'p1' }
    expect(jobFlow({ ...job, status: 'complete' }, null, null, 0).also)
      .toEqual({ label: 'New service call', href: '/service?new=call&customer=c1&site=p1' })
    expect(jobFlow({ ...job, status: 'active' }, null, null, 0).also).toBeUndefined()
  })
})

// Every state of the life cycle → the one next action and why it is next.
describe('the next-step chain', () => {
  const est = (status: 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined' | 'expired', signedBy: string | null = null,
    job: { id: string; job_number: number; phase_no: number | null } | null = null) =>
    estimateFlow({ id: 'e1', status, is_template: false, parent_estimate_id: null, estimate_number: 1001, jobber_quote_url: null },
      null, job, signedBy)!.next
  it('estimate: Draft → Send proposal → Follow up → Signed: Accept → Open job', () => {
    expect([
      est('draft'), est('sent'), est('viewed'), est('sent', 'Pat Lee'), est('viewed', 'Pat Lee'),
      est('accepted', 'Pat Lee', { id: 'j1', job_number: 1001, phase_no: null }), est('declined'), est('expired'),
    ]).toEqual([
      { label: 'Send proposal', action: 'send', reason: 'The customer hasn’t been sent this yet.' },
      { label: 'Follow up with customer', action: 'follow_up', reason: 'Sent. The customer hasn’t opened it yet.' },
      { label: 'Follow up with customer', action: 'follow_up', reason: 'The customer opened the proposal but hasn’t signed it.' },
      { label: 'Accept and create job', action: 'accept', reason: 'Signed by Pat Lee. Accept it to create the job.' },
      { label: 'Accept and create job', action: 'accept', reason: 'Signed by Pat Lee. Accept it to create the job.' },
      { label: 'Open job J-1001', href: '/jobs/j1', reason: 'Accepted. The work goes on in the job.' },
      { label: 'Revise', action: 'revise', reason: 'The customer declined it.' },
      { label: 'Revise', action: 'revise', reason: 'The proposal expired.' },
    ])
    // signed: one button, no Accept beside it
    expect(estimateFlow({ id: 'e1', status: 'sent', is_template: false, parent_estimate_id: null, estimate_number: 1001, jobber_quote_url: null },
      null, null, 'Pat Lee')!.also).toBeUndefined()
  })
  it('a signed change order: Approve change order', () => {
    expect(estimateFlow({ id: 'co', status: 'viewed', is_template: false, parent_estimate_id: null, estimate_number: 1015, jobber_quote_url: null,
      change_order_job_id: 'j1', change_order_no: 2 }, null, { id: 'j1', job_number: 1003, phase_no: null }, 'Pat Lee')!.next)
      .toEqual({ label: 'Approve change order', action: 'approve', reason: 'Signed by Pat Lee. Approve it to add it to the job.' })
  })

  const job = { id: 'j1', status: 'active' as const, estimate_id: 'e1', job_number: 1001 }
  const next = (plan: { hasVisit: boolean; hasCrew: boolean; hasCheckin?: boolean; unordered?: number } | null, problems = 0,
    status: 'active' | 'complete' | 'cancelled' = 'active', setup_hidden: string[] = []) =>
    jobFlow({ ...job, status, setup_hidden }, null, null, problems, plan).next
  it('job: Order material → Schedule first visit → Assign crew → in progress: Close out → Invoice', () => {
    expect([
      next({ hasVisit: false, hasCrew: false, unordered: 3 }),
      next({ hasVisit: true, hasCrew: true, unordered: 1 }),   // a visit booked: ordering still nags until it's all ordered
      next({ hasVisit: false, hasCrew: false, unordered: 0 }),
      next({ hasVisit: true, hasCrew: false, unordered: 0 }),
      next({ hasVisit: true, hasCrew: true, unordered: 0 }),
      next(null),   // unknown (loading, or a failed read): no step is guessed, never Close out
      next({ hasVisit: true, hasCrew: true }, 0, 'complete'),
      next({ hasVisit: false, hasCrew: false, unordered: 3 }, 2),   // problems first
    ]).toEqual([
      { label: 'Order material', href: '/jobs/j1?tab=materials', reason: '3 items not ordered.' },
      { label: 'Order material', href: '/jobs/j1?tab=materials', reason: '1 item not ordered.' },
      { label: 'Schedule first visit', href: '/jobs/j1?tab=plan&visit=new', reason: 'Nothing is on the schedule yet.' },
      { label: 'Assign crew', href: '/jobs/j1?tab=tasks', reason: 'No one is on this job yet.' },
      { label: 'Close out job', href: '/jobs/j1?tab=closeout', reason: 'In progress. Close it out when the work is done.' },
      null,
      { label: 'Invoice in Jobber', href: 'https://secure.getjobber.com/quotes', reason: 'Closed out. Ready to invoice.' },
      { label: 'See problems (2)', href: '/jobs/j1?tab=roadblocks', reason: '2 open problems are holding up the crew.' },
    ])
    expect(next({ hasVisit: false, hasCrew: false }, 0, 'cancelled')).toBeNull()
  })

  const call = (status: 'active' | 'complete' | 'cancelled', billing: string, hasVisit: boolean | null) =>
    serviceFlow({ id: 's1', status, service_billing: billing }, hasVisit)
  it('service call: Schedule → Complete → To invoice, with no walk or estimate steps', () => {
    expect(call('active', 'to_invoice', false)).toEqual({ steps: [],
      next: { label: 'Schedule visit', href: '/jobs/s1?tab=plan&visit=new', reason: 'This call has no visit on the schedule yet.' } })
    expect(call('active', 'warranty', true).next)
      .toEqual({ label: 'Complete call', action: 'complete', reason: 'A visit is on the schedule. Complete the call when the work is done.' })
    expect(call('complete', 'to_invoice', true).next)
      .toEqual({ label: 'Mark invoiced', action: 'invoiced', reason: 'Done and billable. Mark it invoiced once it is billed.' })
    for (const b of ['warranty', 'covered', 'no_charge', 'invoiced']) expect(call('complete', b, true).next).toBeNull()
    expect(call('active', 'to_invoice', null).next).toBeNull()
    expect(call('cancelled', 'to_invoice', false).next).toBeNull()
  })
})

describe('Order material and Schedule first visit never trap a job', () => {
  const job = { id: 'j1', status: 'active' as const, estimate_id: 'e1', job_number: 1001 }
  const next = (plan: { hasVisit: boolean; hasCrew: boolean; hasCheckin?: boolean; unordered?: number }, setup_hidden: string[] = []) =>
    jobFlow({ ...job, setup_hidden }, null, null, 0, plan).next?.label
  it('a check-in skips First visit, but Material stays until ordered or Not needed', () => {
    expect(next({ hasVisit: false, hasCheckin: true, hasCrew: true, unordered: 12 })).toBe('Order material')
    expect(next({ hasVisit: false, hasCheckin: true, hasCrew: false, unordered: 0 })).toBe('Assign crew')
    expect(next({ hasVisit: false, hasCheckin: true, hasCrew: true, unordered: 12 }, ['material'])).toBe('Close out job')
  })
  it('a visit booked still leaves Order material', () => {
    expect(next({ hasVisit: true, hasCrew: true, unordered: 12 })).toBe('Order material')
  })
  it('the office marked a step Not needed for this job', () => {
    expect(next({ hasVisit: false, hasCrew: false, unordered: 12 }, ['material'])).toBe('Schedule first visit')
    expect(next({ hasVisit: false, hasCrew: false, unordered: 12 }, ['material', 'visit'])).toBe('Assign crew')
    expect(next({ hasVisit: false, hasCrew: false, unordered: 0 }, ['visit'])).toBe('Assign crew')
  })
  it('a hidden setup list (Hide this list, or an old job) never nags Order material or First visit', () => {
    expect(next({ hasVisit: true, hasCrew: true, unordered: 3 }, ['all'])).toBe('Close out job')
    expect(next({ hasVisit: false, hasCrew: false, unordered: 3 }, ['all'])).toBe('Assign crew')
  })
  it('no POs ever and nothing unordered: not Order material', () => {
    expect(next({ hasVisit: false, hasCrew: false, unordered: 0 })).toBe('Schedule first visit')
  })
})
