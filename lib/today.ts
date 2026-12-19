// Crew-safe pure logic for the tech Today screen (/my). Imports zero money modules.
import { jobLabel } from '@/lib/job-common'
import { addDaysKey, toLocalDateKey, type ScheduleVisit } from '@/lib/schedule'
import { PHOENIX } from '@/lib/az-clock'
import type { MyJobCard, MyTaskRow } from '@/lib/tech'
import { localDay } from '@/lib/time'

export interface TodayCard {
  jobId: string
  scheduleId: string | null   // the visit's, for its crew; null for a job card with no visit
  jobLabel: string
  title: string
  address: string
  startsAt: string | null
  endsAt: string | null
  allDay: boolean
  phone: string | null
  contact: string
  current: boolean
  visitLabel: string   // the visit's own title, blank when it only repeats the job's
  notes: string        // the office's dispatch notes (gate code, lift, what to bring); only my own visits reach the phone
}

// Extracts a 10- or 11-digit phone number with any separators from free-form contact text, else null.
export function phoneFrom(contact: string): string | null {
  const matches = contact.match(/\+?\d[\d\s().-]{8,}\d/g)
  if (!matches) return null
  for (const m of matches) {
    const digits = m.replace(/\D/g, '')
    if (digits.length === 10 || digits.length === 11) return digits
  }
  return null
}

function visitFallsOnDay(v: ScheduleVisit, dayKey: string): boolean {
  const startDay = localDay(v.starts_at)
  if (startDay === dayKey) return true
  if (v.all_day) {
    const endDay = localDay(v.ends_at)
    return startDay <= dayKey && endDay >= dayKey
  }
  return false
}

function cardFromJob(job: MyJobCard, current: boolean): TodayCard {
  const contact = job.site_contact ?? ''
  return {
    jobId: job.id,
    scheduleId: null,
    jobLabel: jobLabel(job.job_number, job.phase_no),
    title: job.title,
    address: job.site_address,
    startsAt: null,
    endsAt: null,
    allDay: false,
    phone: phoneFrom(contact),
    contact,
    current,
    visitLabel: '',
    notes: '',
  }
}

function cardFromVisit(v: ScheduleVisit, fallbackJob: MyJobCard | undefined, current: boolean): TodayCard {
  const j = v.job!
  const contact = j.site_contact ?? fallbackJob?.site_contact ?? ''
  return {
    jobId: j.id,
    scheduleId: v.id,
    jobLabel: jobLabel(j.job_number, j.phase_no),
    title: j.title,
    address: j.site_address,
    startsAt: v.starts_at,
    endsAt: v.ends_at,
    allDay: v.all_day,
    phone: phoneFrom(contact),
    contact,
    current,
    visitLabel: v.title.trim() === j.title.trim() ? '' : v.title.trim(),
    notes: v.notes.trim(),
  }
}

// One card per job per day at its earliest visit. Checked-in job always wins `now`.
export function todayCards(
  visits: ScheduleVisit[],
  jobs: MyJobCard[],
  openJobId: string | null,
  now: Date,
): { now: TodayCard | null; later: TodayCard[]; tomorrow: TodayCard[]; otherJobs: MyJobCard[]; route: TodayCard[] } {
  const todayKey = toLocalDateKey(now)
  const tomorrowKey = addDaysKey(todayKey, 1)
  const jobsById = new Map(jobs.map((j) => [j.id, j]))

  const activeVisits = visits
    .filter((v) => v.status !== 'cancelled' && v.job !== null)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  // Collapse to earliest visit per job for a given day, tracking whether any visit on that job today is still active.
  const todayEarliest = new Map<string, ScheduleVisit>()
  const todayHasUpcoming = new Set<string>()
  const tomorrowEarliest = new Map<string, ScheduleVisit>()

  for (const v of activeVisits) {
    const jobId = v.job!.id
    if (visitFallsOnDay(v, todayKey)) {
      if (!todayEarliest.has(jobId)) todayEarliest.set(jobId, v)
      if (v.all_day || new Date(v.ends_at).getTime() > now.getTime()) {
        todayHasUpcoming.add(jobId)
      }
    }
    if (visitFallsOnDay(v, tomorrowKey)) {
      if (!tomorrowEarliest.has(jobId)) tomorrowEarliest.set(jobId, v)
    }
  }

  let nowCard: TodayCard | null = null
  const later: TodayCard[] = []

  if (openJobId) {
    const openVisit = todayEarliest.get(openJobId)
    const openJob = jobsById.get(openJobId)
    if (openVisit) {
      nowCard = cardFromVisit(openVisit, openJob, true)
    } else if (openJob) {
      nowCard = cardFromJob(openJob, true)
    }
  }

  for (const [jobId, v] of todayEarliest.entries()) {
    if (nowCard && nowCard.jobId === jobId) continue
    if (!nowCard && todayHasUpcoming.has(jobId)) {
      nowCard = cardFromVisit(v, jobsById.get(jobId), false)
    } else {
      later.push(cardFromVisit(v, jobsById.get(jobId), false))
    }
  }

  const tomorrow: TodayCard[] = [...tomorrowEarliest.values()].map((v) =>
    cardFromVisit(v, jobsById.get(v.job!.id), false),
  )

  const scheduledIds = new Set<string>([
    ...(nowCard ? [nowCard.jobId] : []),
    ...later.map((c) => c.jobId),
    ...tomorrow.map((c) => c.jobId),
  ])
  const otherJobs = jobs.filter((j) => !scheduledIds.has(j.id))

  // Today's stops in visit order (each job once, at its earliest visit), whichever one is Now.
  const route = [...todayEarliest.values()].map((v) => cardFromVisit(v, jobsById.get(v.job!.id), v.job!.id === openJobId))

  return { now: nowCard, later, tomorrow, otherJobs, route }
}

// The job page's visit: today's (Now or Later), else tomorrow's.
export function jobVisitCard(g: { now: TodayCard | null; later: TodayCard[]; tomorrow: TodayCard[] }, jobId: string): TodayCard | null {
  return [g.now, ...g.later, ...g.tomorrow].find((c) => c?.jobId === jobId) ?? null
}

// "Good morning" before noon, "Good afternoon" before 5 pm, else "Good evening", on Arizona's clock.
export function greeting(now: Date): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, hour: 'numeric', hourCycle: 'h23' }).format(now))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// Today's Due list: the tasks due today or overdue (fetchMyJobs leaves out only done), and how many are already
// Finished (sent for review).
export function dueToday<R extends Pick<MyTaskRow, 'when' | 'status'>>(rows: R[]): { rows: R[]; finished: number } {
  const due = rows.filter((r) => r.when === 'overdue' || r.when === 'today')
  return { rows: due, finished: due.filter((r) => r.status === 'review').length }
}
