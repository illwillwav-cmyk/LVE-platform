import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Role } from '@/lib/auth'
import type { PlanPin } from '@/lib/plans'
import { PinDetails } from './open-pin'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const problem = { id: 'p1', sheet_id: 's1', kind: 'problem', status: 'open', label: 'No power at gate', roadblock_id: 'r1', created_at: '2026-12-02T16:00:00Z', created_by: 'u1' } as PlanPin
const render = (role: Role, panel: boolean, pin: PlanPin = problem) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <PinDetails pin={pin} code="P-1" sheet="T-101" jobId="j1" role={role} readOnly={false} canMove={false} onMove={() => {}} onClose={() => {}} panel={panel} />
  </QueryClientProvider>,
)

describe('PinDetails', () => {
  it('a problem shows Resolve to the office (and supervisors), not to a tech', () => {
    for (const panel of [true, false]) {
      expect(render('office', panel)).toContain('>Resolve<')
      expect(render('supervisor', panel)).toContain('>Resolve<')
      expect(render('tech', panel)).not.toContain('>Resolve<')
    }
  })
  it('the panel is a region named by the pin, with its code, status, sheet and when it was made', () => {
    const html = render('office', true)
    expect(html).toContain('<section aria-label="P-1 No power at gate"')
    for (const t of ['>Open<', '>Problem<', '>T-101<', 'Dec 2, 9:00 am', '>Raised by<']) expect(html).toContain(t)
  })
  it('a device pin in the panel is a region named by the device, with its rows and no money', () => {
    const html = render('office', true, { ...problem, kind: 'device', status: null, label: 'CAM-25', device_type: 'camera', device_style: 'dome', note: '' } as PlanPin)
    expect(html).toContain('<section aria-label="Camera"')
    expect(html).toContain('>Dome<'); expect(html).toContain('CAM-25'); expect(html).not.toContain('$')
  })
})
