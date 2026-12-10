import { expect, it } from 'vitest'
import { noticeLine, unreadBadge, unreadLabel, type Area, type NoticeRow } from './notifications'

const base: NoticeRow = {
  id: 'n1', created_at: '2026-11-15T10:00:00Z', recipient_id: null, to_leads: true, kind: 'roadblock_raised', detail: '',
  actor_id: 'u-ann', actor_name: 'Ann', job_id: 'j1', roadblock_id: 'r1', material_request_id: null, guide_id: null, guide_revision_id: null, guide_review_id: null, proposal_signature_id: null, proposal_email_id: null, rfi_id: null, walk_id: null, action_item_id: null,
  job: { id: 'j1', job_number: 1001, phase_no: null },
  roadblock: { reason: 'No power at the head end', task: { title: 'Pull cable' } },
  request: null, revision: null, review: null,
}
const resolved: NoticeRow = { ...base, kind: 'roadblock_resolved', actor_name: 'Sam', to_leads: false, recipient_id: 'u-t',
  roadblock: { reason: 'No power at the head end', task: null } }
const request: NoticeRow = { ...base, kind: 'request_status', detail: 'delivered', actor_name: 'Sam', to_leads: false, recipient_id: 'u-t',
  roadblock_id: null, roadblock: null, material_request_id: 'm1', request: { description: 'RJ45 jacks', status_note: '' } }

const assigned: NoticeRow = { ...base, kind: 'call_assigned', actor_name: 'Sam', to_leads: false, recipient_id: 'u-t', roadblock_id: null, roadblock: null }

it('writes each kind for each area', () => {
  const cases: [NoticeRow, Area, string, string][] = [
    [base, 'office', 'Ann reported a roadblock on J-1001: No power at the head end — blocks "Pull cable"', '/jobs/j1?tab=roadblocks'],
    [base, 'field', 'Ann reported a roadblock on J-1001: No power at the head end — blocks "Pull cable"', '/field/jobs/j1#roadblocks'],
    [base, 'tech', 'Ann reported a roadblock on J-1001: No power at the head end — blocks "Pull cable"', '/my/jobs/j1#roadblocks'],
    [resolved, 'office', 'Sam resolved your roadblock on J-1001: No power at the head end', '/jobs/j1?tab=roadblocks'],
    [resolved, 'field', 'Sam resolved your roadblock on J-1001: No power at the head end', '/field/jobs/j1#roadblocks'],
    [resolved, 'tech', 'Sam resolved your roadblock on J-1001: No power at the head end', '/my/jobs/j1#roadblocks'],
    [request, 'office', 'Your request for RJ45 jacks on J-1001 is Delivered', '/jobs/j1?tab=materials'],
    [request, 'field', 'Your request for RJ45 jacks on J-1001 is Delivered', '/field/jobs/j1#roadblocks'],
    [request, 'tech', 'Your request for RJ45 jacks on J-1001 is Delivered', '/my/jobs/j1#roadblocks'],
    [assigned, 'tech', 'Sam put you on service call J-1001', '/my/jobs/j1'],
    [assigned, 'field', 'Sam put you on service call J-1001', '/field/jobs/j1'],
  ]
  for (const [n, area, text, href] of cases) expect(noticeLine(n, area), `${n.kind} in ${area}`).toEqual({ text, href })
  expect(noticeLine({ ...base, roadblock: { reason: 'No power', task: null } }, 'office').text).toBe('Ann reported a roadblock on J-1001: No power')
})

it('a notice whose subject the reader cannot read says No longer available, with no link', () => {
  for (const n of [{ ...base, roadblock: null }, { ...resolved, roadblock: null }, { ...request, request: null }, { ...base, job: null }])
    expect(noticeLine(n, 'tech')).toEqual({ text: 'No longer available', href: null })
})

it('never more than the reader can read: the line is built only from the embeds', () => {
  // The row still names the roadblock and the job by id, but row-level security returned no roadblock to this reader.
  const hidden = noticeLine({ ...base, roadblock: null }, 'tech')
  expect(hidden.text).not.toMatch(/power|Pull cable|J-1001|Ann/)
  expect(hidden.href).toBeNull()
})

it('a declined request carries the office\'s reason', () => {
  expect(noticeLine({ ...request, detail: 'declined', request: { description: 'RJ45 jacks', status_note: 'Use the spares in the van' } }, 'tech').text)
    .toBe('Your request for RJ45 jacks on J-1001 is Declined: Use the spares in the van')
  expect(noticeLine({ ...request, detail: 'ordered', request: { description: 'RJ45 jacks', status_note: 'Arrives Friday' } }, 'tech').text)
    .toBe('Your request for RJ45 jacks on J-1001 is Ordered')
})

it('labels the unread count for screen readers, and caps the badge at 9+', () => {
  expect(unreadLabel(0)).toBe('Notifications')
  expect(unreadLabel(3)).toBe('Notifications, 3 unread')
  expect(unreadLabel(12)).toBe('Notifications, 12 unread')
  expect(unreadBadge(0)).toBeNull()
  expect(unreadBadge(9)).toBe('9')
  expect(unreadBadge(10)).toBe('9+')
})

const submitted: NoticeRow = { ...base, kind: 'guide_submitted', actor_name: 'Jordan', job_id: null, roadblock_id: null, job: null, roadblock: null,
  guide_id: 'g1', guide_revision_id: 'v1', revision: { title: 'Terminating Cat6', decision_note: '' } }
const decided = (detail: string, decision_note = ''): NoticeRow => ({ ...submitted, kind: 'guide_decided', detail, actor_name: 'Sam', to_leads: false,
  recipient_id: 'u-t', revision: { title: 'Terminating Cat6', decision_note } })

it('writes the guide kinds for each area', () => {
  for (const area of ['office', 'field', 'tech'] as Area[]) {
    expect(noticeLine(submitted, area)).toEqual({ text: 'Jordan sent a guide for approval: Terminating Cat6', href: '/guides/review' })
    expect(noticeLine(decided('published'), area)).toEqual({ text: 'Your guide Terminating Cat6 was published', href: '/guides/g1' })
    expect(noticeLine(decided('sent_back', 'Add a photo of the finished jack'), area))
      .toEqual({ text: 'Your guide Terminating Cat6 was sent back: Add a photo of the finished jack', href: '/guides/edit/v1' })
    expect(noticeLine(decided('declined', 'We already have one'), area))
      .toEqual({ text: 'Your guide Terminating Cat6 was declined: We already have one', href: '/guides/edit/v1' })
  }
})

it('a guide notice whose version the reader cannot read says No longer available', () => {
  for (const n of [{ ...submitted, revision: null }, { ...decided('sent_back', 'x'), revision: null }, { ...decided('odd'), detail: 'odd' }])
    expect(noticeLine(n, 'office')).toEqual({ text: 'No longer available', href: null })
})

const requested: NoticeRow = { ...submitted, kind: 'guide_review_requested', actor_name: 'Jordan', guide_review_id: 'rv1',
  review: { reason: 'step_wrong', reply: '', status: 'open' } }
const closed = (status: 'updated' | 'no_change'): NoticeRow => ({ ...requested, kind: 'guide_review_closed', detail: status, actor_name: 'Sam',
  to_leads: false, recipient_id: 'u-t', review: { reason: 'step_wrong', reply: 'Step 3 now shows the new jack', status } })

it('writes the review kinds for each area', () => {
  for (const area of ['office', 'field', 'tech'] as Area[]) {
    expect(noticeLine(requested, area)).toEqual({ text: 'Jordan asked for a review of Terminating Cat6: A step is wrong', href: '/guides/review' })
    expect(noticeLine(closed('updated'), area))
      .toEqual({ text: 'Sam answered your review of Terminating Cat6 (Updated): Step 3 now shows the new jack', href: '/guides/g1' })
    expect(noticeLine(closed('no_change'), area).text)
      .toBe('Sam answered your review of Terminating Cat6 (No change needed): Step 3 now shows the new jack')
  }
  for (const n of [{ ...requested, review: null }, { ...requested, revision: null }, { ...closed('updated'), review: null }])
    expect(noticeLine(n, 'tech')).toEqual({ text: 'No longer available', href: null })
})

it('says who signed which proposal, to the office only', () => {
  const signed: NoticeRow = { ...base, kind: 'proposal_signed', actor_id: null, actor_name: '', to_leads: false, recipient_id: 'u-o', job_id: null, job: null,
    roadblock_id: null, roadblock: null, proposal_signature_id: 's1',
    signature: { signer_name: 'Jane Doe', proposal_number: 'E-1001 v1', proposal: { version: { estimate_id: 'e1' } } } }
  expect(noticeLine(signed, 'office')).toEqual({ text: 'Signed by customer: Jane Doe signed proposal E-1001 v1', href: '/estimates/e1?accept=1' })   // opens the Accept dialog
  expect(noticeLine(signed, 'field').href).toBeNull()
  expect(noticeLine({ ...signed, signature: null }, 'office').href).toBeNull()
})

it('tells the estimator a follow-up went out, office only', () => {
  const n: NoticeRow = { ...base, kind: 'proposal_reminder', actor_id: null, actor_name: '', to_leads: false, recipient_id: 'u-o', job_id: null, job: null,
    roadblock_id: null, roadblock: null, proposal_email_id: 'm1',
    followUp: { estimate_id: 'e1', to_email: 'jane@example.com', estimate: { title: 'Lobby cameras' } } }
  expect(noticeLine(n, 'office')).toEqual({ text: 'Follow-up emailed to jane@example.com: Lobby cameras', href: '/estimates/e1?tab=proposal' })
  expect(noticeLine(n, 'tech').href).toBeNull()
  expect(noticeLine({ ...n, followUp: null }, 'office').href).toBeNull()
})

it('tells the office an RFI was answered, and by whom', () => {
  const n: NoticeRow = { ...base, kind: 'rfi_answered', actor_id: null, actor_name: '', to_leads: false, recipient_id: 'u-o', job_id: null, job: null,
    roadblock_id: null, roadblock: null, rfi_id: 'f1', rfi: { id: 'f1', number: 'RFI-1001-1', answered_name: 'Jane Doe' } }
  expect(noticeLine(n, 'office')).toEqual({ text: 'RFI answered: RFI-1001-1 answered by Jane Doe', href: '/rfis/f1' })
  expect(noticeLine(n, 'field').href).toBeNull()
  expect(noticeLine({ ...n, rfi: null }, 'office').href).toBeNull()
})

it('tells the assignee a walk was assigned to them, linking it in their own app', () => {
  const n: NoticeRow = { ...base, kind: 'walk_assigned', actor_name: 'Olive', to_leads: false, recipient_id: 'u-t', job_id: null, job: null,
    roadblock_id: null, roadblock: null, walk_id: 'w1', walk: { id: 'w1', title: 'Gate walk', site_address: '10 Saguaro Way', customer_name: 'Desert Clinic' } }
  expect(noticeLine(n, 'tech')).toEqual({ text: 'Olive assigned you a job walk: 10 Saguaro Way', href: '/my/walks/w1' })
  expect(noticeLine(n, 'field').href).toBe('/field/walks/w1')
  expect(noticeLine(n, 'office').href).toBe('/walks/w1')
  expect(noticeLine({ ...n, walk: { ...n.walk!, site_address: '' } }, 'tech').text).toBe('Olive assigned you a job walk: Desert Clinic')
  // taken off it since: RLS hides the walk
  expect(noticeLine({ ...n, walk: null }, 'tech')).toEqual({ text: 'No longer available', href: null })
})

it('tells an owner about a new action item from a meeting, linking it in their own app', () => {
  const n: NoticeRow = { ...base, kind: 'action_item', to_leads: false, recipient_id: 'u-t', job_id: null, job: null, roadblock_id: null, roadblock: null,
    action_item_id: 'R-A01', actionItem: { id: 'R-A01', title: 'Send Eli the template', report_id: 'r1', report: { report: 'DAILY OPERATIONS REPORT' } } }
  expect(noticeLine(n, 'office')).toEqual({ text: 'New action item from Daily Operations Report: Send Eli the template', href: '/meetings/r1' })
  expect(noticeLine(n, 'field').href).toBe('/field/meetings/r1')
  // a tech can't read the report row
  expect(noticeLine({ ...n, actionItem: { ...n.actionItem!, report: null } }, 'tech')).toEqual({ text: 'New action item: Send Eli the template', href: '/my' })
  expect(noticeLine({ ...n, actionItem: null }, 'tech').href).toBeNull()
})
