'use client'

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fromPhoenixInput, phoenixInput } from '@/lib/az-clock'
import { PHOENIX } from '@/lib/az-clock'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import type { TaskRow } from '@/lib/tasks'
import { mySchedulesKey } from '@/lib/schedule'
import { fetchJobNumber } from '@/lib/tech'
import { AlreadyCheckedIn, captureLocation, checkIn, checkOut, checkOutTap, CLOCK_WRONG, elapsedLabel, fetchMyOpenEntry, fetchMyTime, hoursOn, isStale,
  keptCheckIn, leftAtProblem, localDay, MAX_ENTRY_HOURS, myOpenEntryKey, myTimeKey, officeTag, setEntryTask, TIME_MUTATION, type TimeEntry } from '@/lib/time'

// '7:02 am' and 'Tue 12 Nov', on this device's clock and calendar
export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { timeZone: PHOENIX, hour: 'numeric', minute: '2-digit' }).toLowerCase()
export const dayName = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
// '4 h 30 min' for a number of hours
const hoursLabel = (hours: number) => elapsedLabel(new Date(0).toISOString(), new Date(Math.round(hours * 60) * 60_000))
// what <input type="datetime-local"> reads and writes: local time to the minute
const localInput = phoenixInput   // the field is Arizona time, whatever zone the phone is in

// The job a tech is checked in at, read from the job itself: one the office marked Complete keeps its name and its link.
// `mine` is false only when the tech can no longer see it (taken off it, or it was cancelled). Undefined while loading.
export function useJobName(jobId: string | undefined) {
  const { data } = useQuery({ queryKey: ['my', 'job-number', jobId], queryFn: () => fetchJobNumber(createClient(), jobId!), enabled: !!jobId })
  return data === undefined ? undefined : { mine: data !== null, name: data === null ? 'a job you are no longer on' : jobLabel(data.job_number, data.phase_no) }
}

export const meQuery = {
  queryKey: ['me'], staleTime: Infinity,
  queryFn: async (): Promise<string> => (await createClient().auth.getClaims()).data?.claims.sub ?? '',
}

// Where this tech is checked in, if anywhere. Re-read on window focus (the default for a stale query) and every 60 s.
export const useMyOpenEntry = (userId: string | undefined) => useQuery({
  queryKey: myOpenEntryKey, queryFn: () => fetchMyOpenEntry(createClient(), userId!), enabled: !!userId, refetchInterval: 60_000,
})

// The time for display only, redrawn every 30 s. Nothing that is saved reads it.
export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function timeSaved(queryClient: QueryClient, entry: TimeEntry) {
  queryClient.setQueryData(myOpenEntryKey, entry.ended_at ? null : entry)
  void queryClient.invalidateQueries({ queryKey: myOpenEntryKey })
  void queryClient.invalidateQueries({ queryKey: myTimeKey(entry.job_id) })
  // a check-in starts the visit and a check-out can end it: Today and Schedule read the visit's status
  void queryClient.invalidateQueries({ queryKey: mySchedulesKey })
}

// The Check out button, for the card and the banner. The moment of the first tap is kept until a check-out succeeds
// (or the tech leaves the page), and every Retry sends that moment, never the time of the retry.
export function useCheckOut(onDone?: (entry: TimeEntry) => void) {
  const queryClient = useQueryClient()
  const [first, setFirst] = useState<{ entryId: string; at: Date } | null>(null)
  const save = useMutation({
    ...TIME_MUTATION,
    mutationFn: async (v: { entryId: string; at: Date; firstTry: boolean }) => {
      const geo = await captureLocation()
      return checkOutTap(createClient(), v.entryId, v.at, v.firstTry, geo)
    },
    onSuccess: (entry) => { setFirst(null); timeSaved(queryClient, entry); onDone?.(entry) },
  })
  return {
    pending: save.isPending,
    // what went wrong the last time this entry was checked out, if it is still unsaved
    problemFor: (entryId: string) => (save.isError && save.variables.entryId === entryId ? save.error.message : null),
    tap: (entryId: string) => {
      const kept = first?.entryId === entryId ? first.at : null
      const at = kept ?? new Date()
      setFirst({ entryId, at })
      save.mutate({ entryId, at, firstTry: !kept })
    },
  }
}

// "When did you leave?": for a forgotten check-out, for "I left earlier", and when the phone's clock is refused.
export function LeftAtPicker({ entry, message, onSaved }: { entry: TimeEntry; message?: string; onSaved?: (entry: TimeEntry) => void }) {
  const uid = useId()
  const now = useNow()
  const queryClient = useQueryClient()
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const save = useMutation({
    ...TIME_MUTATION,
    mutationFn: (leftAt: Date) => checkOut(createClient(), entry.id, leftAt),
    onSuccess: (saved) => { timeSaved(queryClient, saved); onSaved?.(saved) },
  })
  const start = new Date(entry.started_at)
  const latest = new Date(Math.min(now.getTime(), start.getTime() + MAX_ENTRY_HOURS * 3_600_000))
  // Checked against the clock at that moment, before anything is sent.
  const check = (v: string) => { const p = v ? leftAtProblem(entry, fromPhoenixInput(v), new Date()) : null; setProblem(p); return p }

  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (value && !check(value)) save.mutate(fromPhoenixInput(value)) }}>
      {message && <p role="alert" className="break-words text-destructive">{message}</p>}
      <label htmlFor={`${uid}left`} className="font-medium">When did you leave?</label>
      <Input id={`${uid}left`} type="datetime-local" value={value} min={localInput(start)} max={localInput(latest)} className="h-11 md:text-base"
        disabled={save.isPending} onChange={(e) => { setValue(e.target.value); check(e.target.value) }} />
      {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
      {save.isError && <p role="alert" className="break-words text-destructive">Not saved: {save.error.message}</p>}
      <Button type="submit" className="h-11 text-base" disabled={!value || save.isPending}>
        {save.isPending ? 'Saving…' : save.isError ? 'Retry' : 'Save'}
      </Button>
      <p className="text-muted-foreground">Don’t know? Ask the office to fix it.</p>
    </form>
  )
}

function Problem({ title, message, onRetry, children }: { title?: string; message: string; onRetry: () => void; children?: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-col gap-2 text-destructive">
      {title && <p className="font-medium break-words">{title}</p>}
      <p className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words">{message}</span>
        <Button variant="outline" className="h-11 px-4 text-base" onClick={onRetry}>Retry</Button>
      </p>
      {children}
    </div>
  )
}

const big = 'h-14 w-full text-base'

// One check-in on one job. The id is made on the first tap and kept until a check-in succeeds, so a retry is the same entry.
function useCheckIn(jobId: string, userId: string, openEntry: TimeEntry | null, onSaved?: () => void) {
  const queryClient = useQueryClient()
  const [kept, setAttempt] = useState<{ id: string; at: string } | null>(null)
  // Dropped as soon as its entry shows up open (a try that landed with its answer lost), or a later check-in would re-send a used id.
  const attempt = keptCheckIn(kept, openEntry)
  if (attempt !== kept) setAttempt(attempt)
  const save = useMutation({
    ...TIME_MUTATION,
    mutationFn: async (id: string) => {
      const geo = await captureLocation()
      return checkIn(createClient(), userId, { id, jobId, taskId: null, geo })
    },
    onSuccess: (entry) => { setAttempt(null); onSaved?.(); timeSaved(queryClient, entry) },
    // Checked in somewhere else after all: the screen shows where, instead of an error.
    onError: (e) => { if (e instanceof AlreadyCheckedIn) queryClient.setQueryData(myOpenEntryKey, e.entry) },
  })
  const tap = () => {
    const id = attempt?.id ?? crypto.randomUUID()
    setAttempt({ id, at: new Date().toISOString() })
    save.mutate(id)
  }
  return { attempt, save, tap }
}

// The button, what it shows the moment it is tapped, and the message with Retry when the check-in did not save.
function CheckInControls({ c, done, movedFrom }: { c: ReturnType<typeof useCheckIn>; done?: string | null; movedFrom?: string | null }) {
  return c.save.isPending && c.attempt ? (
    <>
      <p className="font-medium">On site since {clock(c.attempt.at)}</p>
      <Button className={big} disabled>Check out</Button>
    </>
  ) : (
    <>
      {done && <p role="status" className="font-medium">{done}</p>}
      <Button className={big} onClick={c.tap}>Check in</Button>
      {c.save.isError && (
        <Problem title={movedFrom ? `Checked out of ${movedFrom}. Couldn’t check in here.` : 'Not checked in.'}
          message={c.save.error.message} onRetry={c.tap}>
          <p>Your time starts when this goes through. Tell the office if you were here earlier.</p>
        </Problem>
      )}
    </>
  )
}

// "Not checked in anywhere": the one Check in button, for the job page's card and each job on the home screen.
export function CheckInButton({ jobId, userId }: { jobId: string; userId: string }) {
  const { data: openEntry } = useMyOpenEntry(userId)
  const c = useCheckIn(jobId, userId, openEntry ?? null)
  return <div className="flex flex-col gap-3"><CheckInControls c={c} /></div>
}

export function CheckInCard({ job, userId, tasks, openEntry, onCheckedOut }: {
  job: { id: string; job_number: number; phase_no: number | null }; userId: string; tasks: TaskRow[]; openEntry: TimeEntry | null
  onCheckedOut?: () => void   // the job page opens End day, where the daily report is
}) {
  const uid = useId()
  const now = useNow()
  const queryClient = useQueryClient()
  const other = useJobName(openEntry && openEntry.job_id !== job.id ? openEntry.job_id : undefined)
  const { data: myTime } = useQuery({ queryKey: myTimeKey(job.id), queryFn: () => fetchMyTime(createClient(), job.id, userId) })
  const [movedFrom, setMovedFrom] = useState<string | null>(null)   // the job a "check out there and check in here" left
  const [leftEarlier, setLeftEarlier] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  const checkin = useCheckIn(job.id, userId, openEntry, () => setMovedFrom(null))
  const tapCheckIn = () => { setDone(null); checkin.tap() }
  const leftHere = (entry: TimeEntry) => {
    setLeftEarlier(false)
    setDone(`Checked out · ${elapsedLabel(entry.started_at, new Date(entry.ended_at!))}`)
    if (onCheckedOut) onCheckedOut()
    else document.getElementById('daily-report')?.scrollIntoView({ behavior: 'smooth' })
  }
  const out = useCheckOut((entry) => {
    if (entry.job_id === job.id) return leftHere(entry)
    setMovedFrom(other?.name ?? 'your last job')
    tapCheckIn()
  })
  const taskSave = useMutation({
    mutationFn: (v: { entryId: string; taskId: string | null }) => setEntryTask(createClient(), v.entryId, v.taskId),
    onSuccess: (_saved, v) => queryClient.setQueryData<TimeEntry | null>(myOpenEntryKey, (e) => (e?.id === v.entryId ? { ...e, task_id: v.taskId } : e)),
  })

  const here = openEntry?.job_id === job.id
  const where = openEntry ? (here ? jobLabel(job.job_number, job.phase_no) : other?.name ?? 'another job') : ''
  const outProblem = openEntry ? out.problemFor(openEntry.id) : null
  const clockWrong = outProblem === CLOCK_WRONG
  const today = localDay(now.toISOString())
  const todays = (myTime ?? []).filter((e) => localDay(e.started_at) === today)
  const taskId = taskSave.isPending ? taskSave.variables.taskId : openEntry?.task_id ?? null

  return (
    <div className="flex flex-col gap-3">
      {!openEntry ? (
        <CheckInControls c={{ ...checkin, tap: tapCheckIn }} done={done} movedFrom={movedFrom} />
      ) : isStale(openEntry, now) ? (
        <>
          <p className="break-words">You did not check out of {where} on {dayName(openEntry.started_at)}.</p>
          <LeftAtPicker entry={openEntry} onSaved={(e) => { if (here) leftHere(e) }} />
        </>
      ) : here ? (
        <>
          <p className="font-medium">On site since {clock(openEntry.started_at)} · {elapsedLabel(openEntry.started_at, now)}</p>
          <Button className={big} disabled={out.pending} onClick={() => out.tap(openEntry.id)}>{out.pending ? 'Checking out…' : 'Check out'}</Button>
          {outProblem && !clockWrong && <Problem message={outProblem} onRetry={() => out.tap(openEntry.id)} />}
          <label htmlFor={`${uid}task`} className="font-medium">Working on</label>
          <select id={`${uid}task`} className="h-11 w-full rounded-lg border bg-background px-2" value={taskId ?? ''}
            onChange={(e) => taskSave.mutate({ entryId: openEntry.id, taskId: e.target.value || null })}>
            <option value="">No task</option>
            {tasks.filter((t) => t.status !== 'done' || t.id === taskId).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          {taskSave.isError && <p role="alert" className="break-words text-destructive">Not saved: {taskSave.error.message}</p>}
          {clockWrong || leftEarlier
            ? <LeftAtPicker entry={openEntry} message={clockWrong ? CLOCK_WRONG : undefined} onSaved={leftHere} />
            : <Button variant="ghost" className="h-11 self-start px-2 text-base underline" onClick={() => setLeftEarlier(true)}>I left earlier</Button>}
        </>
      ) : (
        <>
          <p className="break-words">You are still checked in at {where} since {clock(openEntry.started_at)}.</p>
          <Button className={`${big} h-auto min-h-14 whitespace-normal`} disabled={out.pending} onClick={() => out.tap(openEntry.id)}>
            {out.pending ? 'Checking out…' : 'Check out there and check in here'}
          </Button>
          {outProblem && !clockWrong && <Problem message={outProblem} onRetry={() => out.tap(openEntry.id)} />}
          {clockWrong && <LeftAtPicker entry={openEntry} message={CLOCK_WRONG} />}
        </>
      )}
      {todays.length > 0 && (
        <div>
          <p className="font-medium">Today here: {hoursLabel(hoursOn(todays, today, now))}</p>
          <ul className="text-muted-foreground" aria-label="My check-ins here today">
            {todays.map((e) => (
              <li key={e.id} className="break-words">
                {[`${clock(e.started_at)} to ${e.ended_at ? clock(e.ended_at) : isStale(e, now) ? 'not checked out' : 'on site now'}`,
                  e.end_was_entered && 'time entered later', officeTag(e)].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
