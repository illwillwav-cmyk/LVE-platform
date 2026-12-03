// Crew-safe: time on site as a tech's screens read and write it. Imports lib/paging, lib/az-clock and types only.
// No money, no rate, anywhere in this file.
import type { SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, azMidnight, PHOENIX, phoenixDay } from './az-clock'
import type { Database } from './database.types'
import type { ReportRow } from './field-log'
import { fetchAll } from './paging'

export type TimeEntry = Database['public']['Tables']['time_entries']['Row']
type Span = Pick<TimeEntry, 'started_at' | 'ended_at'>

export const MAX_ENTRY_HOURS = 16
export const myOpenEntryKey = ['my', 'open-entry'] as const
export const myTimeKey = (jobId: string) => ['my', 'time', jobId] as const

const HOUR = 3_600_000
const pad = (n: number) => String(n).padStart(2, '0')
const round2 = (n: number) => Math.round(n * 100) / 100
const ms = (iso: string) => new Date(iso).getTime()

// 'YYYY-MM-DD' on Arizona's calendar, whatever zone this device is in.
export const localDay = (iso: string): string => phoenixDay(new Date(iso))

// Still open and started more than 16 hours ago: a forgotten check-out.
export function isStale(e: Span, now: Date): boolean {
  return e.ended_at === null && now.getTime() - ms(e.started_at) > MAX_ENTRY_HOURS * HOUR
}

// Closed: end − start. Open: now − start. Stale: 0, because no hours are ever invented. Hours, 2 decimals.
export function entryHours(e: Span, now: Date): number {
  if (isStale(e, now)) return 0
  return round2(Math.max(0, (e.ended_at ? ms(e.ended_at) : now.getTime()) - ms(e.started_at)) / HOUR)
}

// A visit belongs to the local day it started, past midnight or not.
export function hoursOn(entries: Span[], day: string, now: Date): number {
  return round2(entries.filter((e) => localDay(e.started_at) === day).reduce((sum, e) => sum + entryHours(e, now), 0))
}

// Nearest quarter hour; anything that rounds to 0 leaves the box empty.
export function prefillHours(h: number): number | null {
  return Math.round(h * 4) / 4 || null
}

// More than a quarter of an hour apart (the sliver keeps 4.75 − 4.5 from tripping on floating point).
export function hoursDiffer(reported: number, checkedIn: number): boolean {
  return Math.abs(reported - checkedIn) > 0.25 + 1e-9
}

// '7 min', '2 h 05 min'
export function elapsedLabel(startedAt: string, now: Date): string {
  const min = Math.max(0, Math.floor((now.getTime() - ms(startedAt)) / 60_000))
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad(min % 60)} min`
}

const BEFORE_START = 'That is before you checked in.'
const NOT_YET = 'That time has not happened yet.'
const TOO_LONG = `A visit can be ${MAX_ENTRY_HOURS} hours at most. Ask the office to fix this one.`

// What is wrong with the time a tech says they left, before anything is sent.
export function leftAtProblem(e: Span, leftAt: Date, now: Date): string | null {
  if (leftAt.getTime() <= ms(e.started_at)) return BEFORE_START
  if (leftAt > now) return NOT_YET
  if (leftAt.getTime() - ms(e.started_at) > MAX_ENTRY_HOURS * HOUR) return TOO_LONG
  return null
}

export const CHECK_IN_REFUSED = 'You can’t check in here. You are no longer on this job. Ask the office.'
export const STALE_CHECK_OUT = `You checked in more than ${MAX_ENTRY_HOURS} hours ago. Enter the time you left.`
export const CLOCK_WRONG = 'Your phone’s clock looks wrong. Enter the time you left.'
export class AlreadyCheckedIn extends Error {
  constructor(public entry: TimeEntry) { super('You are still checked in on another job.') }
}

// Spread into the useMutation options of Check in, Check out and the leaving-time Save, and of nothing else. 'always'
// means TanStack Query never pauses these while offline (its default would send them on reconnect, and the database
// would stamp that later moment); they run, fail at once and show Retry. Every other tech save may wait.
export const TIME_MUTATION = { networkMode: 'always', retry: false } as const
export const TIME_TIMEOUT_MS = 15000   // a dead connection is an error in 15 s, not a spinner

// The exclusion constraint allows one open entry per person, so there is at most one row.
export async function fetchMyOpenEntry(db: SupabaseClient<Database>, userId: string): Promise<TimeEntry | null> {
  const { data, error } = await db.from('time_entries').select('*').eq('user_id', userId).is('ended_at', null).maybeSingle()
  if (error) throw error
  return data
}

// This tech, this job, started in the last 9 days (the daily report reaches 7 back), newest first.
export async function fetchMyTime(db: SupabaseClient<Database>, jobId: string, userId: string): Promise<TimeEntry[]> {
  const since = new Date(Date.now() - 9 * 24 * HOUR).toISOString()
  return fetchAll((from, to) => db.from('time_entries').select('*').eq('job_id', jobId).eq('user_id', userId).gte('started_at', since)
    .order('started_at', { ascending: false }).order('id').range(from, to))
}

export type LocationStatus = 'ok' | 'denied' | 'unavailable' | 'timeout'
export interface GeoCapture {
  lat: number | null
  lng: number | null
  accuracy_m: number | null
  status: LocationStatus
}

// Best-effort GPS capture on clock-in/clock-out. Never blocks check-in if denied or indoors.
export async function captureLocation(timeoutMs = 8000): Promise<GeoCapture> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { lat: null, lng: null, accuracy_m: null, status: 'unavailable' }
  }
  return new Promise<GeoCapture>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy_m: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          status: 'ok',
        }),
      (err) => {
        const status: LocationStatus =
          err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable'
        resolve({ lat: null, lng: null, accuracy_m: null, status })
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    )
  })
}

export function mapsLink(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (lat == null || lng == null) return null
  return `https://www.google.com/maps?q=${lat},${lng}`
}

// Accepts "1001", "J-1001", "j-1001-2", "1001-2" -> { jobNumber: 1001, phaseNo: 2 | null }
export function parseJobNumberInput(raw: string): { jobNumber: number; phaseNo: number | null } | null {
  const cleaned = raw.trim().toUpperCase().replace(/^J-?/, '')
  const m = cleaned.match(/^(\d+)(?:-(\d+))?$/)
  if (!m) return null
  const jobNumber = Number(m[1])
  const phaseNo = m[2] ? Number(m[2]) : null
  if (!Number.isInteger(jobNumber) || jobNumber <= 0) return null
  if (phaseNo !== null && (!Number.isInteger(phaseNo) || phaseNo <= 0)) return null
  return { jobNumber, phaseNo }
}

// Sends its id, the job, task and optional best-effort GPS: the database stamps who and when. A retry with the same id
// is one entry.
export async function checkIn(
  db: SupabaseClient<Database>,
  userId: string,
  a: { id: string; jobId: string; taskId: string | null; geo?: GeoCapture },
): Promise<TimeEntry> {
  const lost = 'Couldn’t check in. Check your connection and try again.'
  const geo = a.geo
  const { data, error } = await db.from('time_entries')
    // user_id is required by the generated type; the guard trigger sets it to the caller before anything checks it
    .insert({
      id: a.id,
      job_id: a.jobId,
      task_id: a.taskId,
      ...(geo ? {
        checkin_lat: geo.lat,
        checkin_lng: geo.lng,
        checkin_accuracy_m: geo.accuracy_m,
        checkin_location_status: geo.status,
      } : {}),
    } as Database['public']['Tables']['time_entries']['Insert'])
    .select().abortSignal(AbortSignal.timeout(TIME_TIMEOUT_MS)).single()
  if (!error) return data
  if (error.code === '42501') throw new Error(CHECK_IN_REFUSED)
  if (error.code !== '23505' && error.code !== '23P01') throw new Error(lost)   // a request that never arrived has no code
  const open = await fetchMyOpenEntry(db, userId).catch(() => { throw new Error(lost) })
  if (open?.id === a.id) return open   // the earlier try landed
  // The earlier try landed and that visit was closed before the page saw it open: it is done, never a second visit.
  const mine = await db.from('time_entries').select('*').eq('id', a.id).abortSignal(AbortSignal.timeout(TIME_TIMEOUT_MS)).maybeSingle()
  if (mine.error) throw new Error(lost)
  if (mine.data) return mine.data
  if (open) throw new AlreadyCheckedIn(open)
  throw new Error('Couldn’t check in. Try again.')
}

// Tech types any open (active) job number to clock in immediately with best-effort GPS.
export async function checkInByJobNumber(
  db: SupabaseClient<Database>,
  userId: string,
  a: { id: string; input: string; geo?: GeoCapture },
): Promise<TimeEntry> {
  const parsed = parseJobNumberInput(a.input)
  if (!parsed) throw new Error('Enter a valid job number (e.g. 1001 or J-1001-2).')
  const lost = 'Couldn’t check in. Check your connection and try again.'
  const geo = a.geo
  const { data, error } = await db.rpc('clock_in_by_job_number', {
    p_entry_id: a.id,
    p_job_input: a.input.trim(),
    ...(geo ? {
      p_lat: geo.lat ?? undefined,
      p_lng: geo.lng ?? undefined,
      p_accuracy_m: geo.accuracy_m ?? undefined,
      p_location_status: geo.status,
    } : {}),
  }).abortSignal(AbortSignal.timeout(TIME_TIMEOUT_MS))
  if (!error && data) return data
  if (error?.code === 'P0002' || error?.code === '22023' || error?.code === '42501') throw new Error(error.message)
  if (error?.code === '23505' || error?.code === '23P01') {
    const open = await fetchMyOpenEntry(db, userId).catch(() => { throw new Error(lost) })
    if (open?.id === a.id) return open
    if (open) throw new AlreadyCheckedIn(open)
  }
  throw new Error(error?.message || lost)
}

// The id kept for a Retry is spent once the entry it made is seen open (the try landed although its answer was lost):
// that id can only collide with its own entry, so the next check-in needs a new one.
export const keptCheckIn = <A extends { id: string }>(attempt: A | null, openEntry: { id: string } | null): A | null =>
  attempt && openEntry?.id === attempt.id ? null : attempt

// No leaving time = the database's clock. Told apart by what the refusal names, never lumped together.
export async function checkOut(
  db: SupabaseClient<Database>,
  entryId: string,
  leftAt?: Date,
  geo?: GeoCapture,
): Promise<TimeEntry> {
  const signal = AbortSignal.timeout(TIME_TIMEOUT_MS)
  const lost = 'Couldn’t check out. Check your connection and try again.'
  const { data, error } = await db.rpc('check_out', {
    p_entry_id: entryId,
    ...(leftAt && { p_left_at: leftAt.toISOString() }),
    ...(geo?.lat != null && { p_lat: geo.lat }),
    ...(geo?.lng != null && { p_lng: geo.lng }),
    ...(geo?.accuracy_m != null && { p_accuracy_m: geo.accuracy_m }),
  }).abortSignal(signal)
  if (error) {
    if (error.code !== '23514') throw new Error(lost)
    if (error.message.includes('future')) throw new Error(NOT_YET)
    if (error.message.includes('time_entries_end_after_start')) throw new Error(BEFORE_START)
    if (error.message.includes('time_entries_max_length')) throw new Error(leftAt ? TOO_LONG : STALE_CHECK_OUT)
    throw new Error('Couldn’t check out. Try again.')
  }
  if (data?.id) return data
  // Nothing changed: the entry is not open, or not there. An earlier try may have landed.
  const found = await db.from('time_entries').select('*').eq('id', entryId).abortSignal(signal).maybeSingle()
  if (found.error) throw new Error(lost)
  if (!found.data) throw new Error('This check-in no longer exists. Ask the office.')
  if (!found.data.ended_at) throw new Error('Couldn’t check out. Try again.')
  return found.data
}

// The Check out button. A first try is the database's clock, so no phone clock is involved. A Retry sends the moment
// of the FIRST tap: a check-out that could not be sent at 3 pm and goes through at 6 pm records 3 pm.
export async function checkOutTap(
  db: SupabaseClient<Database>,
  entryId: string,
  tappedAt: Date,
  firstTry: boolean,
  geo?: GeoCapture,
): Promise<TimeEntry> {
  if (firstTry) return checkOut(db, entryId, undefined, geo)
  return checkOut(db, entryId, tappedAt, geo).catch((e: Error) => {
    throw e.message === NOT_YET ? new Error(CLOCK_WRONG) : e   // the tap was in the past, so only the phone's clock can be ahead
  })
}

// What the tech reads on an entry the office touched. Only an entry the office ADDED can have corrected_at with no
// reason: the database demands a reason for any later change.
export function officeTag(e: Pick<TimeEntry, 'corrected_at' | 'correction_note'>): string | null {
  if (!e.corrected_at) return null
  const reason = e.correction_note.trim()
  return reason ? `Corrected by the office: ${reason}` : 'Entered by the office'
}

export async function setEntryTask(db: SupabaseClient<Database>, entryId: string, taskId: string | null): Promise<void> {
  const { data, error } = await db.from('time_entries').update({ task_id: taskId }).eq('id', entryId).select('id')
  if (error) throw new Error(error.message, { cause: error })   // the database's own words: 'that task is not yours'
  if (!data?.length) throw new Error('This check-in is no longer open.')
}

// ── The office's side: time per job and per day, corrections. Called only from office screens; row-level security
// refuses a tech anyway. Still no money here.

export type TimeChange = Database['public']['Tables']['time_entry_changes']['Row']
export const jobTimeKey = (jobId: string) => ['time', 'job', jobId] as const
export const dayTimeKey = (day: string) => ['time', 'day', day] as const

// '7:02 am' and 'Tue 12 Nov', on Arizona's clock and calendar (\s: some locales put a narrow space before am)
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { timeZone: PHOENIX, hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(/\s/g, ' ')
export const dayName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { timeZone: PHOENIX, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
// '4.5 h': hours are never printed through lib/money
export const hoursText = (h: number) => `${round2(h)} h`

// Oldest first.
export async function fetchJobTime(db: SupabaseClient<Database>, jobId: string): Promise<TimeEntry[]> {
  return fetchAll((from, to) => db.from('time_entries').select('*').eq('job_id', jobId).order('started_at').order('id').range(from, to))
}

export type DayEntry = TimeEntry & { job: { id: string; job_number: number; phase_no: number | null; title: string } }
// entries: every entry that started on that Arizona day, all techs, all jobs, plus one still on site from before that
// day (checked in at 10 pm, still there at 1 am). notCheckedOut: every stale entry (no end, over 16 h) that started
// before that day, however long ago, so a forgotten check-out stays in the office's face.
export async function fetchDayTime(db: SupabaseClient<Database>, day: string, now = new Date()): Promise<{ entries: DayEntry[]; notCheckedOut: DayEntry[] }> {
  const from = azMidnight(day)   // Arizona's midnight, whatever zone this device is in
  const to = azMidnight(addCalendarDays(day, 1))
  const all = () => db.from('time_entries').select('*, job:jobs(id, job_number, phase_no, title)').order('started_at').order('id')
  const [entries, earlier] = await Promise.all([
    fetchAll((a, b) => all().gte('started_at', from.toISOString()).lt('started_at', to.toISOString()).range(a, b)),
    fetchAll((a, b) => all().is('ended_at', null).lt('started_at', from.toISOString()).range(a, b)),
  ])
  const isToday = from <= now && now < to   // a future or past day never shows today's carried-over visits
  const onSite = isToday ? earlier.filter((e) => !isStale(e, now)) : []
  return { entries: [...onSite, ...entries], notCheckedOut: earlier.filter((e) => isStale(e, now)) }
}

export interface DayRow { day: string; userId: string; userName: string; onSite: number; reported: number | null; differs: boolean; open: boolean; stale: boolean; entries: TimeEntry[] }
// One row per (local day of start, person), newest day first, then name. A report with no check-in that day still
// makes a row (on site 0, differs).
export function dayRows(entries: TimeEntry[], reports: Pick<ReportRow, 'author_id' | 'author_name' | 'report_date' | 'hours'>[], now: Date): DayRow[] {
  const rows = new Map<string, DayRow>()
  const row = (day: string, userId: string, userName: string) => {
    const key = `${day} ${userId}`
    if (!rows.has(key)) rows.set(key, { day, userId, userName, onSite: 0, reported: null, differs: false, open: false, stale: false, entries: [] })
    return rows.get(key)!
  }
  for (const e of entries) {
    const r = row(localDay(e.started_at), e.user_id, e.user_name)
    r.entries.push(e)
    r.open ||= e.ended_at === null
    r.stale ||= isStale(e, now)
  }
  for (const p of reports) {
    const r = row(p.report_date, p.author_id, p.author_name)
    r.reported = round2((r.reported ?? 0) + p.hours)
  }
  for (const r of rows.values()) {
    r.onSite = hoursOn(r.entries, r.day, now)
    r.differs = r.reported !== null && hoursDiffer(r.reported, r.onSite)
  }
  return [...rows.values()].sort((a, b) => b.day.localeCompare(a.day) || a.userName.localeCompare(b.userName) || a.userId.localeCompare(b.userId))
}

export interface EntryEdit { jobId: string; userId: string; start: Date; end: Date | null; taskId: string | null; reason: string }
export const TIME_OVERLAP = 'That overlaps another check-in for the same person.'

// What is wrong with what the office typed, before anything is sent. `before` is the entry being changed, null for a new one.
export function entryProblem(e: EntryEdit, before: TimeEntry | null, now: Date): string | null {
  if (e.end && e.end <= e.start) return 'End must be after start.'
  if (e.end && e.end.getTime() - e.start.getTime() > MAX_ENTRY_HOURS * HOUR) return `A visit can be ${MAX_ENTRY_HOURS} hours at most.`
  if (e.start > now || (e.end && e.end > now)) return NOT_YET
  const moved = before && timeChanges(e, before)
  if (moved && Object.keys(moved).length && !e.reason.trim()) return 'Say why (the tech will see it).'
  return null
}

// The job and the times the office really changed, to the millisecond the dialog can hold. The database keeps
// microseconds and compares exactly, so a time that was left alone must not be sent back at all.
function timeChanges(e: EntryEdit, before: TimeEntry): Pick<Database['public']['Tables']['time_entries']['Update'], 'job_id' | 'started_at' | 'ended_at'> {
  return {
    ...(e.jobId !== before.job_id && { job_id: e.jobId }),
    ...(e.start.getTime() !== ms(before.started_at) && { started_at: e.start.toISOString() }),
    ...((e.end?.getTime() ?? null) !== (before.ended_at ? ms(before.ended_at) : null) && { ended_at: e.end?.toISOString() ?? null }),
  }
}

const saved = (error: { code?: string; message: string } | null) => {
  if (error) throw new Error(error.code === '23P01' ? TIME_OVERLAP : error.message)
}

// The database tags it for the tech: "Entered by the office", or "Corrected by the office: <reason>" with a reason.
// `id` is made by the dialog and kept while what it sends is unchanged, so a Save retried after a lost answer is the
// entry already saved (the primary key refuses it, 23505) rather than an overlap with itself.
export async function addEntry(db: SupabaseClient<Database>, id: string, e: EntryEdit): Promise<void> {
  const { error } = await db.from('time_entries').insert({ id, job_id: e.jobId, user_id: e.userId, started_at: e.start.toISOString(),
    ended_at: e.end?.toISOString() ?? null, task_id: e.taskId, correction_note: e.reason.trim() })
  if (error?.code === '23505') return
  saved(error)
}

// Sends only what the office changed from `before` (the entry as the dialog opened it). Whatever was left alone keeps
// what the database holds now: its microseconds, and a check-out or a task the tech set while the dialog was open.
export async function saveEntry(db: SupabaseClient<Database>, id: string, e: EntryEdit, before: TimeEntry): Promise<void> {
  const reason = e.reason.trim()
  // no reason typed (only the task changed): the reason already on the entry stays
  const patch = { ...timeChanges(e, before), ...(e.taskId !== before.task_id && { task_id: e.taskId }), ...(reason && { correction_note: reason }) }
  if (!Object.keys(patch).length) return
  const { data, error } = await db.from('time_entries').update(patch).eq('id', id).select('id')
  saved(error)
  if (!data?.length) throw new Error('This entry no longer exists')
}

export async function deleteEntry(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.from('time_entries').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// Newest first. The history outlives a deleted entry.
export async function fetchEntryChanges(db: SupabaseClient<Database>, entryId: string): Promise<TimeChange[]> {
  const { data, error } = await db.from('time_entry_changes').select('*').eq('time_entry_id', entryId).order('created_at', { ascending: false }).order('id')
  if (error) throw error
  return data
}

// 'Dana added this entry', 'Dana changed the start from 7:02 am to 6:00 am; the end from …'
export function describeChange(c: TimeChange): string {
  const who = c.changed_by_name || 'The office'
  if (c.action !== 'update') return `${who} ${c.action === 'insert' ? 'added' : 'deleted'} this entry`
  const [was, is] = [c.old_row, c.new_row] as Partial<TimeEntry>[]
  const parts = (['started_at', 'ended_at'] as const).flatMap((column) => {
    const [a, b] = [was[column], is[column]]
    if (a === b) return []
    // the day is named only when the time moved to another day
    const say = (iso: string | null | undefined, other: string | null | undefined) =>
      !iso ? 'still on site' : other && localDay(other) !== localDay(iso) ? `${dayName(iso)} ${clock(iso)}` : clock(iso)
    return [`the ${column === 'started_at' ? 'start' : 'end'} from ${say(a, b)} to ${say(b, a)}`]
  })
  if (was.job_id !== is.job_id) parts.push('the job')
  return `${who} changed ${parts.join('; ') || 'the task or the reason'}`
}
