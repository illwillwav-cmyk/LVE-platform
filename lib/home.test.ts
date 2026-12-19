import { describe, expect, it } from 'vitest'
import {
  HOME_CAP,
  officeHomeRows,
  saveFollowUp,
  onSiteNow,
  openProblems,
  sentByWeek,
  snoozeDay,
  thisWeek,
  type OfficeHomeInput,
} from '@/lib/home'
import { jobCost, type JobBaselineRow } from '@/lib/job-costing'

const NOW = new Date('2026-11-27T17:00:00Z') // Fri Nov 27, 2026 10:00 AM America/Phoenix

function emptyInput(): OfficeHomeInput {
  return {
    problems: [],
    requests: [],
    reviewTasks: [],
    openEntries: [],
    estimates: [],
    proposals: [],
    profiles: [
      { id: 'u1', full_name: 'Dev Tech', role: 'tech' },
      { id: 'u2', full_name: 'Maria Ruiz', role: 'tech' },
    ],
    setupJobs: [],
    catalogLines: [],
    costJobs: [],
    costs: new Map(),
  }
}

// One bid section: 100 h at $50/h labour, $10,000 material, sells for $30,000. Bid cost $15,000.
const bid = (job_id: string): JobBaselineRow => ({
  id: `b-${job_id}`, job_id, section_id: `s-${job_id}`, section_name: 'Cameras', sort_order: 1, is_alternate: false,
  material_cost_cents: 1_000_000, labour_material_cost_cents: 0, labour_material_sell_cents: 0, labour_cost_cents: 500_000,
  labour_hours: 100, overhead_cents: 0, material_sell_cents: 0, labour_sell_cents: 0, sell_cents: 3_000_000, created_at: '2026-11-01T00:00:00Z', change_order_id: null,
})
const costOf = (job_id: string, hours: number, materialCents: number) =>
  jobCost([bid(job_id)], [{ job_id, section_id: `s-${job_id}`, hours }], { job_id, material_cost_cents: materialCents, uncosted_lines: 0 }, job_id)

describe('officeHomeRows', () => {
  it('produces one row for each of the six kinds with expected actions and labels', () => {
    const input = emptyInput()
    input.problems = [
      {
        id: 'p1',
        job_id: 'j1',
        kind: 'problem',
        status: 'open',
        reason: 'Ceiling tiles glued down',
        created_at: '2026-11-27T14:00:00Z',
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
    ]
    input.requests = [
      {
        id: 'r1',
        job_id: 'j1',
        status: 'requested',
        description: 'Cat6 plenum box',
        quantity: 2,
        unit: 'box',
        needed_by: '2026-11-28',
        created_at: '2026-11-27T15:00:00Z',
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
    ]
    input.reviewTasks = [
      {
        id: 't1',
        job_id: 'j1',
        title: 'Mount lobby cameras',
        status: 'review',
        created_at: '2026-11-27T13:00:00Z',
        assigneeIds: ['u1', 'u2'],
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
    ]
    input.openEntries = [
      {
        id: 'te1',
        job_id: 'j1',
        user_id: 'u1',
        started_at: '2026-11-26T15:00:00Z', // 26h ago -> stale
        ended_at: null,
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
    ]
    input.estimates = [
      {
        id: 'e1',
        estimate_number: 1006,
        title: 'Acme Retail',
        status: 'draft',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'v1',
        bid_due_date: '2026-11-30',
        value_cents: 100000,
        accepted_at: null,
        created_at: '2026-11-20T15:00:00Z',
      },
      {
        id: 'e2',
        estimate_number: 1007,
        title: 'Desert Clinic',
        status: 'sent',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'v2',
        bid_due_date: null,
        value_cents: 250000,
        accepted_at: null,
        created_at: '2026-11-18T15:00:00Z',
      },
    ]
    input.proposals = [
      { version_id: 'v2', sent_at: '2026-11-23T17:00:00Z' }, // 4 days ago
    ]

    const rows = officeHomeRows(input, NOW)
    expect(HOME_CAP).toBe(10)
    expect(rows.map((r) => r.kind)).toEqual(['problem', 'material', 'checkout', 'review', 'bid_due', 'follow_up'])
    expect(rows[0]).toMatchObject({ kind: 'problem', urgent: true, action: 'Open', label: 'J-1003 Sample Dental' })
    expect(rows[1]).toMatchObject({ kind: 'material', urgent: true, action: 'Mark ordered' })
    expect(rows[1].detail).toContain('Cat6 plenum box')
    expect(rows[1].detail).toContain('needed')
    expect(rows[2]).toMatchObject({ kind: 'checkout', urgent: true, action: 'Fix time', href: '/time?day=2026-11-26' })
    expect(rows[3]).toMatchObject({ kind: 'review', urgent: false, action: 'Review' })
    expect(rows[3].detail).toContain('Dev Tech')
    expect(rows[3].detail).toContain('Maria Ruiz')
    expect(rows[4]).toMatchObject({ kind: 'bid_due', urgent: false, action: 'Open estimate', label: 'E-1006 Acme Retail' })
    expect(rows[5]).toMatchObject({ kind: 'follow_up', urgent: false, action: 'Open estimate', label: 'E-1007 Desert Clinic' })
  })

  it('hides problem, material and review rows on cancelled or complete jobs', () => {
    const input = emptyInput()
    input.problems = [
      {
        id: 'p1',
        job_id: 'j-cancel',
        kind: 'problem',
        status: 'open',
        reason: 'Old blocker',
        created_at: '2026-11-27T12:00:00Z',
        job: { id: 'j-cancel', job_number: 1001, phase_no: null, title: 'Cancelled Job', status: 'cancelled' },
      },
    ]
    input.requests = [
      {
        id: 'r1',
        job_id: 'j-done',
        status: 'requested',
        description: 'Cable',
        quantity: 1,
        unit: 'ea',
        needed_by: null,
        created_at: '2026-11-27T12:00:00Z',
        job: { id: 'j-done', job_number: 1002, phase_no: null, title: 'Done Job', status: 'complete' },
      },
    ]
    input.reviewTasks = [
      {
        id: 't1',
        job_id: 'j-done',
        title: 'Finish rack',
        status: 'review',
        created_at: '2026-11-27T12:00:00Z',
        assigneeIds: ['u1'],
        job: { id: 'j-done', job_number: 1002, phase_no: null, title: 'Done Job', status: 'complete' },
      },
    ]
    expect(officeHomeRows(input, NOW)).toEqual([])
  })

  it('ignores templates and phase estimates for bid_due and follow_up', () => {
    const input = emptyInput()
    input.estimates = [
      {
        id: 'tpl',
        estimate_number: null,
        title: 'Camera Template',
        status: 'draft',
        is_template: true,
        parent_estimate_id: null,
        current_version_id: 'vt',
        bid_due_date: '2026-11-26',
        value_cents: 50000,
        accepted_at: null,
        created_at: '2026-11-01T00:00:00Z',
      },
      {
        id: 'phase1',
        estimate_number: 1010,
        title: 'Phase 1',
        status: 'draft',
        is_template: false,
        parent_estimate_id: 'proj-1',
        current_version_id: 'vp1',
        bid_due_date: '2026-11-26',
        value_cents: 50000,
        accepted_at: null,
        created_at: '2026-11-01T00:00:00Z',
      },
      {
        id: 'phase2',
        estimate_number: 1011,
        title: 'Phase 2',
        status: 'sent',
        is_template: false,
        parent_estimate_id: 'proj-1',
        current_version_id: 'vp2',
        bid_due_date: null,
        value_cents: 50000,
        accepted_at: null,
        created_at: '2026-11-01T00:00:00Z',
      },
    ]
    input.proposals = [{ version_id: 'vp2', sent_at: '2026-11-20T00:00:00Z' }]
    expect(officeHomeRows(input, NOW)).toEqual([])
  })

  it('excludes bids due in 8 days and marks bids due yesterday as urgent', () => {
    const input = emptyInput()
    input.estimates = [
      {
        id: 'e-far',
        estimate_number: 1020,
        title: 'Far Out',
        status: 'draft',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'vf',
        bid_due_date: '2026-12-05', // 8 days after Nov 27
        value_cents: 10000,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-late',
        estimate_number: 1021,
        title: 'Overdue Bid',
        status: 'draft',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'vl',
        bid_due_date: '2026-11-26', // yesterday
        value_cents: 10000,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
    ]
    const rows = officeHomeRows(input, NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'e-late', kind: 'bid_due', urgent: true })
  })

  it('requires proposals to be sent at least 3 days ago for follow_up', () => {
    const input = emptyInput()
    input.estimates = [
      {
        id: 'e-2d',
        estimate_number: 1030,
        title: 'Recent',
        status: 'sent',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'v2d',
        bid_due_date: null,
        value_cents: 10000,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-3d',
        estimate_number: 1031,
        title: 'Ready Follow Up',
        status: 'viewed',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'v3d',
        bid_due_date: null,
        value_cents: 10000,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
    ]
    input.proposals = [
      { version_id: 'v2d', sent_at: '2026-11-25T17:00:00Z' }, // 2 days ago
      { version_id: 'v3d', sent_at: '2026-11-24T17:00:00Z' }, // exactly 3 days ago
    ]
    const rows = officeHomeRows(input, NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'e-3d', kind: 'follow_up', urgent: false })
  })

  it('sorts urgent first, then by kind order, then oldest first', () => {
    const input = emptyInput()
    input.problems = [
      {
        id: 'p-new',
        job_id: 'j1',
        kind: 'problem',
        status: 'open',
        reason: 'Newer',
        created_at: '2026-11-27T16:00:00Z',
        job: { id: 'j1', job_number: 1001, phase_no: null, title: 'Job A', status: 'active' },
      },
      {
        id: 'p-old',
        job_id: 'j1',
        kind: 'problem',
        status: 'open',
        reason: 'Older',
        created_at: '2026-11-27T12:00:00Z',
        job: { id: 'j1', job_number: 1001, phase_no: null, title: 'Job A', status: 'active' },
      },
    ]
    input.estimates = [
      {
        id: 'bid-urgent',
        estimate_number: 1040,
        title: 'Late',
        status: 'draft',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'vb1',
        bid_due_date: '2026-11-25',
        value_cents: 1000,
        accepted_at: null,
        created_at: '2026-11-10T00:00:00Z',
      },
      {
        id: 'bid-soon',
        estimate_number: 1041,
        title: 'Soon',
        status: 'draft',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: 'vb2',
        bid_due_date: '2026-11-29',
        value_cents: 1000,
        accepted_at: null,
        created_at: '2026-11-10T00:00:00Z',
      },
    ]
    const rows = officeHomeRows(input, NOW)
    expect(rows.map((r) => r.id)).toEqual(['p-old', 'p-new', 'bid-urgent', 'bid-soon'])
  })
})

describe('service call rows', () => {
  const call = (id: string, o: Partial<NonNullable<OfficeHomeInput['serviceJobs']>[number]> = {}) => ({
    id, job_number: 1100, phase_no: null, title: 'Camera 4 offline', status: 'active' as const, created_at: '2026-11-26T15:00:00Z',
    completed_at: null, customer_name: 'Sample Dental', service_billing: 'to_invoice', visitStatuses: [] as string[], ...o,
  })
  const rows = (...jobs: ReturnType<typeof call>[]) => officeHomeRows({ ...emptyInput(), serviceJobs: jobs }, NOW)

  it('an open call with no live visit is Call to schedule, opening the visit dialog', () => {
    expect(rows(call('a'), call('b', { visitStatuses: ['cancelled'] })).map((r) => [r.kind, r.id, r.action, r.href, r.urgent])).toEqual([
      ['service_call', 'a', 'Schedule visit', '/jobs/a?tab=plan&visit=new', false],
      ['service_call', 'b', 'Schedule visit', '/jobs/b?tab=plan&visit=new', false],
    ])
    expect(rows(call('a'))[0]).toMatchObject({ label: 'J-1100 Sample Dental', detail: 'Camera 4 offline' })
  })
  it('a scheduled call makes no row', () => expect(rows(call('a', { visitStatuses: ['cancelled', 'scheduled'] }))).toEqual([]))
  it('a complete call still To invoice shows; Warranty, No charge and Invoiced never do', () => {
    const done = { status: 'complete' as const, completed_at: '2026-11-27T16:00:00Z', visitStatuses: ['scheduled'] }
    expect(rows(call('a', done), call('w', { ...done, service_billing: 'warranty' }), call('n', { ...done, service_billing: 'no_charge' }),
      call('i', { ...done, service_billing: 'invoiced' })).map((r) => [r.kind, r.id, r.action])).toEqual([['to_invoice', 'a', 'Mark invoiced']])
  })
  it('a call whose visits are all over is Visited, complete the call, with its billing', () => {
    const past = { starts_at: '2026-11-26T16:00:00Z', ends_at: '2026-11-26T18:00:00Z', status: 'completed' }
    const later = { starts_at: '2026-11-30T16:00:00Z', ends_at: '2026-11-30T18:00:00Z', status: 'scheduled' }
    const r = rows(call('v', { visitStatuses: ['scheduled'], visits: [past] }), call('w', { visitStatuses: ['scheduled', 'scheduled'], visits: [past, later] }),
      call('x', { visitStatuses: ['scheduled'], visits: [past], service_billing: 'warranty' }))
    expect(r.map((x) => [x.kind, x.id])).toEqual([['visited', 'v'], ['visited', 'x']])
    expect(r[0]).toEqual({ kind: 'visited', id: 'v', urgent: false, label: 'J-1100 Sample Dental', detail: 'Camera 4 offline · Visited Nov 26 · bills as To invoice',
      at: '2026-11-26T16:00:00Z', href: '/jobs/v', action: 'Complete call' })
    expect(r[1].detail).toBe('Camera 4 offline · Visited Nov 26 · bills as Warranty')
  })
  it('a call whose only visit is past with no check-in still asks to be completed, saying nobody checked in', () => {
    const missed = { starts_at: '2026-11-26T16:00:00Z', ends_at: '2026-11-26T18:00:00Z', status: 'scheduled' }
    const r = rows(call('m', { visitStatuses: ['scheduled'], visits: [missed] }))
    expect(r.map((x) => [x.kind, x.id])).toEqual([['visited', 'm']])
    expect(r[0].detail).toContain('Visit Nov 26, no check-in')
  })
  it('Call to schedule sorts after setup and To invoice last', () =>
    expect(rows(call('t', { status: 'complete', completed_at: '2026-11-27T16:00:00Z' }), call('s')).map((r) => r.kind)).toEqual(['service_call', 'to_invoice']))
})

describe('thisWeek & onSiteNow', () => {
  it('sums open bids and won-this-week starting Monday in America/Phoenix', () => {
    // NOW = Fri Nov 27, 2026 (Phoenix). Monday of this week = 2026-11-23. Sunday before = 2026-11-22.
    const estimates: OfficeHomeInput['estimates'] = [
      {
        id: 'open-sent',
        estimate_number: 1001,
        title: 'Sent',
        status: 'sent',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: null,
        bid_due_date: null,
        value_cents: 300000,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'open-viewed-phase',
        estimate_number: 1002,
        title: 'Phase counts, as on the Estimates tiles',
        status: 'viewed',
        is_template: false,
        parent_estimate_id: 'parent-1',
        current_version_id: null,
        bid_due_date: null,
        value_cents: 999999,
        accepted_at: null,
        created_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'won-sunday',
        estimate_number: 1003,
        title: 'Won Sunday (last week)',
        status: 'accepted',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: null,
        bid_due_date: null,
        value_cents: 500000,
        accepted_at: '2026-11-23T06:30:00Z', // 11:30 PM Sunday Nov 22 Phoenix!
        created_at: '2026-11-15T00:00:00Z',
      },
      {
        id: 'won-monday',
        estimate_number: 1004,
        title: 'Won Monday (this week)',
        status: 'accepted',
        is_template: false,
        parent_estimate_id: null,
        current_version_id: null,
        bid_due_date: null,
        value_cents: 1240000,
        accepted_at: '2026-11-23T15:00:00Z', // 8:00 AM Monday Nov 23 Phoenix!
        created_at: '2026-11-15T00:00:00Z',
      },
    ]
    estimates.push({ id: 'proj', estimate_number: 1005, title: 'Project heading', status: 'sent', is_template: false, is_project: true,
      parent_estimate_id: null, current_version_id: null, bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-20T00:00:00Z' })
    expect(thisWeek(estimates, NOW)).toEqual({
      openBidsCents: 1299999,
      wonThisWeekCents: 1240000,
    })
  })

  it('lists non-stale open entries in onSiteNow', () => {
    const input = emptyInput()
    input.openEntries = [
      {
        id: 'e-live',
        job_id: 'j1',
        user_id: 'u1',
        started_at: '2026-11-27T14:42:00Z', // 7:42 AM Phoenix
        ended_at: null,
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
      {
        id: 'e-stale',
        job_id: 'j1',
        user_id: 'u2',
        started_at: '2026-11-25T14:00:00Z', // stale (>16h)
        ended_at: null,
        job: { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' },
      },
    ]
    const list = onSiteNow(input.openEntries, input.profiles, NOW)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ userId: 'u1', name: 'Dev Tech', initials: 'DT', jobId: 'j1', job: 'Sample Dental', blocked: false })
    expect(list[0].since).toMatch(/7:42/)
  })

  it('a proposal signed on its link is Signed, ready to accept (first of the non-urgent rows), never also Follow up', () => {
    const base = { estimate_number: 1007, title: 'Lobby', is_template: false, parent_estimate_id: null, bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z' }
    const input = emptyInput()
    input.estimates = [
      { ...base, id: 'e-sig', status: 'viewed', current_version_id: 'v2' },
      { ...base, id: 'e-old', estimate_number: 1008, status: 'sent', current_version_id: 'v3' },   // signed an older version: revised since
      { ...base, id: 'e-acc', estimate_number: 1009, status: 'accepted', current_version_id: 'v4' },
    ]
    input.proposals = [{ version_id: 'v2', sent_at: '2026-11-20T17:00:00Z' }]
    input.signatures = [
      { version_id: 'v2', signer_name: 'Pat Lee', signed_at: '2026-11-27T16:00:00Z' },
      { version_id: 'v1', signer_name: 'Old', signed_at: '2026-11-21T16:00:00Z' },
      { version_id: 'v4', signer_name: 'Done', signed_at: '2026-11-22T16:00:00Z' },
    ]
    input.catalogLines = [{ item_id: 'i1', version_id: 'v2', created_at: '2026-11-27T00:00:00Z' }]
    const rows = officeHomeRows(input, NOW)
    expect(rows[0]).toEqual({ kind: 'signed', id: 'e-sig', urgent: false, label: 'E-1007 Lobby', detail: 'signed by Pat Lee',
      at: '2026-11-27T16:00:00Z', href: '/estimates/e-sig?accept=1', action: 'Accept' })
    expect(rows.filter((r) => r.kind === 'signed')).toHaveLength(1)
    expect(rows.filter((r) => r.kind === 'follow_up')).toEqual([])
  })

  it('drops a project\'s follow-up once any of its phases is decided', () => {
    const base = { estimate_number: 1, title: 'P', is_template: false, bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z' }
    const input = emptyInput()
    input.estimates = [
      { ...base, id: 'proj', status: 'sent', is_project: true, parent_estimate_id: null, current_version_id: 'pv' },
      { ...base, id: 'ph1', status: 'accepted', parent_estimate_id: 'proj', current_version_id: 'v1' },
    ]
    input.proposals = [{ version_id: 'pv', sent_at: '2026-11-20T17:00:00Z' }]
    expect(officeHomeRows(input, NOW).filter((r) => r.kind === 'follow_up')).toEqual([])
    input.estimates[1] = { ...input.estimates[1], status: 'sent' }
    expect(officeHomeRows(input, NOW).map((r) => r.id)).toContain('proj')
  })

  it('shows a setup row for an active incomplete job, but not when hidden with all or complete', () => {
    const input = emptyInput()
    input.setupJobs = [
      {
        id: 'j-inc', job_number: 1010, phase_no: null, title: 'New Clinic', status: 'active',
        created_at: '2026-11-27T12:00:00Z',
        site_address: '100 Main St', site_contact: '', scope_of_work: '', setup_hidden: [],
        tasks: [{ title: 'General', status: 'todo', assigneeCount: 0 }],
        printCount: 0, unordered: 2, hasVisit: false,
      },
      {
        id: 'j-hid', job_number: 1011, phase_no: null, title: 'Old Job', status: 'active',
        created_at: '2026-11-26T12:00:00Z',
        site_address: '', site_contact: '', scope_of_work: '', setup_hidden: ['all'],
        tasks: [], printCount: 0, unordered: 0, hasVisit: false,
      },
      {
        id: 'j-done', job_number: 1012, phase_no: null, title: 'Ready Job', status: 'active',
        created_at: '2026-11-25T12:00:00Z',
        site_address: '200 Oak', site_contact: 'Pat', scope_of_work: 'Pull cable', setup_hidden: [],
        tasks: [{ title: 'Pull cable', status: 'todo', assigneeCount: 1 }], printCount: 1, unordered: 0, hasVisit: true,
      },
      {
        // in progress on release day (checked in, never scheduled, material from stock): not a new Set up job row
        id: 'j-going', job_number: 1013, phase_no: null, title: 'Running Job', status: 'active',
        created_at: '2026-11-24T12:00:00Z',
        site_address: '300 Elm', site_contact: 'Lee', scope_of_work: 'Pull cable', setup_hidden: [],
        tasks: [{ title: 'Pull cable', status: 'todo', assigneeCount: 1 }], printCount: 1, unordered: 12, hasVisit: false, hasCheckin: true,
      },
    ]
    const rows = officeHomeRows(input, NOW)
    expect(rows.map((r) => [r.kind, r.id])).toEqual([['setup', 'j-inc'], ['order_material', 'j-going']])
    expect(rows[0]).toMatchObject({
      kind: 'setup',
      id: 'j-inc',
      urgent: false,
      label: 'J-1010 New Clinic',
      detail: 'Ready 1 of 8',
      href: '/jobs/j-inc',
      action: 'Finish setup',
    })
  })

  it('counts unconfirmed catalog items on open estimate current versions or lines <= 90 days old, deduplicated', () => {
    const input = emptyInput()
    input.estimates = [
      {
        id: 'e-draft', estimate_number: 2001, title: 'Draft', status: 'draft', is_template: false,
        parent_estimate_id: null, current_version_id: 'v-cur', bid_due_date: null, value_cents: 0,
        accepted_at: null, created_at: '2025-01-01T00:00:00Z',
      },
    ]
    input.catalogLines = [
      // On draft's current version (even though created > 90 days ago)
      { item_id: 'i1', version_id: 'v-cur', created_at: '2025-01-01T00:00:00Z' },
      // Duplicate of i1 -> counted once
      { item_id: 'i1', version_id: 'v-cur', created_at: '2026-11-20T00:00:00Z' },
      // Old version from 100 days ago -> not counted
      { item_id: 'i-old', version_id: 'v-old', created_at: '2026-08-10T00:00:00Z' },
      // Line from 10 days ago on non-current version -> counted
      { item_id: 'i2', version_id: 'v-other', created_at: '2026-11-17T17:00:00Z' },
    ]
    const rows = officeHomeRows(input, NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      kind: 'catalog',
      id: 'catalog',
      urgent: false,
      label: 'Catalog',
      detail: '2 items on recent estimates need a device type',
      href: '/library/items?filter=unconfirmed',
      action: 'Review items',
      at: null,
    })

    // Single item uses singular wording
    input.catalogLines = [{ item_id: 'i1', version_id: 'v-cur', created_at: '2026-11-20T00:00:00Z' }]
    expect(officeHomeRows(input, NOW)[0].detail).toBe('1 item on recent estimates needs a device type')

    // Zero items -> no row
    input.catalogLines = [{ item_id: 'i-old', version_id: 'v-old', created_at: '2026-08-10T00:00:00Z' }]
    expect(officeHomeRows(input, NOW)).toEqual([])
  })

  it('orders setup after checkout/review and catalog last among non-urgent rows', () => {
    const input = emptyInput()
    input.reviewTasks = [{
      id: 't1', job_id: 'j1', title: 'Check cams', status: 'review', created_at: '2026-11-27T10:00:00Z',
      assigneeIds: ['u1'], job: { id: 'j1', job_number: 1001, phase_no: null, title: 'A', status: 'active' },
    }]
    input.setupJobs = [{
      id: 'j2', job_number: 1002, phase_no: null, title: 'B', status: 'active', created_at: '2026-11-27T09:00:00Z',
      site_address: '', site_contact: '', scope_of_work: '', setup_hidden: [], tasks: [], printCount: 0, unordered: 0, hasVisit: false,
    }]
    input.estimates = [{
      id: 'e1', estimate_number: 1005, title: 'C', status: 'draft', is_template: false,
      parent_estimate_id: null, current_version_id: 'v1', bid_due_date: '2026-11-30',
      value_cents: 0, accepted_at: null, created_at: '2026-11-20T00:00:00Z',
    }]
    input.catalogLines = [{ item_id: 'i1', version_id: 'v1', created_at: '2026-11-25T00:00:00Z' }]

    expect(officeHomeRows(input, NOW).map((r) => r.kind)).toEqual(['review', 'setup', 'bid_due', 'catalog'])
  })

  it('adds an Over budget row for an active job over its bid hours or cost, and none for near, finished or no-estimate jobs', () => {
    const input = emptyInput()
    const ref = (id: string, n: number, status: 'active' | 'complete' | 'cancelled' = 'active', phase_no: number | null = null) =>
      ({ id, job_number: n, phase_no, title: `Job ${n}`, status })
    input.costJobs = [ref('hrs', 1001), ref('cost', 1002), ref('near', 1003), ref('done', 1004, 'complete'),
      ref('gone', 1005, 'cancelled'), ref('ph', 1006, 'active', 2), ref('noest', 1007)]
    input.costs = new Map([
      ['hrs', costOf('hrs', 112, 0)], // hours over, cost $5,600 of $15,000
      ['cost', costOf('cost', 50, 1_374_000)], // 50 h = $2,500 + $13,740 material = $16,240: $1,240 over
      ['near', costOf('near', 95, 0)],
      ['done', costOf('done', 150, 0)],
      ['gone', costOf('gone', 150, 0)],
      ['ph', costOf('ph', 101, 0)],
      ['noest', jobCost([], [{ job_id: 'noest', section_id: null, hours: 500 }], { job_id: 'noest', material_cost_cents: 9_000_000, uncosted_lines: 0 }, 'noest')],
    ])
    const rows = officeHomeRows(input, NOW)
    expect(rows.map((r) => r.id)).toEqual(['cost', 'hrs', 'ph'])
    expect(rows.find((r) => r.id === 'hrs')).toEqual({
      kind: 'over_budget', id: 'hrs', urgent: false, label: 'J-1001 Job 1001', detail: 'Hours 112 of 100', at: null,
      href: '/jobs/hrs?tab=costs', action: 'Open costs',
    })
    expect(rows.find((r) => r.id === 'cost')?.detail).toBe('Cost $1,240.00 over')
    // A phase job is judged on its own baseline and labelled with its phase.
    expect(rows.find((r) => r.id === 'ph')).toMatchObject({ label: 'J-1006-2 Job 1006', detail: 'Hours 101 of 100' })

    // Both over: joined with " · ".
    input.costJobs = [ref('both', 1008)]
    input.costs = new Map([['both', costOf('both', 120, 1_000_000)]])
    expect(officeHomeRows(input, NOW)[0].detail).toBe('Hours 120 of 100 · Cost $1,000.00 over')

    // Hours show at most 1 decimal
    input.costs = new Map([['both', costOf('both', 112.3333, 0)]])
    expect(officeHomeRows(input, NOW)[0].detail).toBe('Hours 112.3 of 100')
  })

  it('sorts the Over budget row after follow-up and catalog', () => {
    const input = emptyInput()
    input.costJobs = [{ id: 'j9', job_number: 1009, phase_no: null, title: 'Z', status: 'active' }]
    input.costs = new Map([['j9', costOf('j9', 200, 0)]])
    input.estimates = [{
      id: 'e1', estimate_number: 1005, title: 'C', status: 'sent', is_template: false,
      parent_estimate_id: null, current_version_id: 'v1', bid_due_date: null,
      value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z',
    }]
    input.proposals = [{ version_id: 'v1', sent_at: '2026-11-20T00:00:00Z' }]
    input.catalogLines = [{ item_id: 'i1', version_id: 'v1', created_at: '2026-11-25T00:00:00Z' }]
    expect(officeHomeRows(input, NOW).map((r) => r.kind)).toEqual(['follow_up', 'catalog', 'over_budget'])
  })
})

describe('Order material after the visit is booked', () => {
  const job = (o: Partial<OfficeHomeInput['setupJobs'][number]> = {}): OfficeHomeInput['setupJobs'][number] => ({
    id: 'j43', job_number: 1043, phase_no: null, title: 'Clinic', status: 'active', created_at: '2026-11-20T12:00:00Z',
    site_address: '1 Main', site_contact: 'Pat', scope_of_work: 'Cams', setup_hidden: [],
    tasks: [{ title: 'Cams', status: 'todo', assigneeCount: 1 }], printCount: 1, unordered: 6, hasVisit: true,
    nextVisit: '2026-12-03T15:00:00Z', ...o,
  })
  const rows = (...jobs: OfficeHomeInput['setupJobs']) => officeHomeRows({ ...emptyInput(), setupJobs: jobs }, NOW)
  it('a booked job with lines not ordered says how many and when the crew goes', () => {
    expect(rows(job())).toEqual([{ kind: 'order_material', id: 'j43', urgent: false, label: 'J-1043 Clinic',
      detail: '6 items not ordered · first visit Thu, Dec 3', at: '2026-11-20T12:00:00Z', href: '/jobs/j43?tab=materials', action: 'Order material' }])
    expect(rows(job({ unordered: 1, hasCheckin: true }))[0].detail).toBe('1 item not ordered · next visit Thu, Dec 3')
    expect(rows(job({ nextVisit: null }))[0].detail).toBe('6 items not ordered')
  })
  it('goes once it is all ordered or marked Not needed; the setup row never doubles it', () => {
    expect(rows(job({ unordered: 0 }))).toEqual([])
    expect(rows(job({ setup_hidden: ['material'] }))).toEqual([])
    expect(rows(job({ printCount: 0 })).map((r) => [r.kind, r.detail])).toEqual([['setup', 'Ready 7 of 8'], ['order_material', '6 items not ordered · first visit Thu, Dec 3']])
  })
  it('before a visit is booked the setup row covers it', () =>
    expect(rows(job({ hasVisit: false, nextVisit: null })).map((r) => r.kind)).toEqual(['setup']))
})

describe('Follow up snooze', () => {
  const est = (o: Partial<OfficeHomeInput['estimates'][number]> = {}): OfficeHomeInput['estimates'][number] => ({
    id: 'e1', estimate_number: 1007, title: 'Desert Clinic', status: 'sent', is_template: false, parent_estimate_id: null,
    current_version_id: 'v1', bid_due_date: null, value_cents: 0, accepted_at: null, created_at: '2026-11-01T00:00:00Z', ...o,
  })
  const rows = (e: OfficeHomeInput['estimates'][number]) =>
    officeHomeRows({ ...emptyInput(), estimates: [e], proposals: [{ version_id: 'v1', sent_at: '2026-11-17T17:00:00Z' }] }, NOW)
  it('a follow-up snoozed to a later day is hidden until that day, then shows with its note', () => {
    expect(rows(est({ follow_up_on: '2026-11-28', follow_up_note: 'Called, check Friday' }))).toEqual([])
    expect(rows(est({ follow_up_on: '2026-11-27', follow_up_note: 'Called, check Friday' }))[0].detail)
      .toBe('sent 10 d ago with no decision · Called, check Friday')
    expect(rows(est({ follow_up_on: null, follow_up_note: '' }))[0].detail).toBe('sent 10 d ago with no decision')
  })
  it('a snooze set before the current proposal was sent is ignored (a revised bid starts its own clock)', () => {
    expect(rows(est({ follow_up_on: '2026-11-28', follow_up_at: '2026-11-16T17:00:00Z' }))).toHaveLength(1)
    expect(rows(est({ follow_up_on: '2026-11-28', follow_up_at: '2026-11-18T17:00:00Z' }))).toEqual([])
  })
  it('a bid marked Lost (declined) is gone', () => expect(rows(est({ status: 'declined' }))).toEqual([]))
  it('snoozeDay counts calendar days in Arizona', () => {
    expect(snoozeDay(NOW, 3)).toBe('2026-11-30')
    expect(snoozeDay(new Date('2026-11-28T06:00:00Z'), 7)).toBe('2026-12-04')   // still Nov 27 in Phoenix
  })
})

describe('New requests on Home', () => {
  it('a New request is a row that opens the request, after Signed and before problems', () => {
    const input = emptyInput()
    input.newRequests = [{ id: 'r1', request_number: 7, who: 'Acme HOA', what_for: 'Gate cameras', created_at: '2026-11-26T15:00:00Z' }]
    input.signatures = []
    const rows = officeHomeRows(input, NOW)
    expect(rows).toEqual([{ kind: 'request', id: 'r1', urgent: false, label: 'R-7 Acme HOA', detail: 'Gate cameras',
      at: '2026-11-26T15:00:00Z', href: '/requests?open=r1', action: 'Open' }])
  })
})

describe('dashboard cards', () => {
  const job = { id: 'j1', job_number: 1003, phase_no: null, title: 'Sample Dental', status: 'active' as const }

  it('marks a crew member Blocked when the task they checked in on is blocked', () => {
    const list = onSiteNow([{ id: 'e', job_id: 'j1', user_id: 'u2', started_at: '2026-11-27T14:00:00Z', ended_at: null, task: { status: 'blocked' }, job }],
      emptyInput().profiles, NOW)
    expect(list[0]).toMatchObject({ initials: 'MR', blocked: true })
  })

  it('lists open problems on active jobs newest first, blocking work when tied to a task', () => {
    const p = (id: string, created_at: string, over: object = {}) =>
      ({ id, job_id: 'j1', kind: 'problem' as const, status: 'open' as const, reason: id, created_at, task_id: null, job, ...over })
    const list = openProblems([
      p('old', '2026-11-26T14:00:00Z', { task_id: 't1' }),
      p('new', '2026-11-27T14:00:00Z'),
      p('fixed', '2026-11-27T15:00:00Z', { status: 'resolved' }),
      p('done-job', '2026-11-27T15:00:00Z', { job: { ...job, status: 'complete' } }),
    ])
    expect(list.map((x) => [x.id, x.blocksWork])).toEqual([['new', false], ['old', true]])
    expect(list[0]).toMatchObject({ label: 'J-1003 Sample Dental', href: '/roadblocks?kind=problem&job=j1' })
  })

  it('counts proposals sent per Arizona week, oldest first', () => {
    const weeks = sentByWeek([
      { version_id: 'a', sent_at: '2026-11-23T08:00:00Z' }, // Mon Nov 23, 1 AM Arizona: this week
      { version_id: 'b', sent_at: '2026-11-23T06:00:00Z' }, // Sun Nov 22, 11 PM Arizona: last week
      { version_id: 'c', sent_at: '2026-10-01T17:00:00Z' }, // before the trend
      { version_id: 'd', sent_at: null },
    ], NOW, 3)
    expect(weeks).toEqual([{ week: '2026-11-09', count: 0 }, { week: '2026-11-16', count: 1 }, { week: '2026-11-23', count: 1 }])
  })
})

describe('saveFollowUp', () => {
  it('records who made the edit', async () => {
    let sent: Record<string, unknown> | undefined
    const db = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
      from: () => ({ upsert: (row: Record<string, unknown>) => { sent = row; return Promise.resolve({ error: null }) } }),
    }
    await saveFollowUp(db as never, 'e1', { follow_up_on: '2026-12-22' })
    expect(sent).toMatchObject({ estimate_id: 'e1', follow_up_on: '2026-12-22', updated_by: 'u1' })
  })
})
