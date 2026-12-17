import { expect, it } from 'vitest'
import type { NoticeRow } from './notifications'
import { areaOf, pushMessage, pushTargets, type PushPerson } from './push'

const base = {
  id: 'n1', created_at: '2026-11-15T10:00:00Z', recipient_id: null, to_leads: false, kind: 'action_item', detail: '',
  actor_id: 'u-ann', actor_name: 'Ann', job_id: null, roadblock_id: null, material_request_id: null, guide_id: null, guide_revision_id: null, guide_review_id: null, proposal_signature_id: null, proposal_email_id: null, rfi_id: null, walk_id: null, action_item_id: 'a1',
  job: null, roadblock: null, request: null, revision: null, review: null,
} as unknown as NoticeRow
const as = (role: string, more: Partial<PushPerson> = {}): PushPerson => ({ role, sees_bids: role === 'office', roadblocks: [], ...more })
const item = { ...base, actionItem: { id: 'a1', title: 'Order jacks', report_id: 'R', report: { report: 'Weekly meeting' } } } as NoticeRow

it('maps role to area', () => {
  expect([areaOf('office'), areaOf('supervisor'), areaOf('tech')]).toEqual(['office', 'field', 'tech'])
})

it('a tech never sees the report name; office does and links to the meeting', () => {
  const office = pushMessage(item, as('office'))!
  expect(office).toEqual({ title: 'LVE', body: expect.stringContaining('Order jacks'), url: '/meetings/R' })
  expect(office.body).toContain('from ')
  const tech = pushMessage(item, as('tech'))!
  expect(tech.body).toBe('New action item: Order jacks')
  expect(tech.url).toBe('/my')
})

it('walk_assigned for a tech opens their walk', () => {
  const walk = { ...base, kind: 'walk_assigned', walk: { id: 'W', title: 't', site_address: '1 Main St', customer_name: '' } } as NoticeRow
  expect(pushMessage(walk, as('tech'))).toEqual({ title: 'LVE', body: 'Ann assigned you a job walk: 1 Main St', url: '/my/walks/W' })
})

it('office-only kinds are stripped for non-office and a gone notice is not pushed', () => {
  const signed = { ...base, kind: 'proposal_signed', signature: { signer_name: 'Bo', proposal_number: 'P1', proposal: { version: { estimate_id: 'E' } } } } as NoticeRow
  expect(pushMessage(signed, as('office'))!.url).toBe('/estimates/E?accept=1')
  expect(pushMessage(signed, as('supervisor'))).toBeNull()
  expect(pushMessage({ ...item, actionItem: null }, as('office'))).toBeNull()
})

it('an office user without bid permissions gets no signed proposal or follow-up', () => {
  const signed = { ...base, kind: 'proposal_signed', signature: { signer_name: 'Bo', proposal_number: 'P1', proposal: { version: { estimate_id: 'E' } } } } as NoticeRow
  const reminder = { ...base, kind: 'proposal_reminder', followUp: { to_email: 'a@b.c', estimate_id: 'E', estimate: { title: 'T' } } } as unknown as NoticeRow
  expect(pushMessage(reminder, as('office'))!.url).toBe('/estimates/E?tab=proposal')
  expect(pushMessage(signed, as('office', { sees_bids: false }))).toBeNull()
  expect(pushMessage(reminder, as('office', { sees_bids: false }))).toBeNull()
})

it('a roadblock_raised is pushed only to people who can see that roadblock', () => {
  const raised = { ...base, kind: 'roadblock_raised', to_leads: true, roadblock_id: 'R1', job_id: 'J', job: { id: 'J', job_number: 7, name: 'Job' },
    roadblock: { reason: 'No ladder', task: null } } as unknown as NoticeRow
  expect(pushMessage(raised, as('supervisor', { roadblocks: ['R1'] }))!.body).toContain('No ladder')
  expect(pushMessage(raised, as('supervisor', { roadblocks: ['R2'] }))).toBeNull()
})

it('a long body is cut to 200 characters ending in an ellipsis', () => {
  const long = { ...item, actionItem: { ...item.actionItem!, title: 'x'.repeat(300) } } as NoticeRow
  const body = pushMessage(long, as('tech'))!.body
  expect(body).toHaveLength(200)
  expect(body.endsWith('…')).toBe(true)
  expect(pushMessage(item, as('tech'))!.body).toBe('New action item: Order jacks')
})

const people = [
  { id: 'o', role: 'office', created_at: '2026-01-01T00:00:00Z' },
  { id: 's', role: 'supervisor', created_at: '2026-01-01T00:00:00Z' },
  { id: 't', role: 'tech', created_at: '2026-01-01T00:00:00Z' },
  { id: 'new', role: 'office', created_at: '2026-12-01T00:00:00Z' },
  { id: 'u-ann', role: 'office', created_at: '2026-01-01T00:00:00Z' },
]
it('to_leads goes to office and supervisors who predate it, never the actor or techs', () => {
  expect(pushTargets({ recipient_id: null, to_leads: true, actor_id: 'u-ann', created_at: '2026-11-15T10:00:00Z' }, people).sort()).toEqual(['o', 's'])
})
it('a recipient gets it unless they are the actor', () => {
  expect(pushTargets({ recipient_id: 't', to_leads: false, actor_id: 'u-ann', created_at: base.created_at }, people)).toEqual(['t'])
  expect(pushTargets({ recipient_id: 't', to_leads: false, actor_id: 't', created_at: base.created_at }, people)).toEqual([])
})
