import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { OverviewTab } from '@/components/job/overview-tab'
import type { JobData } from '@/lib/jobs'

vi.mock('next/navigation', () => ({ usePathname: () => '/jobs/j1', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

const data = (status: JobData['job']['status']): JobData => ({
  job: {
    id: 'j1', created_at: '2026-11-14T00:00:00Z', job_number: 1001, estimate_id: 'e1', baseline_version_id: 'v1', title: 'Test', status,
    customer_id: 'c1', property_id: null, customer_name: 'C', site_address: '', site_contact: '', details: '', scope_of_work: '', pm_id: null,
    project_estimate_id: null, phase_no: null, project_key: 'j1', setup_hidden: [], jobber_job_id: null, warranty_start: null, warranty_months: 12,
    completed_at: null, completed_by: null, kind: 'install', service_billing: null, device_id: null, warranty_of_job_id: null, gc_daily_logs: false,
    estimate: { id: 'e1', estimate_number: 1001 }, project: null, baselineVersionNo: 1,
  },
  baseline: [],
  materials: [],
})
const hub = { tasks: [], milestones: [], visits: [] }
const render = (status: JobData['job']['status']) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <OverviewTab data={data(status)} office={[]} edit={() => {}} onGoTab={() => {}} plan={null} hub={hub} />
  </QueryClientProvider>,
)
const count = (html: string, s: string) => html.split(s).length - 1

describe('OverviewTab', () => {
  it('the Studio cards, and every field label once in Job details and Scope', () => {
    const html = render('active')
    for (const label of ['Title', 'Status', 'PM', 'Customer name', 'Site', 'Site address', 'Site contact', 'Scope of work', 'Details']) {
      expect(count(html, `>${label}</label>`), label).toBe(1)
    }
    for (const h of ['Progress by system', 'Labor burn', 'Job health', 'Open items', 'Recent activity', 'Estimate', 'Job details', 'Scope']) {
      expect(html).toMatch(new RegExp(`<h2[^>]*>${h}</h2>`))
    }
    expect(html).toContain('md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')
    expect(html).toMatch(/<select id="[^"]*status"/)
    expect(html).toContain('No tasks yet.')
    expect(html).toContain('Nothing open.')
    expect(html).toMatch(/href="\/estimates\/e1\?version=v1"/)
  })
  it('a cancelled job renders "Cancelled" text, not a select', () => {
    const html = render('cancelled')
    expect(html).toMatch(/<p id="[^"]*status"[^>]*>Cancelled<\/p>/)
    expect(html).not.toMatch(/<select id="[^"]*status"/)
  })
})
