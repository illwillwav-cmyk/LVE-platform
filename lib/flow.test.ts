import { describe, expect, it } from 'vitest'
import { estimateFlow, jobFlow, walkFlow } from '@/lib/flow'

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
    expect(flow.next).toEqual({ label: 'Send proposal', action: 'send' })
  })

  it('marks Walk as done with link when created from a walk, and shows Accept and create job for sent/viewed', () => {
    for (const status of ['sent', 'viewed'] as const) {
      const flow = estimateFlow(
        { id: 'e2', status, is_template: false, parent_estimate_id: null, estimate_number: 1002, jobber_quote_url: 'https://secure.getjobber.com/quotes/906' },
        { id: 'w1' },
        null,
      )!
      expect(flow.steps[0]).toMatchObject({ step: 'walk', state: 'done', href: '/walks/w1' })
      expect(flow.steps[3]).toMatchObject({ step: 'invoice', label: 'In Jobber', href: 'https://secure.getjobber.com/quotes/906' })
      expect(flow.next).toEqual({ label: 'Accept and create job', action: 'accept' })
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
    expect(flow.next).toEqual({ label: 'Open job J-1001', href: '/jobs/j1' })
  })

  it('shows Revise for declined or expired estimates', () => {
    for (const status of ['declined', 'expired'] as const) {
      const flow = estimateFlow(
        { id: 'e4', status, is_template: false, parent_estimate_id: null, estimate_number: 1004, jobber_quote_url: null },
        null,
        null,
      )!
      expect(flow.next).toEqual({ label: 'Revise', action: 'revise' })
    }
  })

  it('shows Open project for a phase estimate (not Send)', () => {
    const flow = estimateFlow(
      { id: 'e5', status: 'draft', is_template: false, parent_estimate_id: 'proj-1', estimate_number: 1005, jobber_quote_url: null },
      null,
      null,
    )!
    expect(flow.next).toEqual({ label: 'Open project', href: '/estimates/proj-1' })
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
  it('Draft: Send proposal', () => expect(co('draft').next).toEqual({ label: 'Send proposal', action: 'send' }))
  it('Sent or viewed: Approve change order', () => {
    expect(co('sent').next).toEqual({ label: 'Approve change order', action: 'approve' })
    expect(co('viewed').next).toEqual({ label: 'Approve change order', action: 'approve' })
  })
  it('Accepted: Open job', () => {
    expect(co('accepted').next).toEqual({ label: 'Open job J-1003', href: '/jobs/j1' })
    expect(co('accepted').steps[1]).toMatchObject({ step: 'estimate', state: 'done' })
  })
  it('Declined or expired: Revise', () => {
    expect(co('declined').next).toEqual({ label: 'Revise', action: 'revise' })
    expect(co('expired').next).toEqual({ label: 'Revise', action: 'revise' })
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
    expect(flow.next).toEqual({ label: 'See problems (2)', href: '/roadblocks?kind=problem' })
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
    expect(flow.next).toEqual({ label: 'Invoice in Jobber', href: 'https://secure.getjobber.com/quotes/906' })
  })

  it('skips the walk and estimate steps for a job with no estimate', () => {
    const flow = jobFlow({ id: 'j1', status: 'active', estimate_id: null, job_number: 2298 }, null, null, 1)
    expect(flow.steps.map((s) => [s.step, s.state, s.label, s.href])).toEqual([
      ['walk', 'skipped', 'No walk', null],
      ['estimate', 'skipped', 'No estimate', null],
      ['job', 'current', 'J-2298', null],
      ['invoice', 'upcoming', 'In Jobber', null],
    ])
    expect(flow.next).toEqual({ label: 'See problems (1)', href: '/jobs/j1?tab=roadblocks' })
  })

  it('an active job with no open problems: Close out job opens the Closeout tab', () => {
    const flow = jobFlow({ id: 'j1', status: 'active', estimate_id: null, job_number: 2298 }, null, null, 0)
    expect(flow.next).toEqual({ label: 'Close out job', href: '/jobs/j1?tab=closeout' })
  })
})
