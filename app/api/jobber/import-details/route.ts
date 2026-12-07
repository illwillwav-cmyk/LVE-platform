import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient } from '@/lib/jobber'
import { importDetailsPage } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { createAdminClient } from '@/lib/supabase/admin'
import { viewingAsRefusal } from '@/lib/view-as'

// One page of Jobber job details per call (DETAILS_PAGE_SIZE = 2 stored jobs, highest job_number first).
// Settings loops until `done`, taking the same claim_jobber_sync lease as import-jobs.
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
  const { data: claimed, error } = await admin.rpc('claim_jobber_sync', { p_force: true })
  if (error) return NextResponse.json({ error: `Could not start the details import (${error.code})` }, { status: 500 })
  if (!claimed) return NextResponse.json({ busy: true })

  let reply: NextResponse
  let patch: Record<string, string | number | null>
  try {
    const conn = await admin.from('jobber_connection').select('details_cursor').single()
    if (conn.error) throw new Error('Could not read where the details import left off; nothing was imported')
    const cursor = restart ? null : (conn.data?.details_cursor ?? null)
    const client = getJobberClient()
    const page = await importDetailsPage(client, supabase, cursor)
    const done = page.nextCursor === null
    reply = NextResponse.json({ imported: page.imported, done, total: page.total, cursor: page.nextCursor, skipped: page.skipped, missing: page.missing.length })
    patch = {
      details_cursor: page.nextCursor,
      ...(done && { details_synced_at: new Date().toISOString() }),
      last_sync_error: page.skipped.length ? `Imported without: ${page.skipped.join(', ')}` : null,
    }
  } catch (e) {
    // Keep the saved cursor so the next attempt retries this page.
    const message = e instanceof Error ? e.message : 'unknown error'
    reply = NextResponse.json({ error: message }, { status: e instanceof JobberReauthRequired ? 409 : 502 })
    patch = { last_sync_error: message, ...(restart && { details_cursor: null }) }
  }
  try {
    const saved = await admin.from('jobber_connection').update({ ...patch, sync_started_at: null }).eq('id', true)
    if (saved.error) return NextResponse.json({ error: `Could not record the details import (${saved.error.code})` }, { status: 500 })
  } catch {
    return NextResponse.json({ error: 'Could not record the details import' }, { status: 500 })
  }
  return reply
}
