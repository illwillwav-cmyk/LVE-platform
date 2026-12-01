import { describe, expect, it } from 'vitest'
import type { Page } from './client'
import { createFakeJobberClient } from './fake'

async function all<T>(list: (after: string | null) => Promise<Page<T>>) {
  const out: T[] = []
  let after: string | null = null
  do {
    const page: Page<T> = await list(after)
    out.push(...page.nodes)
    after = page.nextCursor
  } while (after)
  return out
}

describe('fake Jobber client', () => {
  it('pages through all 5 products and all 5 customers', async () => {
    const c = createFakeJobberClient()
    const first = await c.listProducts(null)
    expect(first.nodes).toHaveLength(2)
    expect(await all((a) => c.listProducts(a))).toHaveLength(5)
    const customers = await all((a) => c.listCustomers(a))
    expect(customers.map((x) => x.id)).toEqual(['fake-client-1', 'fake-client-2', 'fake-client-3', 'fake-client-4', 'fake-client-5'])
  })

  it('fixtures cover the cases the import and sync must handle', async () => {
    const c = createFakeJobberClient({ pageSize: 100 })
    const products = (await c.listProducts(null)).nodes
    expect(products.some((p) => p.internalUnitCost === null)).toBe(true)
    expect(products.some((p) => p.internalUnitCost === 0.185)).toBe(true)
    expect(products.some((p) => p.category === 'SERVICE')).toBe(true)
    const customers = (await c.listCustomers(null)).nodes
    expect(customers.some((x) => x.isArchived)).toBe(true)
    expect(customers.map((x) => x.properties.length)).toContain(0)
    expect(customers.map((x) => x.properties.length)).toContain(3)
  })

  it('rejects on the customer page named by failOnCustomerPage', async () => {
    const c = createFakeJobberClient({ failOnCustomerPage: 2 })
    const first = await c.listCustomers(null)
    await expect(c.listCustomers(first.nextCursor)).rejects.toThrow('fake network failure')
  })

  it('lists three fake jobs with notes, one without a property', async () => {
    const c = createFakeJobberClient({ pageSize: 2 })
    const first = await c.listJobs(null)
    expect(first.total).toBe(3)
    expect(first.nodes).toHaveLength(2)
    const jobs = await all((a) => c.listJobs(a))
    expect(jobs.map((j) => j.number)).toEqual([2298, 2299, 2300])
    expect(jobs.filter((j) => j.propertyId === null)).toHaveLength(1)
    expect(jobs[0].notes.map((n) => n.kind).sort()).toEqual(['job', 'visit'])
    expect(first.clientNotes['fake-client-1'][0].kind).toBe('customer')
  })

  it('gives the fake jobs details, and reports missing for an unknown id', async () => {
    const r = await createFakeJobberClient().listJobDetails(['fake-job-2298', 'nope'])
    expect(r.skipped).toEqual([])
    expect(r.details.map((d) => d.jobId)).toEqual(['fake-job-2298'])
    expect(r.missing).toEqual(['nope'])
    const d = r.details[0]
    expect(d.lineItems.length).toBeGreaterThan(0)
    expect(d.timeEntries[0].visitId).toBe(d.visits[0].id)
    const emptyJob = await createFakeJobberClient().listJobDetails(['fake-job-2299'])
    expect(emptyJob.details[0].visits).toEqual([])
    expect(emptyJob.missing).toEqual([])
  })
})
