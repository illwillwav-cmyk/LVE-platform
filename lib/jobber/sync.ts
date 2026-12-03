import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { JobberClient, JobberCustomerDetails, JobberJobDetails, JobberProduct, Page } from './client'
import { DETAILS_PAGE_SIZE } from './live'

type Db = Pick<SupabaseClient<Database>, 'rpc'>
type DetailsDb = Pick<SupabaseClient<Database>, 'from' | 'rpc'>

// Every page is pulled before anything is written, so a pull that fails partway writes nothing.
async function pullAll<T>(list: (after: string | null) => Promise<Page<T>>): Promise<T[]> {
  const all: T[] = []
  let after: string | null = null
  do {
    const page: Page<T> = await list(after)
    all.push(...page.nodes)
    after = page.nextCursor
  } while (after)
  return all
}

// The one place a Jobber product becomes an item. Owner decision pending: Jobber's internal COST only
// (none → $0.00); Jobber's sell price (`defaultUnitCost`) is never read or stored.
export function toItemRow(p: JobberProduct) {
  return {
    jobber_id: p.id,
    name: p.name,
    description: p.description ?? '',
    category: p.category.toLowerCase(),
    unit_cost_cents: p.internalUnitCost === null ? 0 : Number((p.internalUnitCost * 100).toFixed(4)),
  }
}

export async function importItems(client: JobberClient, db: Db) {
  const products = await pullAll((after) => client.listProducts(after))
  const { data, error } = await db.rpc('import_jobber_items', { p_items: products.map(toItemRow) })
  if (error) throw new Error(`Could not save the items: ${error.message}`)
  return {
    imported: data[0].imported,
    skippedExisting: data[0].skipped,
    missingCost: products.filter((p) => p.internalUnitCost === null).length,
  }
}

export async function syncCustomers(client: JobberClient, db: Db) {
  const customers = await pullAll((after) => client.listCustomers(after))
  // Never read an empty reply as "every customer was deleted in Jobber" (the database refuses it too).
  if (customers.length === 0) throw new Error('Jobber returned no customers, so nothing was changed')
  const { data, error } = await db.rpc('apply_customer_sync', {
    p_customers: customers.map((c) => ({
      jobber_id: c.id,
      name: c.name,
      company_name: c.companyName,
      email: c.email,
      phone: c.phone,
      is_archived: c.isArchived,
      ...(c.details && { details: customerDetailsRow(c.details) }),
    })),
    p_properties: customers.flatMap((c) =>
      c.properties.map((p) => ({
        jobber_id: p.id,
        customer_jobber_id: c.id,
        street1: p.street1,
        street2: p.street2,
        city: p.city,
        province: p.province,
        postal_code: p.postalCode,
        country: p.country,
        ...(p.details && { details: { name: p.details.name, is_billing: p.details.isBilling, custom_fields: p.details.customFields, jobber_url: p.details.url } }),
      })),
    ),
  })
  if (error) throw new Error(`Could not save the customers: ${error.message}`)
  return { ...data[0], detailsWarning: client.detailsWarning ?? null }
}

// The one place a Jobber customer's details become columns (apply_customer_sync reads them only when present).
export function customerDetailsRow(d: JobberCustomerDetails) {
  const b = d.billing
  return {
    first_name: d.firstName, last_name: d.lastName, is_company: d.isCompany, is_lead: d.isLead, lead_source: d.leadSource,
    emails: d.emails, phones: d.phones.map((p) => ({ number: p.number, label: p.label, primary: p.primary, sms_allowed: p.smsAllowed })),
    billing_street1: b?.street1 ?? '', billing_street2: b?.street2 ?? '', billing_city: b?.city ?? '',
    billing_province: b?.province ?? '', billing_postal_code: b?.postalCode ?? '', billing_country: b?.country ?? '',
    tags: d.tags, custom_fields: d.customFields, jobber_url: d.url, jobber_updated_at: d.updatedAt,
  }
}

type JobsPage = Awaited<ReturnType<JobberClient['listJobs']>>

// The one place a page of Jobber jobs becomes import_jobber_jobs rows.
// The "instructions" note has no created time in Jobber, so it takes the job's updatedAt.
export function toJobRows(page: Pick<JobsPage, 'nodes' | 'clientNotes'>) {
  // A job or note can come back twice (a note under both Job.notes and a visit): keep the first, or ON CONFLICT hits a row twice.
  const firstById = <T extends { jobber_id: string }>(rows: T[]) => rows.filter((r, i) => rows.findIndex((x) => x.jobber_id === r.jobber_id) === i)
  const jobs = firstById(page.nodes.map((j) => ({
    jobber_id: j.id, job_number: j.number, client_jobber_id: j.clientId, property_jobber_id: j.propertyId,
    title: j.title, status: j.status, start_at: j.startAt, end_at: j.endAt, completed_at: j.completedAt,
    total_cents: j.totalCents, instructions: j.instructions, jobber_url: j.url, jobber_updated_at: j.updatedAt,
  })))
  const notes = firstById([
    ...page.nodes.flatMap((j) => [
      ...(j.instructions.trim()
        ? [{ jobber_id: `instructions:${j.id}`, kind: 'instructions', job_jobber_id: j.id, client_jobber_id: null,
            body: j.instructions, author_name: '', created_at: j.updatedAt, jobber_url: j.url }]
        : []),
      ...j.notes.map((n) => ({ jobber_id: n.id, kind: n.kind, job_jobber_id: j.id, client_jobber_id: null,
        body: n.body, author_name: n.author, created_at: n.createdAt, jobber_url: n.url })),
    ]),
    ...Object.entries(page.clientNotes).flatMap(([clientId, ns]) =>
      ns.map((n) => ({ jobber_id: n.id, kind: 'customer', job_jobber_id: null, client_jobber_id: clientId,
        body: n.body, author_name: n.author, created_at: n.createdAt, jobber_url: n.url }))),
  ])
  return { jobs, notes }
}

export type JobRows = ReturnType<typeof toJobRows>

// One page of jobs and notes. A database refusal (e.g. Jobber renumbered a job) names the problem. `prepare` may change
// the rows before anything is written (the vault takes moved password lines out of Jobber's text).
export async function importJobsPage(client: JobberClient, db: Db, cursor: string | null, prepare?: (rows: JobRows) => Promise<JobRows>) {
  const page = await client.listJobs(cursor)
  const rows = toJobRows(page)
  const { jobs, notes } = prepare ? await prepare(rows) : rows
  const { data, error } = await db.rpc('import_jobber_jobs', { p_jobs: jobs, p_notes: notes })
  if (error) {
    const num = /\(number\)=\((\d+)\)/.exec(error.message)?.[1] ?? /#(\d+)/.exec(error.message)?.[1]
    throw new Error(`Could not save the jobs${num ? ` (job #${num})` : ''}: ${error.message}`)
  }
  return { imported: data[0].imported, nextCursor: page.nextCursor, total: page.total, skipped: page.skipped }
}

// Flattens a batch of Jobber job details into import_jobber_job_details RPC arguments.
// Only jobs actually returned in `details` appear in jobIds, so a job missing from Jobber's reply keeps its existing rows.
export function toDetailsRows(details: JobberJobDetails[]) {
  const firstById = <T extends { jobber_id: string }>(rows: T[]) => rows.filter((r, i) => rows.findIndex((x) => x.jobber_id === r.jobber_id) === i)
  const jobIds = [...new Set(details.map((d) => d.jobId).filter(Boolean))]
  const lineItems = firstById(
    details.flatMap((d) =>
      d.lineItems.map((li, i) => ({
        jobber_id: li.id,
        jobber_job_id: d.jobId,
        name: li.name,
        description: li.description,
        quantity: li.quantity,
        unit_price_cents: li.unitPriceCents,
        total_cents: li.totalCents,
        taxable: li.taxable,
        sort_order: i,
      })),
    ),
  )
  const visits = firstById(
    details.flatMap((d) =>
      d.visits.map((v) => ({
        jobber_id: v.id,
        jobber_job_id: d.jobId,
        title: v.title,
        status: v.status,
        start_at: v.startAt,
        end_at: v.endAt,
        completed_at: v.completedAt,
        assigned_names: v.assignees,
      })),
    ),
  )
  const timeEntries = firstById(
    details.flatMap((d) =>
      d.timeEntries.map((t) => ({
        jobber_id: t.id,
        jobber_job_id: d.jobId,
        user_name: t.userName,
        start_at: t.startAt,
        end_at: t.endAt,
        duration_minutes: t.minutes,
        note: t.note,
        visit_jobber_id: t.visitId,
      })),
    ),
  )
  const expenses = firstById(
    details.flatMap((d) =>
      d.expenses.map((x) => ({
        jobber_id: x.id,
        jobber_job_id: d.jobId,
        title: x.title,
        description: x.description,
        total_cents: x.totalCents,
        expense_date: x.date,
        entered_by: x.enteredBy,
      })),
    ),
  )
  const partial = Object.fromEntries(details.filter((d) => d.partial?.length).map((d) => [d.jobId, d.partial!]))
  return { jobIds, lineItems, visits, timeEntries, expenses, partial }
}

// One page of stored jobs (DETAILS_PAGE_SIZE = 2, highest job_number first) whose details are fetched and replaced.
export async function importDetailsPage(client: JobberClient, db: DetailsDb, afterNumber: number | null) {
  const countRes = await db.from('jobber_jobs').select('jobber_id', { count: 'exact', head: true })
  if (countRes.error) throw new Error(`Could not count Jobber jobs: ${countRes.error.message}`)
  const total = countRes.count ?? 0

  let q = db.from('jobber_jobs').select('jobber_id, job_number')
  if (afterNumber !== null) q = q.lt('job_number', afterNumber)
  const listRes = await q.order('job_number', { ascending: false }).limit(DETAILS_PAGE_SIZE + 1)
  if (listRes.error) throw new Error(`Could not list Jobber jobs: ${listRes.error.message}`)

  const rows = listRes.data ?? []
  const hasMore = rows.length > DETAILS_PAGE_SIZE
  const batch = rows.slice(0, DETAILS_PAGE_SIZE)
  if (batch.length === 0) {
    return { imported: 0, nextCursor: null as number | null, total, skipped: [] as string[], missing: [] as string[] }
  }

  const nextCursor = hasMore ? batch[batch.length - 1].job_number : null
  const { details, skipped, missing } = await client.listJobDetails(batch.map((j) => j.jobber_id))
  if (details.length === 0) {
    return { imported: 0, nextCursor, total, skipped, missing }
  }

  const { jobIds, lineItems, visits, timeEntries, expenses, partial } = toDetailsRows(details)
  const { data, error } = await db.rpc('import_jobber_job_details', {
    p_job_ids: jobIds,
    p_line_items: lineItems,
    p_visits: visits,
    p_time_entries: timeEntries,
    p_expenses: expenses,
    p_partial: partial,
  })
  if (error) throw new Error(`Could not save the job details: ${error.message}`)
  return { imported: data[0]?.jobs ?? 0, nextCursor, total, skipped, missing }
}
