import { describe, expect, it } from 'vitest'
import { isTeamItem, isWaitingOn, myActionList, reportName, type ActionItem } from '@/lib/action-items'

const owner = (user_id: string | null, email: string | null = 'a@acme-lv.test', org: string | null = 'ALV', position = 0) =>
  ({ position, name: 'Someone', email, org, user_id })
const item = (id: string, due: string | null, owners: ActionItem['owners'], status: ActionItem['status'] = 'open'): ActionItem =>
  ({ id, report_id: 'r1', title: id, due, due_text: null, site: null, priority: null, status, owners })

describe('myActionList', () => {
  const me = 'u-me'
  it('lists my open items: overdue first, then by due date, undated last', () => {
    const rows = [item('later', '2026-12-12', [owner(me)]), item('undated', null, [owner(me)]), item('overdue', '2026-12-09', [owner(me)]),
      item('done', '2026-12-01', [owner(me)], 'done')]
    expect(myActionList(rows, me, '2026-12-10', false).mine.map((r) => r.id)).toEqual(['overdue', 'later', 'undated'])
  })
  it('counts an item as mine when I am any of its owners', () =>
    expect(myActionList([item('shared', null, [owner('u-other'), owner(me, 'b@acme-lv.test', 'ALV', 1)])], me, '2026-12-10', false).mine).toHaveLength(1))
  it('leaves out other people\'s items', () =>
    expect(myActionList([item('theirs', null, [owner('u-other')])], me, '2026-12-10', true)).toEqual({ mine: [], team: [] }))
  it('shows team items only to the office and supervisors', () => {
    const rows = [item('team', null, [owner(null, 'OPS@acme-lv.test')])]
    expect(myActionList(rows, me, '2026-12-10', true).team.map((r) => r.id)).toEqual(['team'])
    expect(myActionList(rows, me, '2026-12-10', false).team).toEqual([])
  })
})

it('knows a team item by its first owner', () => {
  expect(isTeamItem(item('t', null, [owner(null, 'ops@acme-lv.test')]))).toBe(true)
  expect(isTeamItem(item('t', null, [owner('u'), owner(null, 'ops@acme-lv.test', 'ALV', 1)]))).toBe(false)
})
it('knows an item waiting on someone outside ALV', () => {
  expect(isWaitingOn(item('w', null, [owner(null, null, 'Clover Farms')]))).toBe(true)
  expect(isWaitingOn(item('w', null, [owner('u')]))).toBe(false)
})
it('writes an all-caps report title in title case', () => {
  expect(reportName('DAILY OPERATIONS REPORT')).toBe('Daily Operations Report')
  expect(reportName('Clover Security Meeting')).toBe('Clover Security Meeting')
})
