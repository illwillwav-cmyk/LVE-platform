import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { JobPreview, visitDay } from '@/components/job/job-preview'
import type { JobListRow } from '@/lib/jobs'
import type { BoardRow } from '@/lib/jobs-board'

const job = (o: Partial<JobListRow>) => ({
  id: 'j1', job_number: 1007, phase_no: null, title: 'West Gate', customer_name: 'Clover Farms', customer_id: 'c1', status: 'active',
  kind: 'project', pm: { full_name: 'Alex Lead' }, openTasks: 4, created_at: '2026-11-16T15:00:00Z', ...o,
}) as JobListRow
const board: BoardRow = {
  pct: 0.62, phase: 'Rough-in', nextVisit: { at: '2026-12-08T15:00:00Z', crew: ['Ana R.'] }, problems: 1, valueCents: 4_820_000,
  usedHours: 131, bidHours: 212, earnedHours: 131, health: { tone: 'prog', word: 'Watch', label: 'On plan' }, systems: new Set(['cctv']),
  sectionPct: [{ name: 'Cameras', pct: 0.64, blocked: false }, { name: 'Intercom', pct: 0.3, blocked: true }],
}
const now = new Date('2026-12-08T14:00:00Z')

describe('JobPreview', () => {
  it('shows MonoId J-<n>, the status word with its icon, "<n> open tasks", and Open job href /jobs/<id>', () => {
    const html = renderToStaticMarkup(<JobPreview job={job({})} />)
    expect(html).toMatch(/font-mono[^>]*>J-1007</)
    expect(html).toMatch(/bg-status-prog-50[^>]*><svg[^>]*>.*<\/svg>Active/)
    expect(html).toContain('4 open tasks')
    expect(html).toContain('Clover Farms')
    expect(html).toContain('Alex Lead')
    expect(html).toMatch(/href="\/jobs\/j1"[^>]*>.*Open job/)
    expect(html).toMatch(/href="\/jobs\/j1\?tab=plans"/)
  })
  it('a cancelled job reads Cancelled with the todo chip', () => {
    const html = renderToStaticMarkup(<JobPreview job={job({ status: 'cancelled', openTasks: 1 })} />)
    expect(html).toMatch(/bg-status-todo-50[^>]*><svg[^>]*>.*<\/svg>Cancelled/)
    expect(html).toContain('1 open task<')
  })
  it('with its board row: the health word, contract, phase, next visit, labor and progress by system', () => {
    const html = renderToStaticMarkup(<JobPreview job={job({})} board={board} now={now} />)
    for (const s of ['Watch', '$48,200', 'Rough-in', 'Today · Ana R.', '131 / 212 h (62%)', '131 h', 'Progress by system', 'Intercom']) expect(html).toContain(s)
    expect(html).toContain('bg-status-block')
  })
})

describe('visitDay', () => {
  it('Today, Tomorrow, else the weekday and date, in Phoenix', () => {
    expect(visitDay('2026-12-08T22:00:00Z', now)).toBe('Today')
    expect(visitDay('2026-12-09T15:00:00Z', now)).toBe('Tomorrow')
    expect(visitDay('2026-12-10T15:00:00Z', now)).toBe('Thu Dec 10')
  })
})
