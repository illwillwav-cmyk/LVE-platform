'use client'

import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, Camera, ChevronLeft, ChevronRight, GripVertical, Plus, SquareChartGantt } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { VisitDialog, type CrewMember } from '@/components/schedule/visit-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import {
  addDaysKey, calendarKey, combineLocalDateTime, createScheduleVisit, fetchActiveJobsForSchedule, fetchScheduledWalks, fetchSchedules,
  formatTimeRange, fromLocalDateKey, monthGridKeys, moveScheduleVisit, scheduleActiveJobsKey,
  schedulesKey, scheduleStatusTone, toLocalDateKey, walkChipLabel, weekDayKeys,
  type ScheduledWalk, type ScheduleJobInfo, type ScheduleVisit,
} from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

type ViewMode = 'day' | 'week' | 'month'

function DraggableVisit({
  visit,
  laneUserId,
  onClick,
}: {
  visit: ScheduleVisit
  laneUserId: string | null
  onClick: () => void
}) {
  const dragId = `visit:${visit.id}:${laneUserId ?? 'unassigned'}`
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: dragId,
    data: { kind: 'visit', visit, fromUserId: laneUserId },
  })
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 40 } : undefined
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-start gap-1 rounded border px-1.5 py-1 text-xs shadow-xs transition-shadow ${scheduleStatusTone(visit.status)} ${isDragging ? 'opacity-75 shadow-md' : ''}`}
    >
      <button
        type="button"
        aria-label="Drag visit"
        className="mt-0.5 cursor-grab touch-none opacity-60 hover:opacity-100"
        {...listeners}
        {...attributes}
      >
        <GripVertical className="h-3 w-3" />
      </button>
      <button type="button" onClick={onClick} className="min-w-0 flex-1 text-left">
        <div className="truncate font-semibold">
          {visit.job ? jobLabel(visit.job.job_number, visit.job.phase_no) : 'Job'}
          {visit.title ? ` · ${visit.title}` : visit.job?.title ? ` · ${visit.job.title}` : ''}
        </div>
        <div className="truncate text-[11px] opacity-80">
          {visit.all_day ? 'All day' : formatTimeRange(visit.starts_at, visit.ends_at)}
          {visit.job?.customer_name ? ` · ${visit.job.customer_name}` : ''}
        </div>
        {!!visit.taskCount && <div className="truncate text-[11px] opacity-80">{visit.taskCount === 1 ? '1 task' : `${visit.taskCount} tasks`}</div>}
      </button>
    </div>
  )
}

// A booked site walk: opens the walk. Moved by editing the walk, not dragged.
function WalkChip({ walk, href, compact }: { walk: ScheduledWalk; href: string; compact?: boolean }) {
  return (
    <Link href={href} className="flex items-start gap-1 rounded border border-violet-300 bg-violet-50 px-1.5 py-1 text-xs text-violet-900 shadow-xs">
      <Camera className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{walkChipLabel(walk)}</span>
        {!compact && <span className="block truncate text-[11px] opacity-80">{formatTimeRange(walk.visit_starts_at, walk.visit_ends_at)}{walk.customer_name ? ` · ${walk.customer_name}` : ''}</span>}
      </span>
    </Link>
  )
}

function DraggableUnscheduledJob({ job, onQuickSchedule }: { job: ScheduleJobInfo; onQuickSchedule: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `job:${job.id}`,
    data: { kind: 'job', job },
  })
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 40 } : undefined
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-start gap-1.5 rounded-md border bg-card p-2 text-xs shadow-xs ${isDragging ? 'opacity-75 shadow-md' : ''}`}
    >
      <button
        type="button"
        aria-label="Drag job onto schedule"
        className="mt-0.5 cursor-grab touch-none text-muted-foreground hover:text-foreground"
        {...listeners}
        {...attributes}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={onQuickSchedule} className="min-w-0 flex-1 text-left">
        <div className="font-mono text-[11px] text-muted-foreground">{jobLabel(job.job_number, job.phase_no)}</div>
        <div className="truncate font-medium">{job.title}</div>
        <div className="truncate text-[11px] text-muted-foreground">{job.customer_name}</div>
      </button>
    </div>
  )
}

function DroppableSlot({
  dayKey,
  laneUserId,
  isToday,
  children,
  onAdd,
}: {
  dayKey: string
  laneUserId: string | null
  isToday: boolean
  children: React.ReactNode
  onAdd: () => void
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `slot:${dayKey}:${laneUserId ?? 'unassigned'}`,
    data: { dayKey, userId: laneUserId },
  })
  return (
    <div
      ref={setNodeRef}
      className={`group/slot flex min-h-20 flex-col gap-1 border-r border-b p-1.5 transition-colors ${
        isOver ? 'bg-primary/10 ring-1 ring-inset ring-primary' : isToday ? 'bg-sky-50/40' : 'bg-background'
      }`}
    >
      {children}
      <button
        type="button"
        onClick={onAdd}
        className="mt-auto self-end rounded px-1 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/slot:opacity-100"
      >
        + Add
      </button>
    </div>
  )
}

export function ScheduleBoard({ jobHrefPrefix = '/jobs' }: { jobHrefPrefix?: '/jobs' | '/field/jobs' }) {
  const queryClient = useQueryClient()
  const todayKey = toLocalDateKey(new Date())
  const [view, setView] = useState<ViewMode>('week')
  const [anchor, setAnchor] = useState(todayKey)
  const [dialog, setDialog] = useState<{
    open: boolean
    visit: ScheduleVisit | null
    date: string
    jobId?: string
    assigneeId?: string | null
  }>({ open: false, visit: null, date: todayKey })

  const days = useMemo(() => {
    if (view === 'day') return [anchor]
    if (view === 'week') return weekDayKeys(anchor)
    return monthGridKeys(anchor)
  }, [view, anchor])

  const fromKey = days[0]
  const toKey = days[days.length - 1]

  const schedules = useQuery({
    queryKey: schedulesKey(fromKey, toKey),
    queryFn: () => fetchSchedules(createClient(), fromKey, toKey),
    refetchInterval: 30_000,
  })
  const walksLoad = useQuery({
    queryKey: ['schedules', 'walks', fromKey, toKey],
    queryFn: () => fetchScheduledWalks(createClient(), fromKey, toKey),
    refetchInterval: 30_000,
  })
  const walkHref = (id: string) => `${jobHrefPrefix === '/jobs' ? '/walks' : '/field/walks'}/${id}`
  const walksFor = (dayKey: string, laneId: string | null | 'any') => (walksLoad.data ?? []).filter((w) =>
    toLocalDateKey(new Date(w.visit_starts_at)) === dayKey && (laneId === 'any' || w.visit_assignee_id === laneId))
  const jobsLoad = useQuery({
    queryKey: scheduleActiveJobsKey,
    queryFn: () => fetchActiveJobsForSchedule(createClient()),
    staleTime: 2 * 60_000,
  })
  const { data: profiles } = useQuery(profilesQuery)

  const crew: CrewMember[] = useMemo(
    () => (profiles ?? []).filter((p) => p.role === 'tech' || p.role === 'supervisor' || p.role === 'office'),
    [profiles],
  )

  const scheduledJobIds = useMemo(
    () => new Set((schedules.data ?? []).map((v) => v.job_id)),
    [schedules.data],
  )

  const unscheduledJobs = useMemo(
    () => (jobsLoad.data ?? []).filter((j) => !scheduledJobIds.has(j.id)),
    [jobsLoad.data, scheduledJobIds],
  )

  const move = useMutation({
    mutationFn: ({ visit, dayKey, fromUserId, toUserId }: { visit: ScheduleVisit; dayKey: string; fromUserId: string | null; toUserId: string | null }) =>
      moveScheduleVisit(createClient(), visit, dayKey, fromUserId, toUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] })
      toast.success('Schedule updated')
    },
    onError: () => toast.error('Couldn’t move visit'),
  })

  const quickDropJob = useMutation({
    mutationFn: ({ job, dayKey, userId }: { job: ScheduleJobInfo; dayKey: string; userId: string | null }) =>
      createScheduleVisit(createClient(), {
        jobId: job.id,
        title: '',
        notes: '',
        startAt: combineLocalDateTime(dayKey, '08:00'),
        endAt: combineLocalDateTime(dayKey, '16:00'),
        allDay: false,
        assigneeIds: userId ? [userId] : [],
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] })
      toast.success(`Scheduled ${jobLabel(vars.job.job_number, vars.job.phase_no)}`)
    },
    onError: () => toast.error('Couldn’t schedule job'),
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function handleDragEnd(e: DragEndEvent) {
    const over = e.over?.data.current as { dayKey: string; userId: string | null } | undefined
    const active = e.active.data.current as
      | { kind: 'visit'; visit: ScheduleVisit; fromUserId: string | null }
      | { kind: 'job'; job: ScheduleJobInfo }
      | undefined
    if (!over || !active) return
    if (active.kind === 'visit') {
      const sameDay = toLocalDateKey(new Date(active.visit.starts_at)) === over.dayKey
      const sameLane = active.fromUserId === over.userId
      if (sameDay && sameLane) return
      move.mutate({ visit: active.visit, dayKey: over.dayKey, fromUserId: active.fromUserId, toUserId: over.userId })
    } else if (active.kind === 'job') {
      quickDropJob.mutate({ job: active.job, dayKey: over.dayKey, userId: over.userId })
    }
  }

  function step(dir: -1 | 1) {
    if (view === 'day') return setAnchor(addDaysKey(anchor, dir))
    if (view === 'week') return setAnchor(addDaysKey(anchor, dir * 7))
    const d = fromLocalDateKey(anchor)
    d.setMonth(d.getMonth() + dir)
    setAnchor(calendarKey(d))
  }

  const headerLabel = useMemo(() => {
    const d = fromLocalDateKey(anchor)
    if (view === 'day') return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    if (view === 'month') return d.toLocaleDateString([], { month: 'long', year: 'numeric' })
    const start = fromLocalDateKey(days[0])
    const end = fromLocalDateKey(days[6])
    return `${start.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
  }, [anchor, view, days])

  const visits = schedules.data ?? []
  const lanes: { id: string | null; label: string; sub?: string }[] = [
    { id: null, label: 'Unassigned', sub: 'Needs crew' },
    ...crew.map((c) => ({ id: c.id, label: c.full_name || 'Unnamed', sub: c.role })),
  ]

  const visitsFor = (dayKey: string, laneId: string | null) =>
    visits.filter((v) => {
      if (toLocalDateKey(new Date(v.starts_at)) !== dayKey) return false
      if (laneId === null) return v.assigneeIds.length === 0
      return v.assigneeIds.includes(laneId)
    })

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Calendar className="h-5 w-5 text-primary" />
            Schedule
          </h1>
          <div className="ml-2 flex items-center gap-1">
            <Button size="sm" variant="outline" onClick={() => setAnchor(todayKey)}>Today</Button>
            <Button size="sm" variant="outline" aria-label="Previous" onClick={() => step(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" aria-label="Next" onClick={() => step(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <span className="text-sm font-medium">{headerLabel}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5">
            {(['day', 'week', 'month'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setView(m)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  view === m ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <Link href="?view=gantt" className={buttonVariants({ size: 'sm', variant: 'outline' })}>
            <SquareChartGantt className="mr-1 h-4 w-4" />
            Gantt
          </Link>
          <Button size="sm" onClick={() => setDialog({ open: true, visit: null, date: anchor })}>
            <Plus className="mr-1 h-4 w-4" />
            Schedule visit
          </Button>
        </div>
      </header>

      {schedules.isError && <LoadError what="the schedule" onRetry={() => schedules.refetch()} />}

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
          {/* Main Calendar Grid */}
          <div className="min-w-0 flex-1 overflow-x-auto rounded-md border">
            {view === 'month' ? (
              <div className="min-w-[700px]">
                <div className="grid grid-cols-7 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div key={d} className="border-r px-2 py-1.5 last:border-r-0">{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {days.map((dayKey) => {
                    const d = fromLocalDateKey(dayKey)
                    const inMonth = d.getMonth() === fromLocalDateKey(anchor).getMonth()
                    const dayVisits = visits.filter((v) => toLocalDateKey(new Date(v.starts_at)) === dayKey)
                    return (
                      <div
                        key={dayKey}
                        className={`flex min-h-28 flex-col gap-1 border-r border-b p-1.5 ${
                          dayKey === todayKey ? 'bg-sky-50/40' : inMonth ? 'bg-background' : 'bg-muted/20 text-muted-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className={dayKey === todayKey ? 'rounded-full bg-primary px-1.5 font-semibold text-primary-foreground' : ''}>
                            {d.getDate()}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDialog({ open: true, visit: null, date: dayKey })}
                            className="rounded px-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            +
                          </button>
                        </div>
                        {walksFor(dayKey, 'any').map((w) => <WalkChip key={w.id} walk={w} href={walkHref(w.id)} compact />)}
                        {dayVisits.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setDialog({ open: true, visit: v, date: dayKey })}
                            className={`truncate rounded border px-1.5 py-0.5 text-left text-[11px] font-medium ${scheduleStatusTone(v.status)}`}
                          >
                            {v.all_day ? 'All day' : formatTimeRange(v.starts_at, v.ends_at)} · {v.job ? jobLabel(v.job.job_number, v.job.phase_no) : 'Job'}
                          </button>
                        ))}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className={view === 'week' ? 'min-w-[860px]' : 'min-w-[420px]'}>
                {/* Day Header Row */}
                <div
                  className="grid border-b bg-muted/40 text-xs font-medium"
                  style={{ gridTemplateColumns: `160px repeat(${days.length}, minmax(0, 1fr))` }}
                >
                  <div className="border-r px-3 py-2 text-muted-foreground">Crew</div>
                  {days.map((dayKey) => {
                    const d = fromLocalDateKey(dayKey)
                    const isToday = dayKey === todayKey
                    return (
                      <div key={dayKey} className={`border-r px-2 py-2 last:border-r-0 ${isToday ? 'bg-sky-100/60 text-primary' : ''}`}>
                        <div>{d.toLocaleDateString([], { weekday: 'short' })}</div>
                        <div className="text-sm font-semibold">{d.toLocaleDateString([], { month: 'short', day: 'numeric' })}</div>
                      </div>
                    )
                  })}
                </div>

                {/* Crew Swimlanes */}
                {lanes.map((lane) => (
                  <div
                    key={lane.id ?? 'unassigned'}
                    className="grid"
                    style={{ gridTemplateColumns: `160px repeat(${days.length}, minmax(0, 1fr))` }}
                  >
                    <div className="border-r border-b bg-muted/15 px-3 py-2">
                      <div className="truncate text-sm font-medium">{lane.label}</div>
                      {lane.sub && <div className="text-[11px] capitalize text-muted-foreground">{lane.sub}</div>}
                    </div>
                    {days.map((dayKey) => (
                      <DroppableSlot
                        key={`${lane.id ?? 'unassigned'}-${dayKey}`}
                        dayKey={dayKey}
                        laneUserId={lane.id}
                        isToday={dayKey === todayKey}
                        onAdd={() => setDialog({ open: true, visit: null, date: dayKey, assigneeId: lane.id })}
                      >
                        {walksFor(dayKey, lane.id).map((w) => <WalkChip key={w.id} walk={w} href={walkHref(w.id)} />)}
                        {visitsFor(dayKey, lane.id).map((v) => (
                          <DraggableVisit
                            key={v.id}
                            visit={v}
                            laneUserId={lane.id}
                            onClick={() => setDialog({ open: true, visit: v, date: dayKey })}
                          />
                        ))}
                      </DroppableSlot>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Unscheduled Active Jobs Sidebar (drag onto grid to schedule!) */}
          <aside className="flex w-full shrink-0 flex-col gap-2 rounded-md border p-3 xl:w-64" aria-label="Unscheduled jobs">
            <div>
              <h2 className="text-sm font-semibold">Unscheduled Jobs ({unscheduledJobs.length})</h2>
              <p className="text-xs text-muted-foreground">Drag a job onto any tech &amp; day slot, or click to schedule.</p>
            </div>
            {unscheduledJobs.length === 0 ? (
              <p className="text-xs text-muted-foreground">All active jobs are on the calendar for this range.</p>
            ) : (
              <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
                {unscheduledJobs.map((job) => (
                  <DraggableUnscheduledJob
                    key={job.id}
                    job={job}
                    onQuickSchedule={() => setDialog({ open: true, visit: null, date: anchor, jobId: job.id })}
                  />
                ))}
              </div>
            )}
          </aside>
        </div>
      </DndContext>

      {dialog.open && (
        <VisitDialog
          key={`${dialog.visit?.id ?? 'new'}-${dialog.date}-${dialog.jobId ?? ''}-${dialog.assigneeId ?? ''}`}
          open={dialog.open}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
          visit={dialog.visit}
          defaultDate={dialog.date}
          defaultJobId={dialog.jobId}
          defaultAssigneeId={dialog.assigneeId}
          jobs={jobsLoad.data ?? []}
          crew={crew}
          jobHrefPrefix={jobHrefPrefix}
        />
      )}
    </div>
  )
}
