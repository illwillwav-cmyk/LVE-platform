import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient } from '@/lib/jobber'
import { importItems } from '@/lib/jobber/sync'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { createAdminClient } from '@/lib/supabase/admin'

export async function POST() {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  let counts
  try {
    // Data is written with the caller's own session, so RLS applies.
    counts = await importItems(getJobberClient(), supabase)
  } catch (e) {
    // Messages from lib/jobber never contain tokens.
    const message = e instanceof Error ? e.message : 'unknown error'
    return NextResponse.json({ error: message }, { status: e instanceof JobberReauthRequired ? 409 : 502 })
  }
  const { error } = await createAdminClient()
    .from('jobber_connection')
    .update({ items_imported_at: new Date().toISOString() })
    .eq('id', true)
  if (error) return NextResponse.json({ error: `Items imported, but the time was not recorded (${error.code})` }, { status: 500 })
  return NextResponse.json(counts)
}
