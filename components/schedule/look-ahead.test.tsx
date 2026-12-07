import { DndContext } from '@dnd-kit/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LookAhead } from '@/components/schedule/look-ahead'
import type { ScheduleVisit } from '@/lib/schedule'

// Wednesday Dec 9, 2026; Arizona 08:00 is 15:00Z.
const visit = (id: string, day: string, from: number, to: number, assigneeIds: string[], job_number = 1007) => ({
  id, job_id: `j${job_number}`, status: 'scheduled', title: '', notes: '', all_day: false,
  starts_at: `${day}T${String(from + 7).padStart(2, '0')}:00:00Z`, ends_at: `${day}T${String(to + 7).padStart(2, '0')}:00:00Z`,
  job: { id: `j${job_number}`, job_number, phase_no: null, title: 'West Gate', customer_name: 'Clover Farms', site_address: '', status: 'active' },
  assigneeIds, taskIds: [],
}) as unknown as ScheduleVisit
const crew = [{ id: 'd', full_name: 'Devon Tran', role: 'tech' }, { id: 'l', full_name: 'Luis Mora', role: 'tech' }]
const render = (visits: ScheduleVisit[]) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <DndContext>
      <LookAhead visits={visits} walks={[]} crew={crew} jobs={[]} anchor="2026-12-09" range="3" todayKey="2026-12-09"
        queryKey={['schedules']} jobHrefPrefix="/jobs" walkHref={(id) => `/walks/${id}`} />
    </DndContext>
  </QueryClientProvider>,
)

describe('LookAhead', () => {
  it('draws a row per person, weekday columns, bars in the job colour, the tray and the load', () => {
    const html = render([visit('v1', '2026-12-10', 7, 15, ['d']), visit('v2', '2026-12-11', 7, 15, [], 1011)])
    expect(html).toContain('data-ahead-person="Devon Tran"')
    expect(html.match(/data-cell-day="2026-12-\d\d"/g)).toHaveLength(2 * 15)   // 3 weeks of weekdays, weekends off
    expect(html).toMatch(/data-bar="v1:d"[^>]*--jc:#/)
    expect(html).toMatch(/aria-label="Unassigned visits"[\s\S]*J-1011/)
    expect(html).toMatch(/data-ahead-load="Devon Tran"[\s\S]*?8 · 0 · 0 h/)
    expect(html).not.toContain('role="status"')
  })
  it('a double-booking hatches both bars and says so in the banner', () => {
    const html = render([visit('v1', '2026-12-10', 7, 15, ['d']), visit('v2', '2026-12-10', 12, 16, ['d'], 1011)])
    expect(html.match(/data-conflict="true"/g)).toHaveLength(2)
    expect(html).toContain('Devon T. is double-booked Thu Dec 10 (J-1007 + J-1011), 12 h that week.')
  })
})
