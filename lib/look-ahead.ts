// The schedule's Look-ahead: crew as rows, weekdays as columns, visits as bars you drag. Pure helpers, crew-safe (no money).
import { phoenixHhmm } from '@/lib/az-clock'
import { addDaysKey, startOfWeekKey, toLocalDateKey, type ScheduleVisit } from '@/lib/schedule'

export type AheadRange = '2' | '3' | 'month'
export type AheadVisit = Pick<ScheduleVisit, 'id' | 'starts_at' | 'ends_at' | 'all_day' | 'status' | 'assigneeIds'>

const DAY = 86_400_000
const keyMs = (k: string) => Date.parse(`${k}T00:00:00Z`)
export const daysBetween = (a: string, b: string) => Math.round((keyMs(b) - keyMs(a)) / DAY)
export const isWeekend = (k: string) => [0, 6].includes(new Date(keyMs(k)).getUTCDay())

// The day keys shown: 2 or 3 weeks from the anchor's Monday, or the whole weeks of the anchor's month.
export function aheadDays(anchorKey: string, range: AheadRange, weekends: boolean): string[] {
  const first = `${anchorKey.slice(0, 8)}01`
  const start = startOfWeekKey(range === 'month' ? first : anchorKey)
  let end: string
  if (range === 'month') {
    const next = new Date(keyMs(first))
    next.setUTCMonth(next.getUTCMonth() + 1)
    end = addDaysKey(startOfWeekKey(addDaysKey(next.toISOString().slice(0, 10), -1)), 6)
  } else end = addDaysKey(start, Number(range) * 7 - 1)
  const out: string[] = []
  for (let k = start; k <= end; k = addDaysKey(k, 1)) if (weekends || !isWeekend(k)) out.push(k)
  return out
}

// The visit's first and last Arizona day (one that ends at midnight does not reach the next day).
export function visitSpan(v: Pick<AheadVisit, 'starts_at' | 'ends_at'>): { first: string; last: string } {
  const s = Date.parse(v.starts_at)
  const first = toLocalDateKey(new Date(s))
  const last = toLocalDateKey(new Date(Math.max(s, Date.parse(v.ends_at) - 1)))
  return { first, last }
}

export interface Bar<V extends AheadVisit> {
  visit: V; userId: string; row: number; col: number; span: number; lane: number; clippedStart: boolean; clippedEnd: boolean
}

// One bar per visit per person on the board, over the shown days it touches; bars that overlap in a row stack in lanes.
export function barsFor<V extends AheadVisit>(visits: V[], people: { id: string }[], days: string[]): Bar<V>[] {
  const rowOf = new Map(people.map((p, i) => [p.id, i]))
  const bars: Bar<V>[] = []
  for (const visit of visits) {
    const { first, last } = visitSpan(visit)
    const cols = days.flatMap((d, i) => (d >= first && d <= last ? [i] : []))
    if (!cols.length) continue
    for (const userId of visit.assigneeIds) {
      const row = rowOf.get(userId)
      if (row === undefined) continue
      bars.push({ visit, userId, row, col: cols[0], span: cols.at(-1)! - cols[0] + 1, lane: 0, clippedStart: first < days[0], clippedEnd: last > days.at(-1)! })
    }
  }
  bars.sort((a, b) => a.row - b.row || a.col - b.col || b.span - a.span)
  const laneEnds = new Map<number, number[]>()   // row → the last column each lane uses
  for (const b of bars) {
    const ends = laneEnds.get(b.row) ?? []
    const free = ends.findIndex((e) => e < b.col)
    b.lane = free < 0 ? ends.length : free
    ends[b.lane] = b.col + b.span - 1
    laneEnds.set(b.row, ends)
  }
  return bars
}

// Studio-safe job colours (the mockup's): the edge, the fill and the outline.
export const JOB_COLORS = [
  { edge: '#1f3b7c', bg: '#e9eef9', line: '#c9d5ef' },
  { edge: '#0f766e', bg: '#e4f3f1', line: '#bfe2dd' },
  { edge: '#7c3aed', bg: '#f1ebfe', line: '#dccdfb' },
  { edge: '#0369a1', bg: '#e3f1f9', line: '#bddcee' },
  { edge: '#64748b', bg: '#eef1f4', line: '#d5dbe3' },
]
// Job numbers count up, so neighbouring jobs (the ones most often side by side) get different colours.
export const jobColor = (jobNumber: number | null | undefined) => JOB_COLORS[Math.abs(jobNumber ?? 0) % JOB_COLORS.length]

export interface Conflict { userId: string; day: string; visitIds: [string, string] }

// A person on two visits whose times overlap; `day` is the day the overlap starts. Cancelled visits never count.
export function conflicts(visits: AheadVisit[]): Conflict[] {
  const live = visits.filter((v) => v.status !== 'cancelled')
  const out: Conflict[] = []
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j]
      const start = Math.max(Date.parse(a.starts_at), Date.parse(b.starts_at))
      if (start >= Math.min(Date.parse(a.ends_at), Date.parse(b.ends_at))) continue
      for (const userId of a.assigneeIds) {
        if (b.assigneeIds.includes(userId)) out.push({ userId, day: toLocalDateKey(new Date(start)), visitIds: [a.id, b.id] })
      }
    }
  }
  return out
}

const minutes = (iso: string) => {
  const [h, m] = phoenixHhmm(new Date(iso)).split(':').map(Number)
  return h * 60 + m
}

// Hours on each day: all day is 8; under 24 h counts on its first day; longer is a daily shift (start to end time, else 8).
function dayHours(v: AheadVisit): [string, number][] {
  const { first, last } = visitSpan(v)
  const n = daysBetween(first, last) + 1
  const days = Array.from({ length: n }, (_, i) => addDaysKey(first, i))
  if (v.all_day) return days.map((d) => [d, 8])
  const hours = (Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 3_600_000
  if (hours < 24) return [[first, hours]]
  const shift = (minutes(v.ends_at) - minutes(v.starts_at)) / 60
  return days.map((d) => [d, shift > 0 ? shift : 8])
}

// Hours per person per week of the shown days (weekends count even while hidden).
export function weeklyLoad(visits: AheadVisit[], people: { id: string }[], days: string[]): Map<string, { week: string; hours: number }[]> {
  const weeks = [...new Set(days.map(startOfWeekKey))]
  const out = new Map(people.map((p) => [p.id, weeks.map((week) => ({ week, hours: 0 }))]))
  for (const v of visits) {
    if (v.status === 'cancelled') continue
    for (const [day, h] of dayHours(v)) {
      const w = weeks.indexOf(startOfWeekKey(day))
      if (w < 0) continue
      for (const u of v.assigneeIds) {
        const row = out.get(u)
        if (row) row[w].hours += h
      }
    }
  }
  return out
}

export interface DropPlan {
  visitId: string; starts_at: string; ends_at: string; assigneeIds: string[]; add: string[]; remove: string[]; moved: boolean; noop: boolean
}

// A drop: the visit's new first day (and last day, when an end is stretched), and who replaces the dragged person.
// Without `newEnd` the visit keeps its length. Times of day never change.
export function planDrop({ visit, fromUserId, toUserId, newStart, newEnd }: {
  visit: AheadVisit; fromUserId: string | null; toUserId: string; newStart: string; newEnd?: string
}): DropPlan {
  const { first, last } = visitSpan(visit)
  const end = newEnd === undefined ? addDaysKey(newStart, daysBetween(first, last)) : newEnd < newStart ? newStart : newEnd
  const oldS = Date.parse(visit.starts_at), oldE = Date.parse(visit.ends_at)
  // Arizona keeps no daylight saving, so a day is always 24 h.
  const s = oldS + daysBetween(first, newStart) * DAY
  let e = oldE + daysBetween(last, end) * DAY
  if (e <= s) e = s + Math.min(oldE - oldS, DAY)   // an overnight visit squeezed to one day keeps its length
  const assigneeIds = visit.assigneeIds.filter((u) => u !== fromUserId || u === toUserId)
  if (!assigneeIds.includes(toUserId)) assigneeIds.push(toUserId)
  const add = assigneeIds.filter((u) => !visit.assigneeIds.includes(u))
  const remove = visit.assigneeIds.filter((u) => !assigneeIds.includes(u))
  const moved = s !== oldS || e !== oldE
  return {
    visitId: visit.id, starts_at: moved ? new Date(s).toISOString() : visit.starts_at, ends_at: moved ? new Date(e).toISOString() : visit.ends_at,
    assigneeIds, add, remove, moved, noop: !moved && !add.length && !remove.length,
  }
}

export type DragKind = 'bar' | 'start' | 'end' | 'tray'

// A drag's drop as a plan. Bars and stretch handles move by the days between where they were grabbed (`grabDay`) and
// where they are over, never to the absolute day under the pointer: a nudge on a bar clipped at the range start, or
// starting on a hidden weekend, then changes nothing. A tray visit lands on the day it is dropped on.
export function planDrag(kind: DragKind, visit: AheadVisit, fromUserId: string | null, grabDay: string | null, over: { dayKey: string; userId: string }): DropPlan {
  const { first, last } = visitSpan(visit)
  const delta = daysBetween(grabDay ?? over.dayKey, over.dayKey)
  if (kind === 'tray' || fromUserId === null) return planDrop({ visit, fromUserId: null, toUserId: over.userId, newStart: over.dayKey })
  if (kind === 'start') {
    const start = addDaysKey(first, delta)
    return planDrop({ visit, fromUserId, toUserId: fromUserId, newStart: start < last ? start : last, newEnd: last })
  }
  if (kind === 'end') return planDrop({ visit, fromUserId, toUserId: fromUserId, newStart: first, newEnd: addDaysKey(last, delta) })
  return planDrop({ visit, fromUserId, toUserId: over.userId, newStart: addDaysKey(first, delta) })
}

// Tasks follow the person: B gets the visit's linked tasks (or, with none linked, every open unassigned task on the job);
// A loses the linked ones unless another of A's visits links them too. `assigned`: task id → who has it now.
export function taskReassign({ linkedTaskIds, jobOpenUnassignedIds, fromUserId, toUserId, otherVisitsOfFrom, assigned }: {
  linkedTaskIds: string[]; jobOpenUnassignedIds: string[]; fromUserId: string | null; toUserId: string | null
  otherVisitsOfFrom: string[][]; assigned: Record<string, string[]>
}): { add: string[]; remove: string[] } {
  if (fromUserId === toUserId) return { add: [], remove: [] }
  const has = (t: string, u: string) => (assigned[t] ?? []).includes(u)
  const kept = new Set(otherVisitsOfFrom.flat())
  const targets = linkedTaskIds.length ? linkedTaskIds : jobOpenUnassignedIds
  return {
    add: toUserId ? targets.filter((t) => !has(t, toUserId)) : [],
    remove: fromUserId ? linkedTaskIds.filter((t) => has(t, fromUserId) && !kept.has(t)) : [],
  }
}
