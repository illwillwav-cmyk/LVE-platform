'use client'

import { useQuery } from '@tanstack/react-query'
import { useId, useState, useSyncExternalStore } from 'react'
import { LogEntry } from '@/components/job/field-log'
import { useNow } from '@/components/tech/check-in-card'
import { photoCount, PhotoInput, tooBig, usePhotoPost } from '@/components/tech/photo-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { daysBefore, submitDailyReport, type DailyReportInput } from '@/lib/daily-report'
import { fieldLogQuery } from '@/lib/field-log'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'
import { hoursDiffer, hoursOn, prefillHours, type TimeEntry } from '@/lib/time'

// Today on the phone's calendar, read again whenever the page comes back into view: a job left open overnight moves on.
function onReturn(changed: () => void) {
  window.addEventListener('focus', changed)
  document.addEventListener('visibilitychange', changed)
  return () => { window.removeEventListener('focus', changed); document.removeEventListener('visibilitychange', changed) }
}

export function DailyReportForm({ jobId, userId, entries }: { jobId: string; userId: string; entries: TimeEntry[] }) {
  const uid = useId()
  const today = useSyncExternalStore(onReturn, localToday, localToday)
  // Made once and replaced only after the report is saved, so Submit after a timeout retries the same report.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [picked, setPicked] = useState<string | null>(null)   // null: today, whatever day that is by now
  const reportDate = picked ?? today
  // Time on site that day, from this tech's check-ins on this job. Until the tech types in Hours the box follows it
  // (to the quarter hour); once typed it is left alone. The report saves what the tech states.
  const now = useNow()
  const onSite = hoursOn(entries, reportDate, now)
  const [typed, setHours] = useState<string | null>(null)
  const hours = typed ?? String(prefillHours(onSite) ?? '')
  const [workDone, setWorkDone] = useState('')
  const [teamNote, setTeamNote] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const { data: log } = useQuery(fieldLogQuery(jobId))   // row-level security hands a tech their own reports only
  const { post, saved, problem, failedPhotos, retryPhotos } = usePhotoPost<DailyReportInput>(jobId, (i) => submitDailyReport(createClient(), userId, i), (i) => {
    if (i.id !== id) return   // a photo retry of an earlier report: what is being typed now stays
    setId(crypto.randomUUID())
    setHours(null)
    setWorkDone('')
    setTeamNote('')
    setFiles([])
  })
  const filed = (log?.reports ?? []).filter((r) => r.report_date === reportDate).reduce((sum, r) => sum + r.hours, 0)

  return (
    <>
      {filed > 0 && <p>Already filed {reportDate === today ? 'today' : `for ${reportDate}`}: {Math.round(filed * 100) / 100} h</p>}
      <form onSubmit={(e) => { e.preventDefault()
        // Read the calendar once more: a page that stayed in view past midnight got no event to move the date.
        post.mutate({ id, jobId, reportDate: picked ?? localToday(), hours: Number(hours), workDone, teamNote, photos: files.filter((f) => !tooBig(f)) }) }}>
        {/* Locked while a report is on its way: the save clears the form, so anything added meanwhile would be lost unsent. */}
        <fieldset disabled={post.isPending} className="flex min-w-0 flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <label htmlFor={`${uid}date`} className="font-medium">Date</label>
          <label htmlFor={`${uid}hours`} className="font-medium">Hours</label>
          <Input id={`${uid}date`} type="date" value={reportDate} min={daysBefore(today, 7)} max={today} className="h-11 md:text-base"
            onChange={(e) => setPicked(e.target.value === today ? null : e.target.value)} />
          <Input id={`${uid}hours`} type="number" inputMode="decimal" step="0.25" min="0.25" max="24" value={hours} className="h-11 md:text-base"
            onChange={(e) => setHours(e.target.value)} />
        </div>
        <p>{onSite > 0 ? `Time on site that day: ${onSite} h` : 'No check-in that day.'}</p>
        {hours !== '' && hoursDiffer(Number(hours), onSite) && (
          <p className="text-amber-700">This is different from your time on site ({onSite} h). The office sees both.</p>
        )}
        <label htmlFor={`${uid}done`} className="font-medium">What was done</label>
        <Textarea id={`${uid}done`} value={workDone} onChange={(e) => setWorkDone(e.target.value)} className="md:text-base" />
        <label htmlFor={`${uid}team`} className="font-medium">Anything the team should know? (optional)</label>
        <Textarea id={`${uid}team`} value={teamNote} onChange={(e) => setTeamNote(e.target.value)} aria-describedby={`${uid}team-hint`} className="md:text-base" />
        <p id={`${uid}team-hint`} className="text-muted-foreground">The office and supervisors read this. It may go into the field guide.</p>
        <PhotoInput files={files} onChange={setFiles} />
        <Button type="submit" className="h-11 text-base" disabled={post.isPending}>{post.isPending ? 'Sending…' : 'Submit'}</Button>
        {problem && <p role="alert" className="break-words text-destructive">{problem}</p>}
        {failedPhotos > 0 ? (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
            <span>Report filed. {photoCount(failedPhotos)} didn’t upload.</span>
            <Button type="button" variant="outline" className="h-11 px-4 text-base" disabled={post.isPending} onClick={retryPhotos}>Retry photos</Button>
          </p>
        ) : saved && <p role="status">Report filed.</p>}
        </fieldset>
      </form>
      {log && log.reports.length > 0 && (
        <ul className="flex flex-col" aria-label="My reports on this job">
          {log.reports.map((r) => <LogEntry key={r.id} when={r.created_at} tag={`${r.report_date} · ${r.hours} h`} text={r.work_done} teamNote={r.team_note} photos={r.photos} />)}
        </ul>
      )}
    </>
  )
}
