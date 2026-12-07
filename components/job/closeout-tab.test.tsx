import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { closeoutKey, type CloseoutData } from '@/lib/closeout'
import { deviceKeys } from '@/lib/devices'
import { tasksKey } from '@/lib/tasks'
import { CloseoutTab } from './closeout-tab'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const data: CloseoutData = {
  job: { id: 'j1', status: 'active', warranty_start: null, warranty_months: 12, completed_at: null, completed_by: null },
  punch: [{ id: 't1', title: 'Patch tile', status: 'in_progress' }], asBuilts: [], signoffs: [],
}
const render = (openProblems = 0) => {
  const client = new QueryClient()
  client.setQueryData(closeoutKey('j1'), data)
  client.setQueryData(tasksKey('j1'), [{ id: 't1', title: 'Patch tile', status: 'in_progress', punch: true, assigneeIds: [] }])
  client.setQueryData(deviceKeys.job('j1'), { materials: [], slots: [], devices: [] })
  return renderToStaticMarkup(<QueryClientProvider client={client}><CloseoutTab jobId="j1" propertyId="p1" openProblems={openProblems} /></QueryClientProvider>)
}

it('keeps the e2e landmarks: the checklist is the first list, Sign-offs / As-builts / Punch list are their own sections, no status while active', () => {
  const html = render()
  expect(html.indexOf('<ol')).toBeLessThan(html.indexOf('<ul'))
  expect(html.indexOf('<ol')).toBeLessThan(html.indexOf('Customer walkthrough'))
  for (const h of ['Sign-offs', 'Punch list']) expect(html).toMatch(new RegExp(`<section aria-labelledby="([^"]+)"[^>]*><div[^>]*><h2 id="\\1"[^>]*>${h}</h2>`))
  expect(html).toMatch(/<section aria-labelledby="([^"]+)"[^>]*><div[^>]*><h3 id="\1"[^>]*>As-builts<\/h3>/)
  expect(html).not.toContain('role="status"')
  expect(html).toContain('aria-label="Closeout 0 of 4 ready"')   // a punch item still open, nothing signed or uploaded
  expect(html).toContain('Upload as-builts'); expect(html).toContain('>Complete job<')
  expect(html).toContain('/sites/p1/device-schedule?format=xlsx&amp;job=j1')
  expect(html).not.toContain('role="note"')
})

it('warns of open problems in a note linking to Problems, and edges punch rows by status', () => {
  const html = render(2)
  expect(html).toMatch(/role="note"[^>]*>.*2 open problems on this job/)
  expect(html).toContain('href="/jobs/j1?tab=roadblocks"')
  expect(html).toContain('before:bg-status-prog')
})
