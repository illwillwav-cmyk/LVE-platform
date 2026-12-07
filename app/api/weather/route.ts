import { addCalendarDays, azMidnight, phoenixToday } from '@/lib/az-clock'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { medianPoint, nwsUserAgent, PHOENIX_OFFICE, roundPoint, summariseWeather, type Weather } from '@/lib/weather'

export const runtime = 'nodejs'

type Db = Awaited<ReturnType<typeof createClient>>
const CACHE_MS = 30 * 60_000
const RETRY_MS = 5 * 60_000   // after a failed refresh, wait this long before asking NWS again
const NWS_BUDGET_MS = 6000     // all NWS calls for one refresh share this, so the function ends well inside 10 s
// shortcut: per-instance memory, so each serverless instance asks NWS on its own; fine at a few dozen people.
// `pending` lets requests that arrive together share one refresh; `report` is the last good reading.
const cache = new Map<string, { at: number; report?: Weather; pending?: Promise<Weather> }>()

// The field weather strip (docs/superpowers/specs/2026-12-06-lve-field-weather-design.md): today's weather at the
// signed-in person's first visit today, else the job they are checked in on, else the office. Only the rounded
// coordinates go to the National Weather Service; the browser never calls it.
export async function GET() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return new Response(null, { status: 401 })
  const where = (await siteFor(db, user.id).catch(() => null)) ?? { place: 'Phoenix office', ...PHOENIX_OFFICE }
  const point = roundPoint(where.lat, where.lon) ?? roundPoint(PHOENIX_OFFICE.lat, PHOENIX_OFFICE.lon)!
  const report = await reading(point.lat, point.lon)
  // NWS down: the last reading is still better than nothing, and it carries its own "updated" time
  if (!report) return Response.json({ error: 'Weather unavailable' }, { status: 502 })
  return Response.json({ ...report, place: where.place } satisfies Weather, { headers: { 'Cache-Control': 'private, no-store' } })
}

async function reading(lat: number, lon: number): Promise<Weather | undefined> {
  const key = `${lat},${lon}`
  let hit = cache.get(key)
  if (!hit) cache.set(key, (hit = { at: 0 }))
  if (Date.now() - hit.at <= CACHE_MS) return hit.report   // fresh, or a recent failure still backing off
  const entry = hit
  entry.pending ??= fromNws(lat, lon)
    .then((report) => ((entry.report = report), (entry.at = Date.now()), report))
    .catch((e) => { entry.at = Date.now() - CACHE_MS + RETRY_MS; throw e })
    .finally(() => { entry.pending = undefined })
  return entry.pending.catch(() => entry.report)
}

// The person's site for today. The jobs are read with their own session (RLS proves they may see them); the site's
// point is the median of its check-in fixes, read with the secret key since a tech sees only their own check-ins.
// Accepted exception to site_summaries() being office-only: only the site name and a point rounded to ~1 km leave here.
async function siteFor(db: Db, userId: string): Promise<{ place: string; lat: number; lon: number } | null> {
  const today = phoenixToday()
  // One query with the date filter: a tech's whole assignment history would overflow an .in() URL.
  const [visit, open] = await Promise.all([
    db.from('job_schedules').select('job_id, job_schedule_assignees!inner(user_id)').eq('job_schedule_assignees.user_id', userId)
      .gte('starts_at', azMidnight(today).toISOString()).lt('starts_at', azMidnight(addCalendarDays(today, 1)).toISOString())
      .neq('status', 'cancelled').order('starts_at').limit(1).maybeSingle(),
    db.from('time_entries').select('job_id').eq('user_id', userId).is('ended_at', null).maybeSingle(),
  ])
  const admin = createAdminClient()
  for (const jobId of [visit.data?.job_id, open.data?.job_id]) {
    if (!jobId) continue
    const { data: job } = await db.from('jobs').select('id, property_id, customer_name').eq('id', jobId).maybeSingle()
    if (!job) continue
    const site = job.property_id
      ? (await admin.from('properties').select('name').eq('id', job.property_id).maybeSingle()).data
      : null
    const jobIds = job.property_id
      ? ((await admin.from('jobs').select('id').eq('property_id', job.property_id).order('created_at', { ascending: false }).limit(100)).data ?? []).map((j) => j.id)
      : [job.id]
    const { data: fixes } = await admin.from('time_entries').select('checkin_lat, checkin_lng').in('job_id', jobIds)
      .not('checkin_lat', 'is', null).not('checkin_lng', 'is', null).order('started_at', { ascending: false }).limit(200)
    const point = medianPoint((fixes ?? []).map((f) => ({ lat: f.checkin_lat!, lng: f.checkin_lng! })))
    if (point) return { place: site?.name || job.customer_name || 'Job site', ...point }
  }
  return null
}

async function nws<T>(url: string, signal: AbortSignal): Promise<T> {
  if (!url.startsWith('https://api.weather.gov/')) throw new Error('Not an NWS URL')   // the points answer names the next URLs
  const res = await fetch(url, {
    headers: { 'User-Agent': nwsUserAgent(process.env.LVE_EMAIL_FROM), Accept: 'application/geo+json' },
    signal,
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`NWS ${res.status}`)
  return res.json() as Promise<T>
}

async function fromNws(lat: number, lon: number): Promise<Weather> {
  const signal = AbortSignal.timeout(NWS_BUDGET_MS)
  const points = await nws<{ properties: { forecast: string; forecastHourly: string } }>(`https://api.weather.gov/points/${lat},${lon}`, signal)
  const [hourly, forecast, alerts] = await Promise.all([
    nws<Parameters<typeof summariseWeather>[1]>(points.properties.forecastHourly, signal),
    nws<Parameters<typeof summariseWeather>[2]>(points.properties.forecast, signal),
    // real alerts only: no Test/Exercise/System messages and no cancellations
    nws<Parameters<typeof summariseWeather>[3]>(`https://api.weather.gov/alerts/active?point=${lat},${lon}&status=actual&message_type=alert,update`, signal),
  ])
  return summariseWeather('', hourly, forecast, alerts, new Date())   // the place is the caller's, filled per request
}
