// Automatic Jobber sync (workflow audit 2026-12-19, #7): customers daily, the jobs list (schedule and status) whenever it
// is over an hour old, and job details on the time left, without anyone pressing import. Every 15 minutes from 6 am to
// 6 pm Arizona (13:00-00:45 UTC) and from 1 to 5 am overnight (08:00-11:45 UTC); Arizona is UTC-7 all year. Each run does
// about 20 seconds of work and saves where it stopped. A jobs pass (~200 pages) spans many runs; a details pass, days.
// It writes with the secret key: 20261209170000_jobber_scheduled_sync lets service_role through the import functions' office checks.
// Does nothing until Jobber is connected in Settings.
import { runAutoSync } from '../../lib/jobber/auto-sync'
import { createLiveJobberClient } from '../../lib/jobber/live'
import { createTokenManager, supabaseTokenStore } from '../../lib/jobber/tokens'
import { createAdminClient } from '../../lib/supabase/admin'
import { restripJobberNotes, stripIncoming } from '../../lib/vault-strip'

export default async function handler() {
  const admin = createAdminClient()
  const result = await runAutoSync(admin, () => createLiveJobberClient(createTokenManager(supabaseTokenStore(admin), fetch).getAccessToken), {
    // Passwords moved into the vault come back from Jobber every time: taken out before writing, as the Settings import does.
    stripIncoming: (rows) => stripIncoming(admin, rows),
    restrip: () => restripJobberNotes(admin),
  })
  console.log('jobber sync', result)
  return new Response(JSON.stringify(result), { status: 200 })
}

export const config = { schedule: '*/15 0,8-11,13-23 * * *' }
