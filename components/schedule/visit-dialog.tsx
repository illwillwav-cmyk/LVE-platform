'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fieldRulesQuery, workday } from '@/lib/field-rules'
import { jobLabel } from '@/lib/job-common'
import {
  combineLocalDateTime, createScheduleVisit, deleteScheduleVisit, localTimeInput,
  SCHEDULE_STATUSES, toLocalDateKey, updateScheduleVisit,
  type ScheduleJobInfo, type ScheduleStatus, type ScheduleVisit,
} from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

export interface CrewMember {
  id: string
  full_name: string | null
  role: string
}

export function VisitDialog({
  open,
  onClose,
  visit,
  defaultDate,
  defaultJobId,
  defaultAssigneeId,
  jobs,
  crew,
  jobHrefPrefix,
  initialTaskIds,
  onMove,
}: {
  open: boolean
  onClose: () => void
  visit: ScheduleVisit | null
  defaultDate: string
  defaultJobId?: string
  defaultAssigneeId?: string | null
  jobs: ScheduleJobInfo[]
  crew: CrewMember[]
  jobHrefPrefix: '/jobs' | '/field/jobs'
  initialTaskIds?: string[]
  onMove?: () => void   // the Look-ahead's Move… (person and dates, tasks follow)
}) {
  const queryClient = useQueryClient()
  const [jobId, setJobId] = useState(visit?.job_id ?? defaultJobId ?? jobs[0]?.id ?? '')
  const [date, setDate] = useState(visit ? toLocalDateKey(new Date(visit.starts_at)) : defaultDate)
  const day = workday(useQuery(fieldRulesQuery).data)   // Settings → Field rules; 8 to 4 until it loads
  const [startTime, setStartTime] = useState(visit ? localTimeInput(visit.starts_at) : day.starts)
  const [endTime, setEndTime] = useState(visit ? localTimeInput(visit.ends_at) : day.ends)
  const [title, setTitle] = useState(visit?.title ?? '')
  const [notes, setNotes] = useState(visit?.notes ?? '')
  const [allDay, setAllDay] = useState(visit?.all_day ?? false)
  const [status, setStatus] = useState<ScheduleStatus>((visit?.status as ScheduleStatus) ?? 'scheduled')
  const [assignees, setAssignees] = useState<string[]>(
    visit ? visit.assigneeIds : defaultAssigneeId ? [defaultAssigneeId] : [],
  )

  // Tasks on this visit: null until changed here, so an edit that never touches them leaves the links as they are.
  const [picked, setPicked] = useState<string[] | null>(initialTaskIds ?? (visit ? null : []))
  const jobTasks = useQuery({
    queryKey: ['visit-tasks', jobId, visit?.id ?? null],
    enabled: !!jobId,
    queryFn: async () => {
      const db = createClient()
      const [tasks, links] = await Promise.all([
        db.from('tasks').select('id, title').eq('job_id', jobId).neq('status', 'done').order('sort_order').order('id'),
        visit ? db.from('job_schedule_tasks').select('task_id').eq('schedule_id', visit.id) : { data: [], error: null },
      ])
      if (tasks.error) throw tasks.error
      if (links.error) throw links.error
      return { tasks: tasks.data, linked: (links.data ?? []).map((l) => l.task_id) }
    },
  })
  const taskIds = picked ?? (jobId === visit?.job_id ? jobTasks.data?.linked : undefined) ?? []
  const toggleTask = (tid: string) => setPicked(taskIds.includes(tid) ? taskIds.filter((x) => x !== tid) : [...taskIds, tid])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['schedules'] })
    queryClient.invalidateQueries({ queryKey: ['my', 'schedules'] })
    queryClient.invalidateQueries({ queryKey: ['job', jobId, 'hub'] })
    queryClient.invalidateQueries({ queryKey: ['job-flow-meta', jobId] })   // the flow bar moves past Schedule first visit / Assign crew now
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!jobId) throw new Error('Choose a job')
      const startAt = combineLocalDateTime(date, allDay ? '07:00' : startTime)
      const endAt = combineLocalDateTime(date, allDay ? '17:00' : endTime)
      if (new Date(endAt) <= new Date(startAt)) throw new Error('End time must be after start time')
      // Status only when changed here, so a check-in since the dialog opened isn't undone.
      const payload = { jobId, title, notes, startAt, endAt, allDay, status: status !== (visit?.status ?? 'scheduled') ? status : undefined, assigneeIds: assignees,
        taskIds: picked ?? undefined }
      if (visit) return updateScheduleVisit(createClient(), visit.id, payload)
      return createScheduleVisit(createClient(), payload)
    },
    onSuccess: () => {
      invalidate()
      toast.success(visit ? 'Visit updated' : 'Visit scheduled')
      onClose()
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t save visit'),
  })

  const remove = useMutation({
    mutationFn: () => deleteScheduleVisit(createClient(), visit!.id),
    onSuccess: () => {
      invalidate()
      toast.success('Visit deleted')
      onClose()
    },
    onError: () => toast.error('Couldn’t delete visit'),
  })

  const toggleAssignee = (uid: string) =>
    setAssignees((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]))

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{visit ? 'Edit Scheduled Visit' : 'Schedule Job Visit'}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-1">
            <Label htmlFor="visit-job">Job</Label>
            <select
              id="visit-job"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={jobId}
              onChange={(e) => { setJobId(e.target.value); setPicked([]) }}
            >
              <option value="">Select an active job…</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {jobLabel(j.job_number, j.phase_no)} — {j.title} ({j.customer_name})
                </option>
              ))}
            </select>
            {jobId && (
              <Link href={`${jobHrefPrefix}/${jobId}`} className="text-xs text-ink-muted underline">
                Open job details →
              </Link>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="visit-date">Date</Label>
              <Input id="visit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="visit-start">Start</Label>
              <Input id="visit-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="visit-end">End</Label>
              <Input id="visit-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="visit-title">Visit Label (optional)</Label>
              <Input
                id="visit-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Rough-in, Trim-out, Commissioning"
              />
            </div>
            <label className="mt-5 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
              All-day visit
            </label>
            <div className="flex flex-col gap-1">
              <Label htmlFor="visit-status">Status</Label>
              <select
                id="visit-status"
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value as ScheduleStatus)}
              >
                {SCHEDULE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Assigned Crew</Label>
            <div className="flex flex-wrap gap-1.5 rounded-md border p-2">
              {crew.length === 0 ? (
                <span className="text-xs text-ink-muted">No field crew profiles found.</span>
              ) : (
                crew.map((m) => {
                  const selected = assignees.includes(m.id)
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleAssignee(m.id)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background hover:bg-muted'
                      }`}
                    >
                      {m.full_name || 'Unnamed'}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {jobId && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Tasks on this visit</legend>
              <div className="flex max-h-48 flex-col overflow-y-auto rounded-md border p-2">
                {!jobTasks.data ? <span className="text-xs text-ink-muted">{jobTasks.isError ? 'Couldn’t load the tasks' : 'Loading…'}</span>
                  : jobTasks.data.tasks.length === 0 ? <span className="text-xs text-ink-muted">This job has no open tasks.</span>
                  : jobTasks.data.tasks.map((t) => (
                    <label key={t.id} className="flex min-h-11 items-center gap-2 break-words">
                      <input type="checkbox" className="size-4" checked={taskIds.includes(t.id)} onChange={() => toggleTask(t.id)} />
                      {t.title}
                    </label>
                  ))}
              </div>
            </fieldset>
          )}

          <div className="flex flex-col gap-1">
            <Label htmlFor="visit-notes">Dispatch Notes</Label>
            <Textarea
              id="visit-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Gate code, lift required, site contact, materials to bring..."
            />
          </div>
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2">
          {visit ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={remove.isPending}
                onClick={() => confirm('Delete this scheduled visit?') && remove.mutate()}
              >
                Delete
              </Button>
              {onMove && <Button type="button" variant="outline" size="sm" className="pointer-coarse:min-h-11" onClick={onMove}>Move…</Button>}
            </div>
          ) : <div />}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : visit ? 'Save changes' : 'Schedule visit'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
