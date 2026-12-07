import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { OfficeHome } from '@/app/(app)/office-home'
import { dashboardKey, type DashboardData } from '@/lib/dashboard'
import { DEFAULT_LAYOUT, homeLayoutKey } from '@/lib/dashboard-layout'
import { officeHomeKey, type OfficeHomeInput } from '@/lib/home'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))

it('greeting header: one h1 with Good morning|afternoon|evening, eyebrow has the Phoenix weekday, New estimate links /estimates?new=1', () => {
  const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><OfficeHome /></QueryClientProvider>)
  expect(html.match(/<h1/g)).toHaveLength(1)
  expect(html).toMatch(/<h1[^>]*>Good (morning|afternoon|evening)<\/h1>/)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', weekday: 'long' }).format(new Date())
  expect(html).toContain(weekday)
  expect(html).toContain('Phoenix')
  expect(html).toMatch(/href="\/estimates\?new=1"[^>]*>.*New estimate/)
  expect(html).toMatch(/href="\/schedule"[^>]*>.*Schedule/)
  expect(html).toContain('data-dashboard-header')
  expect(html).toContain('bg-page')
})

it('dashboard: four number tiles, then the mockup cards in order; problems leave Waiting on you while their card is shown', () => {
  const client = new QueryClient()
  const job = { id: 'j1', job_number: 1007, phase_no: null, title: 'Clover', status: 'active' as const }
  client.setQueryData(homeLayoutKey, { widgets: DEFAULT_LAYOUT, updatedAt: null })
  const home: OfficeHomeInput = {
    problems: [{ id: 'p1', job_id: 'j1', kind: 'problem', status: 'open', reason: 'No power at gate pedestal', created_at: new Date().toISOString(), task_id: 't1', job }],
    requests: [], reviewTasks: [], estimates: [], proposals: [], setupJobs: [], catalogLines: [], costJobs: [], costs: new Map(),
    openEntries: [{ id: 'e1', job_id: 'j1', user_id: 'u1', started_at: new Date().toISOString(), ended_at: null, task: { status: 'blocked' }, job }],
    profiles: [{ id: 'u1', full_name: 'Devon Tate', role: 'tech' }, { id: 'u2', full_name: 'Ana Ruiz', role: 'tech' }],
  }
  client.setQueryData(officeHomeKey, home)
  const dash: DashboardData = {
    labor: { rows: [], weekHours: 0, weekLabourCents: 0, weekUnrated: false },
    hours: [], overtimeAfter: 40,
    money: { openEstimatesCents: 0, wonThisMonthCents: 0, wipCents: 0, billedCents: 0, unbilledCents: 0 },
    margins: { open: { grossBp: null, netBp: null }, won: { grossBp: null, netBp: null }, finished: { grossBp: null, netBp: null }, floorBp: 2000 },
    weekly: [{ week: '2026-11-23', hours: 120 }, { week: '2026-11-30', hours: 146 }],
    risk: [{ jobId: 'j1', label: 'J-1007 Clover', donePct: 0.62, hoursPct: 0.8, usedHours: 80, bidHours: 100, state: 'risk' }],
    backlog: [{ jobId: 'j1', label: 'J-1007 Clover', cents: 1_830_000 }],
  }
  client.setQueryData(dashboardKey, dash)
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><OfficeHome /></QueryClientProvider>)

  expect(html.match(/data-tile="(\w+)"/g)).toEqual(['data-tile="backlog"', 'data-tile="proposals"', 'data-tile="hours"', 'data-tile="problems"'])
  expect(html).toContain('href="/costs?tab=wip"')
  expect(html).toContain('146 h')
  expect(html).toContain('$18.3K')
  expect(html).toMatch(/role="slider" aria-label="Crew hours by week/)
  expect(html.match(/data-widget="(\w+)"/g)!.slice(0, 6)).toEqual(
    ['problems', 'todo', 'risk', 'onsite', 'labor', 'backlog'].map((w) => `data-widget="${w}"`))
  // the problem is on its own card (whose name still says it needs you today), not twice
  expect(html.match(/No power at gate pedestal/g)).toHaveLength(1)
  expect(html).toContain('needs you today</span>')
  expect(html).toMatch(/Waiting on you<span class="sr-only">, needs you today<\/span>/)
  expect(html).toContain('Blocks work')
  // Crews on site: initials and the Blocked chip for a crew on a blocked task
  expect(html).toContain('>DT<')
  expect(html).toContain('1 of 2')
  expect(html).toContain('Blocked')
  expect(html).toContain('data-risk-job="J-1007 Clover"')
})
