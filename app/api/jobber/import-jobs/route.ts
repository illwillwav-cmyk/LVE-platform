import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient } from '@/lib/jobber'
import { importJobsPage } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { createAdminClient } from '@/lib/supabase/admin'
import { restripJobberNotes, stripIncoming } from '@/lib/vault-strip'
import { viewingAsRefusal } from '@/lib/view-as'

const KIND_WORDS: Record<string, string> = { customer: 'customer notes', visit: 'visit notes', job: 'job notes' }

// One page of the all-jobs import per call; the Settings tab loops until `done`. Customers are synced by the tab first,
// through /api/jobber/sync, so each request stays inside the function time limit.
export async function POST(request: Request) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  // View as is read only: no pushing to or pulling from Jobber while viewing as someone.
  const viewing = await viewingAsRefusal()
  if (viewing) return NextResponse.json({ error: viewing.message }, { status: 409 })
  const body = await request.json().catch(() => ({}))
  const restart = body?.restart === true
  const admin = createAdminClient()
  // Forced: pages follow each other within the 15 minute freshness window; the lease still blocks overlap.
  const { data: claimed, error } = await admin.rpc('claim_jobber_sync', { p_force: true })
  if (error) return NextResponse.json({ error: `Could not start the import (${error.code})` }, { status: 500 })
  if (!claimed) return NextResponse.json({ busy: true })

  let reply: NextResponse
  let patch: Record<string, string | null>
  try {
    const conn = await admin.from('jobber_connection').select('jobs_cursor').single()
    // With no saved cursor this is a fresh run from the first page (a re-run only updates changed jobs).
    if (conn.error) throw new Error('Could not read where the import left off; nothing was imported')
    const cursor = restart ? null : (conn.data?.jobs_cursor ?? null)
    const client = getJobberClient()
    // Passwords the office moved into the vault come back from Jobber on every import: they are taken out of Jobber's
    // text before it is written, and stored notes are re-stripped after the page as a backstop.
    const page = await importJobsPage(client, supabase, cursor, (rows) => stripIncoming(admin, rows))
    await restripJobberNotes(admin)
    const done = page.nextCursor === null
    reply = NextResponse.json({ imported: page.imported, done, total: page.total, cursor: page.nextCursor, skipped: page.skipped })
    patch = {
      jobs_cursor: page.nextCursor,
      ...(done && { jobs_synced_at: new Date().toISOString() }),
      last_sync_error: page.skipped.length ? `Imported without: ${page.skipped.map((k) => KIND_WORDS[k] ?? k).join(', ')}` : null,
    }
  } catch (e) {
    // The cursor stays where it was, so the next call retries this page.
    const message = e instanceof Error ? e.message : 'unknown error'
    reply = NextResponse.json({ error: message }, { status: e instanceof JobberReauthRequired ? 409 : 502 })
    patch = { last_sync_error: message, ...(restart && { jobs_cursor: null }) }
  }
  // Free the lease and record the page. If this update rejects the lease stays held; claim_jobber_sync lets it go after 5 minutes.
  try {
    const saved = await admin.from('jobber_connection').update({ ...patch, sync_started_at: null }).eq('id', true)
    if (saved.error) return NextResponse.json({ error: `Could not record the import (${saved.error.code})` }, { status: 500 })
  } catch {
    return NextResponse.json({ error: 'Could not record the import' }, { status: 500 })
  }
  return reply
}
