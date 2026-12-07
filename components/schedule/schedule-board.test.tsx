import { DndContext } from '@dnd-kit/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DraggableVisit } from '@/components/schedule/schedule-board'
import { formatTimeRange, type ScheduleVisit } from '@/lib/schedule'

const visit = (status: string) => ({
  id: 'v1', job_id: 'j1', status, title: '', notes: '', all_day: false, starts_at: '2026-12-07T15:00:00Z', ends_at: '2026-12-07T23:00:00Z',
  job: { job_number: 1007, phase_no: null, title: 'West Gate', customer_name: 'Clover Farms' }, assigneeIds: [], taskCount: 0,
}) as unknown as ScheduleVisit
const render = (status: string) => renderToStaticMarkup(<DndContext><DraggableVisit visit={visit(status)} laneUserId={null} onClick={() => {}} /></DndContext>)

describe('DraggableVisit', () => {
  it('a scheduled visit: J-label in mono, the time range, the scheduled status edge', () => {
    const html = render('scheduled')
    expect(html).toMatch(/font-mono[^>]*>J-1007</)
    expect(html).toContain(formatTimeRange('2026-12-07T15:00:00Z', '2026-12-07T23:00:00Z'))
    expect(html).toContain('border-l-status-scheduled')
    expect(html).toContain('bg-surface')
    expect(html).not.toContain('line-through')
  })
  it('a cancelled visit keeps its line-through and reads as todo', () => {
    const html = render('cancelled')
    expect(html).toContain('border-l-status-todo')
    expect(html).toContain('line-through')
  })
})
