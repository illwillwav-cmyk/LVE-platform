'use client'

import { DndContext, MouseSensor, PointerSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, ChevronLeft, ChevronRight, GripVertical, Plus, SquareChartGantt } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { LookAhead } from '@/components/schedule/look-ahead'
import { VisitDialog, type CrewMember } from '@/components/schedule/visit-dialog'
import { Segmented } from '@/components/plans/pin-list'
import { Button, buttonVariants } from '@/components/ui/button'
import { MonoId, STATUS_EDGE } from '@/components/ui/status-chip'
import { CARD_COUNT, CARD_HEAD, PageHead } from '@/components/ui/studio-page'
import { fieldRulesQuery, workday } from '@/lib/field-rules'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { aheadDays, type AheadRange } from '@/lib/look-ahead'
import {
  addDaysKey, calendarKey, combineLocalDateTime, createScheduleVisit, fetchActiveJobsForSchedule, fetchScheduledWalks, fetchSchedules,
  formatTimeRange, fromLocalDateKey, monthGridKeys, moveScheduleVisit, scheduleActiveJobsKey,
  SCHEDULE_STATUSES, schedulesKey, toLocalDateKey, visitTone, walkChipLabel, weekDayKeys,
  type ScheduledWalk, type ScheduleJobInfo, type ScheduleVisit,
} from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

type ViewMode = 'day' | 'week' | 'month' | 'ahead'
const VIEWS: ViewMode[] = ['day', 'week', 'month', 'ahead']
const RANGES: { id: AheadRange; label: string }[] = [{ id: '2', label: '2 wk' }, { id: '3', label: '3 wk' }, { id: 'month', label: 'Month' }]
// From lg up the Look-ahead is the default; phones keep the week.
const WIDE = '(min-width: 1024px)'
const onWide = (cb: () => void) => {
  const m = matchMedia(WIDE)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

// Below 1024 px every control is a 44 px target.
const TOUCH = 'max-lg:min-h-11! pointer-coarse:min-h-11!'
// A visit card: the Studio status edge on a white card; a cancelled one is also struck through, so colour is never the only signal.
const visitCard = (status: string) =>
  `border border-l-[3px] border-line bg-surface text-ink ${STATUS_EDGE[visitTone(status)]} ${status === 'cancelled' ? 'text-ink-muted line-through' : ''}`
// The status word for anything but a plain scheduled visit.
const statusWord = (status: string) => status === 'scheduled' ? '' : SCHEDULE_STATUSES.find((s) => s.value === status)?.label ?? ''

export function DraggableVisit({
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
      className={`group flex items-start gap-1 rounded-md px-1.5 py-1 text-xs shadow-xs transition-shadow ${visitCard(visit.status)} ${isDragging ? 'opacity-75 shadow-md' : ''}`}
    >
      <button
        type="button"
        aria-label="Drag visit"
        className={`mt-0.5 flex cursor-grab touch-none items-center justify-center text-ink-muted hover:text-ink max-lg:mt-0 max-lg:min-w-6 ${TOUCH}`}
        {...listeners}
        {...attributes}
      >
        <GripVertical className="h-3 w-3" />
      </button>
      <button type="button" onClick={onClick} className={`min-w-0 flex-1 text-left ${TOUCH}`}>
        <div className="flex min-w-0 items-center gap-1 font-semibold">
          <span className="shrink-0 font-mono text-[11px] text-ink2">{visit.job ? jobLabel(visit.job.job_number, visit.job.phase_no) : 'Job'}</span>
          <span className="truncate">{visit.title ? visit.title : visit.job?.title ?? ''}</span>
        </div>
        <div className="truncate text-[11px] text-ink-muted">
          {visit.all_day ? 'All day' : formatTimeRange(visit.starts_at, visit.ends_at)}
          {visit.job?.customer_name ? ` · ${visit.job.customer_name}` : ''}
        </div>
        {/* the word as well as the edge colour */}
        {statusWord(visit.status) && <div className="text-[11px] font-semibold text-ink2">{statusWord(visit.status)}</div>}
        {!!visit.taskCount && <div className="truncate text-[11px] text-ink-muted">{visit.taskCount === 1 ? '1 task' : `${visit.taskCount} tasks`}</div>}
      </button>
    </div>
  )
}

// A booked site walk: opens the walk. Moved by editing the walk, not dragged.
function WalkChip({ walk, href, compact }: { walk: ScheduledWalk; href: string; compact?: boolean }) {
  return (
    <Link href={href} className={`flex items-start gap-1 rounded-md border border-l-[3px] border-line border-l-status-review bg-status-review-50 px-1.5 py-1 text-xs text-status-review-ink shadow-xs ${TOUCH}`}>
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
      className={`flex items-start gap-1.5 rounded-lg border border-line bg-surface p-2 text-xs shadow-xs ${isDragging ? 'opacity-75 shadow-md' : ''}`}
    >
      <button
        type="button"
        aria-label="Drag job onto schedule"
        className={`mt-0.5 flex cursor-grab touch-none items-center justify-center text-ink-muted hover:text-ink max-lg:mt-0 max-lg:min-w-8 ${TOUCH}`}
        {...listeners}
        {...attributes}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={onQuickSchedule} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
        <MonoId>{jobLabel(job.job_number, job.phase_no)}</MonoId>
        <span className="w-full truncate font-medium text-ink">{job.title}</span>
        <span className="w-full truncate text-[11px] text-ink-muted">{job.customer_name}</span>
      </button>
    </div>
  )
}

function DroppableSlot({
  dayKey,
  laneUserId,
  isToday,
  laneLabel,
  children,
  onAdd,
}: {
  dayKey: string
  laneUserId: string | null
  isToday: boolean
  laneLabel: string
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
      className={`group/slot flex min-h-20 flex-col gap-1 border-r border-b border-line2 p-1.5 transition-colors ${
        isOver ? 'bg-navy-50 ring-1 ring-inset ring-navy' : isToday ? 'bg-navy-50/50' : 'bg-surface'
      }`}
    >
      {children}
      <button
        type="button"
        onClick={onAdd}
        aria-label={`Schedule a visit for ${laneLabel} on ${new Date(`${dayKey}T00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
        className={`mt-auto self-end rounded px-1 py-0.5 text-[11px] text-ink-muted opacity-0 transition-opacity hover:bg-sunken hover:text-ink group-hover/slot:opacity-100 focus-visible:opacity-100 max-lg:opacity-100 ${TOUCH}`}
      >
        + Add
      </button>
    </div>
  )
}

export function ScheduleBoard({ jobHrefPrefix = '/jobs' }: { jobHrefPrefix?: '/jobs' | '/field/jobs' }) {
  const queryClient = useQueryClient()
  const todayKey = toLocalDateKey(new Date())
  const params = useSearchParams()
  const wide = useSyncExternalStore(onWide, () => matchMedia(WIDE).matches, () => false)
  const asked = params.get('view') as ViewMode | null
  const view: ViewMode = asked && VIEWS.includes(asked) ? asked : wide ? 'ahead' : 'week'
  const range: AheadRange = RANGES.find((r) => r.id === params.get('range'))?.id ?? '3'
  // ?view=ahead&range=2|3|month, kept in the address without a server round trip
  const setView = (v: ViewMode, r: AheadRange = range) => {
    const q = new URLSearchParams(params)
    q.set('view', v)
    if (v === 'ahead') q.set('range', r)
    else q.delete('range')
    window.history.replaceState(null, '', `?${q}`)
  }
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
    if (view === 'ahead') return aheadDays(anchor, range, true)
    return monthGridKeys(anchor)
  }, [view, anchor, range])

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
    toLocalDateKey(new Date(w.visit_starts_at)) === dayKey && (laneId === 'any' || (laneId === null ? !w.assignee_ids.length : w.assignee_ids.includes(laneId))))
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

  const day = workday(useQuery(fieldRulesQuery).data)   // new visits: Settings → Field rules' work day
  const quickDropJob = useMutation({
    mutationFn: ({ job, dayKey, userId }: { job: ScheduleJobInfo; dayKey: string; userId: string | null }) =>
      createScheduleVisit(createClient(), {
        jobId: job.id,
        title: '',
        notes: '',
        startAt: combineLocalDateTime(dayKey, day.starts),
        endAt: combineLocalDateTime(dayKey, day.ends),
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
  // The Look-ahead's bars are whole buttons: a mouse starts on a small move, a finger on a 200 ms press so swipes still scroll.
  const aheadSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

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
    if (view === 'week' || (view === 'ahead' && range !== 'month')) return setAnchor(addDaysKey(anchor, dir * 7))
    const d = fromLocalDateKey(anchor)
    d.setDate(1)   // Jan 30 + 1 month is March 2 otherwise
    d.setMonth(d.getMonth() + dir)
    setAnchor(calendarKey(d))
  }

  const headerLabel = useMemo(() => {
    const d = fromLocalDateKey(anchor)
    if (view === 'day') return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    if (view === 'month') return d.toLocaleDateString([], { month: 'long', year: 'numeric' })
    const start = fromLocalDateKey(days[0])
    const end = fromLocalDateKey(days[view === 'ahead' ? days.length - 1 : 6])
    const label = `${start.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
    return view === 'ahead' ? `${label} · ${crew.length === 1 ? '1 person' : `${crew.length} people`}` : label
  }, [anchor, view, days, crew.length])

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
      <PageHead
        eyebrow={headerLabel}
        title="Schedule"
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="outline" className={TOUCH} onClick={() => setAnchor(todayKey)}>Today</Button>
              <Button size="sm" variant="outline" className={`${TOUCH} max-lg:min-w-11`} aria-label="Previous" onClick={() => step(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="outline" className={`${TOUCH} max-lg:min-w-11`} aria-label="Next" onClick={() => step(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {/* lower-case words drawn capitalised: the buttons keep their names (day, week, month) */}
            <Segmented label="View" value={view} onChange={(v) => setView(v)}
              options={(['day', 'week', 'month'] as const).map((m) => ({ id: m, label: <span className="capitalize">{m}</span> }))} />
            <Segmented<AheadRange | 'off'> label="Look-ahead" value={view === 'ahead' ? range : 'off'} onChange={(r) => setView('ahead', r as AheadRange)}
              options={RANGES} />
            <Link href="?view=gantt" className={buttonVariants({ size: 'sm', variant: 'outline', className: TOUCH })}>
              <SquareChartGantt className="mr-1 h-4 w-4" />
              Gantt
            </Link>
            <Button size="sm" className={TOUCH} onClick={() => setDialog({ open: true, visit: null, date: anchor })}>
              <Plus className="mr-1 h-4 w-4" />
              Schedule visit
            </Button>
          </>
        }
      />

      {schedules.isError && <LoadError what="the schedule" onRetry={() => schedules.refetch()} />}

      <DndContext sensors={view === 'ahead' ? aheadSensors : sensors} collisionDetection={view === 'ahead' ? pointerWithin : undefined} onDragEnd={handleDragEnd}>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
          {view === 'ahead' ? (
            <div className="min-w-0 flex-1">
              <LookAhead visits={visits} walks={walksLoad.data ?? []} crew={crew} jobs={jobsLoad.data ?? []} anchor={anchor} range={range}
                todayKey={todayKey} queryKey={schedulesKey(fromKey, toKey)} jobHrefPrefix={jobHrefPrefix} walkHref={walkHref} />
            </div>
          ) : (
          /* Main Calendar Grid */
          <div className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
            {view === 'month' ? (
              <div className="min-w-[700px]">
                <div className="grid grid-cols-7 border-b border-line bg-sunken text-xs font-medium text-ink-muted">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div key={d} className="border-r border-line px-2 py-1.5 last:border-r-0">{d}</div>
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
                        className={`flex min-h-28 flex-col gap-1 border-r border-b border-line2 p-1.5 ${
                          dayKey === todayKey ? 'bg-navy-50/50' : inMonth ? 'bg-surface' : 'bg-sunken/60 text-ink-muted'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className={dayKey === todayKey ? 'rounded-full bg-navy px-1.5 font-semibold text-white' : ''}>
                            {d.getDate()}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDialog({ open: true, visit: null, date: dayKey })}
                            aria-label={`Schedule a visit on ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`}
                            className={`rounded px-1 text-[11px] text-ink-muted hover:bg-sunken hover:text-ink max-lg:min-w-11 ${TOUCH}`}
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
                            className={`truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ${visitCard(v.status)} ${TOUCH}`}
                          >
                            {v.all_day ? 'All day' : formatTimeRange(v.starts_at, v.ends_at)} · {v.job ? jobLabel(v.job.job_number, v.job.phase_no) : 'Job'}
                            {statusWord(v.status) && ` · ${statusWord(v.status)}`}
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
                  className="grid border-b border-line bg-sunken text-xs font-medium text-ink-muted"
                  style={{ gridTemplateColumns: `160px repeat(${days.length}, minmax(0, 1fr))` }}
                >
                  <div className="border-r border-line px-3 py-2">Crew</div>
                  {days.map((dayKey) => {
                    const d = fromLocalDateKey(dayKey)
                    const isToday = dayKey === todayKey
                    return (
                      <div key={dayKey} className={`border-r border-line px-2 py-2 last:border-r-0 ${isToday ? 'bg-navy-50 text-navy' : ''}`}>
                        <div>{d.toLocaleDateString([], { weekday: 'short' })}</div>
                        <div className={`text-sm font-semibold ${isToday ? '' : 'text-ink'}`}>{d.toLocaleDateString([], { month: 'short', day: 'numeric' })}</div>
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
                    <div className="border-r border-b border-line2 bg-sunken/50 px-3 py-2">
                      <div className="truncate text-sm font-medium text-ink">{lane.label}</div>
                      {lane.sub && <div className="text-[11px] capitalize text-ink-muted">{lane.sub}</div>}
                    </div>
                    {days.map((dayKey) => (
                      <DroppableSlot
                        key={`${lane.id ?? 'unassigned'}-${dayKey}`}
                        dayKey={dayKey}
                        laneUserId={lane.id}
                        isToday={dayKey === todayKey}
                        laneLabel={lane.label}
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
          )}

          {/* Unscheduled Active Jobs Sidebar (drag onto grid to schedule!) */}
          <aside className="flex w-full shrink-0 flex-col gap-2 rounded-xl border border-line bg-surface p-3 shadow-card xl:w-64" aria-label="Unscheduled jobs">
            <div>
              <div className="flex items-center gap-2"><h2 className={CARD_HEAD}>Unscheduled</h2><span className={CARD_COUNT}>{unscheduledJobs.length}</span></div>
              <p className="text-xs text-ink-muted">Drag a job onto any tech &amp; day slot, or click to schedule.</p>
            </div>
            {unscheduledJobs.length === 0 ? (
              <p className="text-xs text-ink-muted">All active jobs are on the calendar for this range.</p>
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
