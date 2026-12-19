import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TodoWidget } from '@/components/home/widgets/todo'
import { officeHomeKey, type OfficeHomeInput } from '@/lib/home'

it('Follow up gets Followed up and Lost; a visited call gets Complete call with its billing', () => {
  const client = new QueryClient()
  const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()
  const home: OfficeHomeInput = {
    problems: [], requests: [], reviewTasks: [], openEntries: [], profiles: [], setupJobs: [], catalogLines: [], costJobs: [], costs: new Map(),
    estimates: [{ id: 'e1', estimate_number: 1007, title: 'Lobby', status: 'sent', is_template: false, parent_estimate_id: null, current_version_id: 'v1',
      bid_due_date: null, value_cents: 0, accepted_at: null, created_at: daysAgo(20) }],
    proposals: [{ version_id: 'v1', sent_at: daysAgo(10) }],
    serviceJobs: [{ id: 's1', job_number: 1100, phase_no: null, title: 'Cam 4 offline', status: 'active', created_at: daysAgo(5), completed_at: null,
      customer_name: 'Acme', service_billing: 'to_invoice', visitStatuses: ['scheduled'],
      visits: [{ status: 'completed', starts_at: daysAgo(2), ends_at: daysAgo(1.9) }] }],
  }
  client.setQueryData(officeHomeKey, home)
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><TodoWidget /></QueryClientProvider>)
  expect(html).toContain('>Followed up</button>')
  expect(html).toContain('>Lost</button>')
  expect(html).toContain('Visited, complete the call')
  expect(html).toContain('bills as To invoice')
  expect(html).toContain('>Complete call</button>')
})

// Lost on a project would decline the heading only; its phases would stay open in the pipeline.
it('a project Follow up row gets Followed up but not Lost', () => {
  const client = new QueryClient()
  const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()
  const home: OfficeHomeInput = {
    problems: [], requests: [], reviewTasks: [], openEntries: [], profiles: [], setupJobs: [], catalogLines: [], costJobs: [], costs: new Map(),
    estimates: [{ id: 'p1', estimate_number: 1008, title: 'Campus', status: 'sent', is_template: false, is_project: true, parent_estimate_id: null,
      current_version_id: 'v1', bid_due_date: null, value_cents: 0, accepted_at: null, created_at: daysAgo(20) }],
    proposals: [{ version_id: 'v1', sent_at: daysAgo(10) }],
  }
  client.setQueryData(officeHomeKey, home)
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><TodoWidget /></QueryClientProvider>)
  expect(html).toContain('>Followed up</button>')
  expect(html).not.toContain('>Lost</button>')
})
