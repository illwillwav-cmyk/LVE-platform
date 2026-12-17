import type { JobberClient, JobberCustomer, JobberJob, JobberJobDetails, JobberHistoryItem, JobberProduct, JobberQuoteInput, JobberQuoteResult, Page } from './client'
import customers from './fixtures/customers.json'
import products from './fixtures/products.json'

const jobUrl = (n: number) => `https://secure.getjobber.com/work_orders/fake-${n}`
const fakeJobs: JobberJob[] = [
  { id: 'fake-job-2298', number: 2298, title: 'Lobby cameras install', status: 'requires_invoicing', startAt: '2026-10-08T15:00:00Z', endAt: '2026-10-09T23:00:00Z',
    completedAt: '2026-10-09T23:00:00Z', totalCents: 46800, instructions: 'Gate code 4412', url: jobUrl(2298), updatedAt: '2026-10-10T00:00:00Z',
    clientId: 'fake-client-1', propertyId: 'fake-property-1', notes: [
      { id: 'fake-note-1', kind: 'job', body: 'Call the manager before arriving.', author: 'Pat', createdAt: '2026-10-01T15:00:00Z', url: jobUrl(2298) },
      { id: 'fake-note-2', kind: 'visit', body: 'Bring the tall ladder.', author: 'Sam', createdAt: '2026-10-08T15:00:00Z', url: jobUrl(2298) }] },
  { id: 'fake-job-2299', number: 2299, title: 'Warehouse Wi-Fi', status: 'unscheduled', startAt: null, endAt: null, completedAt: null, totalCents: null,
    instructions: '', url: jobUrl(2299), updatedAt: '2026-10-11T00:00:00Z', clientId: 'fake-client-2', propertyId: 'fake-property-2', notes: [] },
  { id: 'fake-job-2300', number: 2300, title: 'Phone service call', status: 'archived', startAt: null, endAt: null, completedAt: null, totalCents: 12000,
    instructions: 'No site, remote work', url: jobUrl(2300), updatedAt: '2026-10-12T00:00:00Z', clientId: 'fake-client-1', propertyId: null, notes: [] },
]

const fakeDetails: Record<string, JobberJobDetails> = {
  'fake-job-2298': { jobId: 'fake-job-2298',
    lineItems: [{ id: 'fake-li-1', name: 'Dome camera', description: '4MP, PoE', quantity: 4, unitPriceCents: 9500, totalCents: 38000, taxable: true },
      { id: 'fake-li-2', name: 'Install labor', description: '', quantity: 1, unitPriceCents: 8800, totalCents: 8800, taxable: false }],
    visits: [{ id: 'fake-visit-1', title: 'Install day 1', status: 'completed', startAt: '2026-10-08T15:00:00Z', endAt: '2026-10-08T23:00:00Z',
      completedAt: '2026-10-08T23:00:00Z', assignees: ['Pat Lee', 'Sam Cruz'] }],
    timeEntries: [{ id: 'fake-te-1', userName: 'Pat Lee', startAt: '2026-10-08T15:00:00Z', endAt: '2026-10-08T22:30:00Z', minutes: 450, note: 'Ran cable', visitId: 'fake-visit-1' },
      { id: 'fake-te-2', userName: 'Sam Cruz', startAt: '2026-10-08T15:00:00Z', endAt: null, minutes: null, note: '', visitId: null }],
    expenses: [{ id: 'fake-ex-1', title: 'Conduit', description: 'Hardware store', totalCents: 4275, date: '2026-10-08T00:00:00Z', enteredBy: 'Pat Lee' }] },
  'fake-job-2299': { jobId: 'fake-job-2299', lineItems: [], visits: [], timeEntries: [], expenses: [] },
  'fake-job-2300': { jobId: 'fake-job-2300', lineItems: [{ id: 'fake-li-3', name: 'Remote support', description: '', quantity: 2, unitPriceCents: 6000, totalCents: 12000, taxable: false }],
    visits: [], timeEntries: [], expenses: [] },
}

// Hand-written stand-in data; Task 18 replaces the fixtures with recorded, anonymised data.
export function createFakeJobberClient(opts: { pageSize?: number; failOnCustomerPage?: number } = {}): JobberClient {
  const pageSize = opts.pageSize ?? 2
  // The cursor is the offset of the next page.
  const page = <T>(rows: T[], after: string | null): Page<T> => {
    const start = after ? Number(after) : 0
    const end = start + pageSize
    return { nodes: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null }
  }
  return {
    getAccount: async () => ({ id: 'fake-account', name: 'Sample data (fake Jobber)' }),
    listProducts: async (after) => page(products as JobberProduct[], after),
    listCustomers: async (after) => {
      const pageNo = (after ? Number(after) : 0) / pageSize + 1
      if (pageNo === opts.failOnCustomerPage) throw new Error('fake network failure')
      return page(customers as JobberCustomer[], after)
    },
    // A quote and a job with one visit for the first sample customer's first site; nothing for anyone else.
    listHistory: async (clientId): Promise<JobberHistoryItem[]> => clientId !== 'fake-client-1' ? [] : [
      { id: 'fake-quote-1', kind: 'quote', number: '101', title: 'Lobby cameras', status: 'approved', date: '2026-10-01T15:00:00Z',
        endDate: null, totalCents: 245000, url: 'https://secure.getjobber.com/quotes/fake-1', propertyId: 'fake-property-1' },
      { id: 'fake-job-1', kind: 'job', number: '55', title: 'Lobby cameras install', status: 'active', date: '2026-10-08T15:00:00Z',
        endDate: '2026-10-09T23:00:00Z', totalCents: 245000, url: 'https://secure.getjobber.com/work_orders/fake-1', propertyId: 'fake-property-1' },
      { id: 'fake-visit-1', kind: 'visit', number: '', title: 'Install day 1', status: 'completed', date: '2026-10-08T15:00:00Z',
        endDate: '2026-10-08T23:00:00Z', totalCents: null, url: '', propertyId: 'fake-property-1' },
    ],
    listJobs: async (after) => ({
      ...page(fakeJobs, after), total: fakeJobs.length, skipped: [],
      clientNotes: { 'fake-client-1': [{ id: 'fake-cnote-1', kind: 'customer', body: 'Prefers email.', author: 'Pat', createdAt: '2026-09-01T15:00:00Z', url: '' }] },
    }),
    listJobDetails: async (ids) => ({
      details: ids.flatMap((id) => fakeDetails[id] ?? []),
      skipped: [],
      missing: ids.filter((id) => !fakeDetails[id]),
    }),
    createDraftQuote: async (input: JobberQuoteInput): Promise<JobberQuoteResult> => ({
      id: `fake-quote-${Date.now()}`,
      quoteNumber: '999',
      webUri: 'https://secure.getjobber.com/quotes/fake-999',
      title: input.title,
    }),
    // A pushed fake quote is always still a draft.
    updateDraftQuote: async (quoteId: string, input: JobberQuoteInput): Promise<JobberQuoteResult | null> => ({
      id: quoteId, quoteNumber: '999', webUri: 'https://secure.getjobber.com/quotes/fake-999', title: input.title,
    }),
  }
}
