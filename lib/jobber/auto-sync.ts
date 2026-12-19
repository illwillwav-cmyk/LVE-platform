// Server only: the automatic Jobber sync (netlify/functions/jobber-sync.mts) and the customer step it shares with
// /api/jobber/sync. Relative imports only: the Netlify function bundles this file.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../database.types'
import type { JobberClient } from './client'
import { importDetailsPage, importJobsPage, syncCustomers, type JobRows } from './sync'

type Db = SupabaseClient<Database>
type Conn = Database['public']['Tables']['jobber_connection']['Row']
type Patch = Database['public']['Tables']['jobber_connection']['Update']
type Progress = Pick<Conn, 'customers_synced_at' | 'jobs_cursor' | 'jobs_synced_at' | 'details_cursor' | 'details_synced_at'>

// Same words as app/api/jobber/import-jobs.
const KIND_WORDS: Record<string, string> = { customer: 'customer notes', visit: 'visit notes', job: 'job notes' }

// Customers sync and what to record about it. When Jobber refused the detail fields, say so (the saved details are kept).
export async function syncCustomersStep(client: JobberClient, db: Pick<Db, 'rpc'>) {
  const result = await syncCustomers(client, db)
  const patch = { customers_synced_at: new Date().toISOString(),
    last_sync_error: result.detailsWarning ? `Synced without contact details: ${result.detailsWarning}` : null }
  return { result, patch }
}

const t = (iso: string | null) => (iso ? Date.parse(iso) : 0)
const HOUR = 3_600_000

// What to pull next, read off the saved cursors and finish times. The jobs list (schedule and status) is re-read once it
// is over an hour old, customers once a day just before it; job details (about 1,000 pages) go round all the time on
// whatever is left. `jobsTurn` false gives details their share while a long jobs pass is going.
// The Settings buttons share these cursors, so a manual import and the automatic one carry on from each other.
export function nextStep(c: Progress, now: number, jobsTurn = true) {
  if (jobsTurn) {
    if (c.jobs_cursor) return { phase: 'jobs' as const, cursor: c.jobs_cursor }
    if (now - t(c.customers_synced_at) > 24 * HOUR) return { phase: 'customers' as const }
    if (now - t(c.jobs_synced_at) > HOUR) return { phase: 'jobs' as const, cursor: null }
  }
  return { phase: 'details' as const, cursor: c.details_cursor }
}

// Does as many steps as fit in the time budget (a scheduled function gets 30 s), saving progress after each: the first two
// thirds go to customers and the jobs list when due, the rest to job details. Stops when a details round finishes. Data is written with the secret-key client, so it runs without anyone signed in.
export async function runAutoSync(admin: Db, client: () => JobberClient, opts: {
  stripIncoming: (rows: JobRows) => Promise<JobRows>; restrip: () => Promise<unknown>; budgetMs?: number; now?: () => number
}) {
  const now = opts.now ?? Date.now
  const start = now()
  const read = await admin.from('jobber_connection')
    .select('account_id, needs_reauth, customers_synced_at, jobs_cursor, jobs_synced_at, details_cursor, details_synced_at').single()
  if (read.error) throw new Error(`Could not read the Jobber connection (${read.error.code})`)
  if (read.data.account_id === null) return { skipped: 'Jobber is not connected' }
  if (read.data.needs_reauth) return { skipped: 'Jobber needs to be reconnected' }
  // The Settings buttons' 5-minute lease, so an automatic run and a manual import never overlap.
  const claim = await admin.rpc('claim_jobber_sync', { p_force: true })
  if (claim.error) throw new Error(`Could not start the sync (${claim.error.code})`)
  if (!claim.data) return { skipped: 'Another Jobber sync is running' }

  const conn: Progress = { ...read.data }
  const save = async (patch: Patch) => {
    const { error } = await admin.from('jobber_connection').update(patch).eq('id', true)
    if (error) throw new Error(`Could not record the sync (${error.code})`)
    Object.assign(conn, patch)
  }
  const steps: string[] = []
  let error: string | null = null
  try {
    const jobber = client()
    const budget = opts.budgetMs ?? 20_000
    while (now() - start < budget) {
      const step = nextStep(conn, Date.now(), now() - start < (budget * 2) / 3)
      try {
        if (step.phase === 'customers') {
          await save((await syncCustomersStep(jobber, admin)).patch)
        } else if (step.phase === 'jobs') {
          const page = await importJobsPage(jobber, admin, step.cursor, opts.stripIncoming)
          await opts.restrip()
          if (page.nextCursor !== null && page.nextCursor === step.cursor) throw new Error('The Jobber import is not moving forward')
          await save({ jobs_cursor: page.nextCursor, ...(page.nextCursor === null && { jobs_synced_at: new Date().toISOString() }),
            last_sync_error: page.skipped.length ? `Imported without: ${page.skipped.map((k) => KIND_WORDS[k] ?? k).join(', ')}` : null })
        } else {
          const page = await importDetailsPage(jobber, admin, step.cursor)
          if (page.nextCursor !== null && page.nextCursor === step.cursor) throw new Error('The Jobber import is not moving forward')
          await save({ details_cursor: page.nextCursor, ...(page.nextCursor === null && { details_synced_at: new Date().toISOString() }),
            last_sync_error: page.skipped.length ? `Imported without: ${page.skipped.join(', ')}` : null })
          if (page.nextCursor === null) { steps.push(step.phase); break }   // one details round per run at most
        }
        steps.push(step.phase)
      } catch (e) {
        // Messages from lib/jobber never contain tokens. The cursor stays, so the next run retries this page.
        error = e instanceof Error ? e.message : 'unknown error'
        await save({ last_sync_error: error })
        break
      }
    }
  } finally {
    // Always free the lease; if this write fails, claim_jobber_sync lets it go after 5 minutes.
    await admin.from('jobber_connection').update({ sync_started_at: null }).eq('id', true)
  }
  return { steps, error }
}
