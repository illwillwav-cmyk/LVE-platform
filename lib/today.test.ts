import { describe, expect, it } from 'vitest'
import type { ScheduleVisit } from '@/lib/schedule'
import type { MyJobCard } from '@/lib/tech'
import { dueToday, greeting, jobVisitCard, phoneFrom, todayCards } from '@/lib/today'

const NOW = new Date(2026, 10, 28, 10, 0, 0) // 2026-11-28 10:00 local

function makeJob(id: string, num: number, extra: Partial<MyJobCard> = {}): MyJobCard {
  return {
    id,
    job_number: num,
    phase_no: null,
    title: `Job ${num}`,
    customer_name: 'Acme',
    site_address: `${num} Main St`,
    site_contact: '',
    tasks: [],
    ...extra,
  }
}

function makeVisit(
  id: string,
  job: MyJobCard,
  startHour: number,
  endHour: number,
  dayOffset = 0,
  allDay = false,
): ScheduleVisit {
  const s = new Date(2026, 10, 28 + dayOffset, startHour, 0, 0).toISOString()
  const e = new Date(2026, 10, 28 + dayOffset, endHour, 0, 0).toISOString()
  return {
    id,
    created_at: s,
    job_id: job.id,
    title: job.title,
    notes: '',
    starts_at: s,
    ends_at: e,
    all_day: allDay,
    status: 'scheduled',
    created_by: null,
    assigneeIds: ['u1'],
    job: {
      id: job.id,
      job_number: job.job_number,
      phase_no: job.phase_no,
      title: job.title,
      customer_name: job.customer_name,
      site_address: job.site_address,
      site_contact: job.site_contact,
      status: 'active',
    },
  }
}

describe('phoneFrom', () => {
  it('extracts a 10-digit phone number with any separators', () => {
    expect(phoneFrom('Front desk (602) 555-0101')).toBe('6025550101')
    expect(phoneFrom('Call 602.555.0199 at gate')).toBe('6025550199')
  })

  it('extracts an 11-digit phone number', () => {
    expect(phoneFrom('Dispatch +1 (602) 555-0101')).toBe('16025550101')
  })

  it('returns null when no 10- or 11-digit phone number is present', () => {
    expect(phoneFrom('ask for Sam')).toBeNull()
    expect(phoneFrom('Gate code 1234')).toBeNull()
    expect(phoneFrom('')).toBeNull()
  })
})

describe('todayCards', () => {
  it('collapses two visits on one job today into one card at the earliest visit', () => {
    const j1 = makeJob('j1', 1001, { site_contact: 'Front desk (602) 555-0101' })
    const vLater = makeVisit('v2', j1, 14, 16)
    const vEarly = makeVisit('v1', j1, 9, 12)
    const out = todayCards([vLater, vEarly], [j1], null, NOW)
    expect(out.now?.jobId).toBe('j1')
    expect(out.now?.startsAt).toBe(vEarly.starts_at)
    expect(out.now?.phone).toBe('6025550101')
    expect(out.later).toHaveLength(0)
    expect(out.otherJobs).toHaveLength(0)
  })

  it('counts an all-day visit as today', () => {
    const j1 = makeJob('j1', 1001)
    const v = makeVisit('v1', j1, 0, 23, 0, true)
    const out = todayCards([v], [j1], null, NOW)
    expect(out.now?.jobId).toBe('j1')
    expect(out.now?.allDay).toBe(true)
  })

  it('lets the checked-in job win now even when another visit is earlier', () => {
    const j1 = makeJob('j1', 1001)
    const j2 = makeJob('j2', 1002)
    const v1 = makeVisit('v1', j1, 9, 12)
    const v2 = makeVisit('v2', j2, 13, 15)
    const out = todayCards([v1, v2], [j1, j2], 'j2', NOW)
    expect(out.now?.jobId).toBe('j2')
    expect(out.now?.current).toBe(true)
    expect(out.later.map((c) => c.jobId)).toEqual(['j1'])
  })

  it('does not pick a past visit as now', () => {
    const j1 = makeJob('j1', 1001)
    const j2 = makeJob('j2', 1002)
    const vPast = makeVisit('v1', j1, 7, 9) // ended at 9:00, NOW is 10:00
    const vNext = makeVisit('v2', j2, 11, 13)
    const out = todayCards([vPast, vNext], [j1, j2], null, NOW)
    expect(out.now?.jobId).toBe('j2')
    expect(out.later.map((c) => c.jobId)).toEqual(['j1'])
  })

  it('puts tomorrow visits in tomorrow and unscheduled jobs in otherJobs', () => {
    const j1 = makeJob('j1', 1001)
    const j2 = makeJob('j2', 1002)
    const j3 = makeJob('j3', 1003)
    const vTomorrow = makeVisit('v2', j2, 8, 12, 1)
    const out = todayCards([vTomorrow], [j1, j2, j3], null, NOW)
    expect(out.now).toBeNull()
    expect(out.tomorrow.map((c) => c.jobId)).toEqual(['j2'])
    expect(out.otherJobs.map((j) => j.id)).toEqual(['j1', 'j3'])
  })

  it("lists today's route in visit order, one stop per job, whichever job is Now", () => {
    const [j1, j2, j3, j4] = [makeJob('j1', 1001), makeJob('j2', 1002), makeJob('j3', 1003), makeJob('j4', 1004)]
    const out = todayCards(
      [makeVisit('v3', j3, 15, 16), makeVisit('v1', j1, 8, 9), makeVisit('v2', j2, 11, 12), makeVisit('v1b', j1, 13, 14), makeVisit('v4', j4, 9, 10, 1)],
      [j1, j2, j3, j4], 'j3', NOW)
    expect(out.now?.jobId).toBe('j3')
    expect(out.route.map((c) => [c.jobId, c.address, c.current])).toEqual([['j1', '1001 Main St', false], ['j2', '1002 Main St', false], ['j3', '1003 Main St', true]])
  })
})

describe('dispatch notes on the card', () => {
  it('carries the visit label and dispatch notes; the label is blank when it only repeats the job title', () => {
    const j1 = makeJob('j1', 1001)
    const j2 = makeJob('j2', 1002)
    const v1 = { ...makeVisit('v1', j1, 11, 15), title: 'Day 2: trim out', notes: 'Gate 4321. Bring the 12 ft ladder.' }
    const v2 = makeVisit('v2', j2, 8, 9, 1)   // tomorrow; title = job title
    const out = todayCards([v1, v2], [j1, j2], null, NOW)
    expect([out.now?.visitLabel, out.now?.notes]).toEqual(['Day 2: trim out', 'Gate 4321. Bring the 12 ft ladder.'])
    expect([out.tomorrow[0].visitLabel, out.tomorrow[0].notes]).toEqual(['', ''])
  })
  it('a job card with no visit has no label or notes', () => {
    const out = todayCards([], [makeJob('j1', 1001)], 'j1', NOW)
    expect([out.now?.visitLabel, out.now?.notes]).toEqual(['', ''])
  })
  it('jobVisitCard finds the job page\'s visit: today first, then tomorrow', () => {
    const j1 = makeJob('j1', 1001)
    const j2 = makeJob('j2', 1002)
    const g = todayCards([makeVisit('a', j1, 11, 12), makeVisit('b', j2, 13, 14), makeVisit('c', j2, 9, 10, 1)], [j1, j2], null, NOW)
    expect(jobVisitCard(g, 'j1')?.scheduleId).toBe('a')
    expect(jobVisitCard(g, 'j2')?.scheduleId).toBe('b')
    expect(jobVisitCard({ ...g, now: null, later: [] }, 'j2')?.scheduleId).toBe('c')
    expect(jobVisitCard(g, 'nope')).toBeNull()
  })
})

describe('greeting', () => {
  // Arizona is UTC-7 all year: 11:59 AZ = 18:59 UTC.
  const az = (h: number, m: number) => new Date(Date.UTC(2026, 11, 8, h + 7, m))
  it('says morning until noon, afternoon until 5 pm, then evening, on Arizona\'s clock', () => {
    expect(greeting(az(11, 59))).toBe('Good morning')
    expect(greeting(az(12, 0))).toBe('Good afternoon')
    expect(greeting(az(16, 59))).toBe('Good afternoon')
    expect(greeting(az(17, 0))).toBe('Good evening')
    expect(greeting(az(0, 30))).toBe('Good morning')
  })
})

describe('dueToday', () => {
  it('keeps overdue and today, and counts the Finished ones', () => {
    const rows = [
      { id: 'a', when: 'overdue', status: 'todo' },
      { id: 'b', when: 'today', status: 'review' },
      { id: 'c', when: 'later', status: 'review' },
      { id: 'd', when: 'undated', status: 'todo' },
    ] as const
    const due = dueToday([...rows])
    expect(due.rows.map((r) => r.id)).toEqual(['a', 'b'])
    expect(due.finished).toBe(1)
  })
})
