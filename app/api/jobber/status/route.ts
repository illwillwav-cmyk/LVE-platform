import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { isJobberFake } from '@/lib/jobber'
import { createAdminClient } from '@/lib/supabase/admin'

export type JobberStatus = {
  connected: boolean
  accountName: string | null
  needsReauth: boolean
  itemsImportedAt: string | null
  customersSyncedAt: string | null
  jobsSyncedAt: string | null
  detailsSyncedAt: string | null
  lastSyncError: string | null
  jobsCursorSaved: boolean
  detailsCursorSaved: boolean
  fake: boolean
}

export async function GET() {
  try {
    await requireOffice()
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  // Explicit column list: the token columns are never selected here.
  const { data, error } = await createAdminClient()
    .from('jobber_connection')
    .select('account_id, account_name, needs_reauth, items_imported_at, customers_synced_at, jobs_synced_at, jobs_cursor, details_synced_at, details_cursor, last_sync_error')
    .single()
  if (error) return NextResponse.json({ error: `Could not read the Jobber connection (${error.code})` }, { status: 500 })
  return NextResponse.json({
    connected: data.account_id !== null,
    accountName: data.account_name,
    needsReauth: data.needs_reauth,
    itemsImportedAt: data.items_imported_at,
    customersSyncedAt: data.customers_synced_at,
    jobsSyncedAt: data.jobs_synced_at,
    detailsSyncedAt: data.details_synced_at,
    lastSyncError: data.last_sync_error,
    jobsCursorSaved: data.jobs_cursor !== null,
    detailsCursorSaved: data.details_cursor !== null,
    fake: isJobberFake(),
  } satisfies JobberStatus)
}
