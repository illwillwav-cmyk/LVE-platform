import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient } from '@/lib/jobber'
import { syncCustomersStep } from '@/lib/jobber/auto-sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { createAdminClient } from '@/lib/supabase/admin'
import { viewingAsRefusal } from '@/lib/view-as'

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
  const admin = createAdminClient()
  // Takes the 5-minute lease, and unless forced only when the last sync is over 15 minutes old.
  const { data: claimed, error } = await admin.rpc('claim_jobber_sync', { p_force: body?.force === true })
  if (error) return NextResponse.json({ error: `Could not start the sync (${error.code})` }, { status: 500 })
  if (!claimed) return NextResponse.json({ skipped: true })

  let reply: NextResponse
  let patch: { customers_synced_at?: string; last_sync_error: string | null }
  try {
    // Data is written with the caller's own session, so RLS applies.
    // The same step the automatic sync (netlify/functions/jobber-sync.mts) runs.
    const step = await syncCustomersStep(getJobberClient(), supabase)
    reply = NextResponse.json(step.result)
    patch = step.patch
  } catch (e) {
    // Messages from lib/jobber never contain tokens.
    const message = e instanceof Error ? e.message : 'unknown error'
    reply = NextResponse.json({ error: message }, { status: e instanceof JobberReauthRequired ? 409 : 502 })
    patch = { last_sync_error: message }
  }
  // Always free the lease, so the next pull can recover.
  const saved = await admin.from('jobber_connection').update({ ...patch, sync_started_at: null }).eq('id', true)
  if (saved.error) return NextResponse.json({ error: `Could not record the sync (${saved.error.code})` }, { status: 500 })
  return reply
}
