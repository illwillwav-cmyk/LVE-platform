'use client'

// The Look-ahead: crew as rows, weekdays as columns, one bar per visit per person. Drag a bar sideways to move the visit,
// onto another row to swap the person (their tasks follow), stretch a multi-day bar by either end, or drag a visit from
// the Unassigned tray onto a row. Lives inside the Schedule board's DndContext (its sensors and collision detection).
import { useDndMonitor, useDraggable, useDroppable, type DragEndEvent, type DragOverEvent, type DragStartEvent } from '@dnd-kit/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { VisitDialog, type CrewMember } from '@/components/schedule/visit-dialog'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_COUNT, CARD_HEAD } from '@/components/ui/studio-page'
import { useReadOnly } from '@/components/view-as/context'
import { jobLabel } from '@/lib/job-common'
import {
  aheadDays, barsFor, conflicts, daysBetween, isWeekend, jobColor, planDrag, planDrop, visitSpan, weeklyLoad,
  type AheadRange, type Bar, type DropPlan,
} from '@/lib/look-ahead'
import {
  addDaysKey, applyLookAheadChange, applyLookAheadDrop, formatTimeRange, fromLocalDateKey, startOfWeekKey, toLocalDateKey, walkChipLabel,
  type LookAheadChange, type ScheduledWalk, type ScheduleJobInfo, type ScheduleVisit,
} from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

type Drag = { ahead: 'bar' | 'start' | 'end'; visit: ScheduleVisit; fromUserId: string } | { ahead: 'tray'; visit: ScheduleVisit; fromUserId: null }
type Cell = { dayKey: string; userId: string }
type DropVars = { visit: ScheduleVisit; plan: DropPlan; fromUserId: string | null; toUserId: string; focus?: boolean }

const NAME_W = 168
const LOAD_W = 104
const COL_MIN = 56
// Phones: every word in main is at least 16 px.
const SMALL = 'text-xs max-sm:text-base'

const dayText = (k: string) => fromLocalDateKey(k).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
const monthDay = (k: string) => fromLocalDateKey(k).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const spanText = ({ first, last }: { first: string; last: string }) => (first === last ? dayText(first) : `${dayText(first)} – ${dayText(last)}`)
const shortName = (full: string) => {
  const [a, ...rest] = full.trim().split(/\s+/)
  return rest.length ? `${a} ${rest.at(-1)![0]}.` : a
}
const visitLabel = (v: ScheduleVisit) => (v.job ? jobLabel(v.job.job_number, v.job.phase_no) : 'Visit')
const visitTitle = (v: ScheduleVisit) => v.title || v.job?.title || ''
const visitTime = (v: ScheduleVisit) => (v.all_day ? 'All day' : formatTimeRange(v.starts_at, v.ends_at))
const withPlan = (visits: ScheduleVisit[], p: DropPlan) =>
  visits.map((v) => (v.id === p.visitId ? { ...v, starts_at: p.starts_at, ends_at: p.ends_at, assigneeIds: p.assigneeIds } : v))
const jobVars = (v: ScheduleVisit) => {
  const c = jobColor(v.job?.job_number)
  return { '--jc': c.edge, '--jb': c.bg, '--jl': c.line } as React.CSSProperties
}

function DayCell({ cell, col, isToday, weekStart }: { cell: Cell; col: number; isToday: boolean; weekStart: boolean }) {
  const { isOver, setNodeRef } = useDroppable({ id: `ahead-cell:${cell.userId}:${cell.dayKey}`, data: cell })
  return (
    <div ref={setNodeRef} data-cell-day={cell.dayKey} style={{ gridColumn: col + 1, gridRow: '1 / -1' }}
      className={`border-l ${weekStart ? 'border-line' : 'border-line2'} ${isOver ? 'bg-navy-50 ring-1 ring-navy ring-inset' : isToday ? 'bg-navy/5' : ''}`} />
  )
}

// A stretch handle: drags one end of a multi-day bar. 44 px wide on a touch screen.
// On a touch screen a bar under 3 columns has none: two 44 px handles would cover it (Move… changes its days instead).
function StretchHandle({ side, bar, onOpen }: { side: 'start' | 'end'; bar: Bar<ScheduleVisit>; onOpen: () => void }) {
  const { listeners, setNodeRef } = useDraggable({
    id: `ahead-${side}:${bar.visit.id}:${bar.userId}`,
    data: { ahead: side, visit: bar.visit, fromUserId: bar.userId } satisfies Drag,
  })
  return (
    <span ref={setNodeRef} {...listeners} aria-hidden onClick={onOpen} data-stretch={side}
      className={`absolute inset-y-0 z-10 w-2 cursor-ew-resize select-none pointer-coarse:w-11 ${bar.span < 3 ? 'pointer-coarse:hidden' : ''} ${side === 'start' ? 'left-0' : 'right-0'}`} />
  )
}

function AheadBar({ bar, cf, dep, canDrag, onOpen, onKey }: {
  bar: Bar<ScheduleVisit>; cf: boolean; dep: boolean; canDrag: boolean; onOpen: () => void; onKey: (e: React.KeyboardEvent) => void
}) {
  const v = bar.visit
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `ahead:${v.id}:${bar.userId}`, data: { ahead: 'bar', visit: v, fromUserId: bar.userId } satisfies Drag, disabled: !canDrag,
  })
  const span = visitSpan(v)
  const stretchy = canDrag && (span.first !== span.last || v.all_day)
  const edge = cf ? 'border-status-block border-l-status-block shadow-[0_0_0_2px_rgba(215,38,61,.18)] bg-[image:repeating-linear-gradient(135deg,rgba(215,38,61,.06)_0_6px,transparent_6px_12px)]'
    : 'border-[var(--jl)] border-l-[var(--jc)]'
  return (
    <div ref={setNodeRef} data-bar={`${v.id}:${bar.userId}`} data-conflict={cf || undefined} data-dep={dep || undefined}
      style={{ ...jobVars(v), gridColumn: `${bar.col + 1} / span ${bar.span}`, gridRow: bar.lane + 1, zIndex: isDragging ? 40 : 1,
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
      className="relative mx-[3px] my-0.5 min-w-0">
      <button type="button" {...(canDrag ? listeners : {})} onClick={onOpen} onKeyDown={onKey} onContextMenu={(e) => { if (canDrag) e.preventDefault() }}
        className={`flex h-full w-full flex-col justify-center overflow-hidden rounded-[7px] border border-l-[3px] bg-[var(--jb)] px-2 text-left leading-tight select-none [-webkit-touch-callout:none] ${SMALL} ${edge} ${dep ? 'border-dashed' : ''} ${bar.clippedStart ? 'rounded-l-none' : ''} ${bar.clippedEnd ? 'rounded-r-none' : ''} ${canDrag ? 'cursor-grab' : ''} ${isDragging ? 'opacity-80 shadow-md' : ''} ${v.status === 'cancelled' ? 'line-through opacity-70' : ''}`}>
        <b className="block truncate font-semibold text-ink"><span className="font-mono">{visitLabel(v)}</span> {visitTitle(v)}</b>
        <span className="block truncate text-ink2">{visitTime(v)}</span>
        {cf && <span className="sr-only">Double-booked.</span>}
        {dep && <span className="sr-only">Waiting on an open problem.</span>}
      </button>
      {stretchy && <><StretchHandle side="start" bar={bar} onOpen={onOpen} /><StretchHandle side="end" bar={bar} onOpen={onOpen} /></>}
    </div>
  )
}

function TrayVisit({ visit, canDrag, onOpen }: { visit: ScheduleVisit; canDrag: boolean; onOpen: () => void }) {
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `ahead-tray:${visit.id}`, data: { ahead: 'tray', visit, fromUserId: null } satisfies Drag, disabled: !canDrag,
  })
  return (
    <li ref={setNodeRef} style={{ ...jobVars(visit), transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, zIndex: isDragging ? 40 : undefined }}
      className="relative">
      <button type="button" {...(canDrag ? listeners : {})} onClick={onOpen} onContextMenu={(e) => { if (canDrag) e.preventDefault() }}
        className={`flex min-h-11 w-full flex-col gap-1 rounded-[7px] border border-l-[3px] border-[var(--jl)] border-l-[var(--jc)] bg-[var(--jb)] px-3 py-2.5 text-left text-[13px] max-sm:text-base select-none [-webkit-touch-callout:none] ${canDrag ? 'cursor-grab' : ''} ${isDragging ? 'opacity-80 shadow-md' : ''}`}>
        <b className="block truncate font-semibold text-ink"><span className="font-mono">{visitLabel(visit)}</span> {visitTitle(visit)}</b>
        <span className="block truncate text-ink2">{spanText(visitSpan(visit))} · {visitTime(visit)}</span>
      </button>
    </li>
  )
}

// Move…: the phone and keyboard way to do what a drag does.
function MoveSheet({ target, crew, onClose, onMove }: {
  target: { visit: ScheduleVisit; fromUserId: string | null }; crew: CrewMember[]; onClose: () => void; onMove: (plan: DropPlan, toUserId: string) => void
}) {
  const span = visitSpan(target.visit)
  const [to, setTo] = useState(target.fromUserId ?? '')
  const [start, setStart] = useState(span.first)
  const [end, setEnd] = useState(span.last)
  const move = () => onMove(planDrop({ visit: target.visit, fromUserId: target.fromUserId, toUserId: to, newStart: start, newEnd: end || start }), to)
  return (
    <TechSheet open onOpenChange={(o) => { if (!o) onClose() }} title={`Move ${visitLabel(target.visit)}`} subtitle={visitTitle(target.visit)}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" className="min-h-11 text-base" onClick={onClose}>Cancel</Button>
          <Button className="min-h-11 text-base" disabled={!to || !start} onClick={move}>Move</Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ahead-move-person">{target.fromUserId ? 'Move to' : 'Person'}</Label>
          <select id="ahead-move-person" value={to} onChange={(e) => setTo(e.target.value)}
            className="h-11 rounded-lg border border-line bg-surface px-3 text-base text-ink">
            {!to && <option value="">Choose a person</option>}
            {crew.map((c) => <option key={c.id} value={c.id}>{c.full_name || 'Unnamed'}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ahead-move-start">Start</Label>
            <Input id="ahead-move-start" type="date" className="h-11 text-base" value={start} onChange={(e) => {
              setStart(e.target.value)
              if (e.target.value) setEnd(addDaysKey(e.target.value, daysBetween(span.first, span.last)))
            }} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ahead-move-end">End</Label>
            <Input id="ahead-move-end" type="date" className="h-11 text-base" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <p className="text-sm text-ink-muted">The visit keeps its times. Its tasks go with the person.</p>
      </div>
    </TechSheet>
  )
}

export function LookAhead({ visits, walks, crew, jobs, anchor, range, todayKey, queryKey, jobHrefPrefix, walkHref }: {
  visits: ScheduleVisit[]; walks: ScheduledWalk[]; crew: CrewMember[]; jobs: ScheduleJobInfo[]; anchor: string; range: AheadRange; todayKey: string
  queryKey: readonly unknown[]; jobHrefPrefix: '/jobs' | '/field/jobs'; walkHref: (id: string) => string
}) {
  const queryClient = useQueryClient()
  const { readOnly } = useReadOnly()
  const canDrag = !readOnly
  const [weekends, setWeekends] = useState(false)
  const days = useMemo(() => aheadDays(anchor, range, weekends), [anchor, range, weekends])
  const allDays = useMemo(() => aheadDays(anchor, range, true), [anchor, range])
  const [opened, setOpened] = useState<{ visit: ScheduleVisit; fromUserId: string | null } | null>(null)
  const [moving, setMoving] = useState<{ visit: ScheduleVisit; fromUserId: string | null } | null>(null)
  const drag = useRef<{ data: Drag; startDay: string | null } | null>(null)
  const [preview, setPreview] = useState<{ kind: Drag['ahead']; visitId: string; plan: DropPlan | null } | null>(null)
  const lastDrop = useRef(0)
  // A bar moved with the keyboard renders anew (another row); focus follows it once it is drawn.
  const focusBar = useRef<string | null>(null)
  useEffect(() => {
    if (!focusBar.current) return
    const el = document.querySelector<HTMLElement>(`[data-bar="${focusBar.current}"] > button`)
    if (el) {
      focusBar.current = null
      requestAnimationFrame(() => el.focus())
    }
  })
  const nameOf = (id: string) => crew.find((c) => c.id === id)?.full_name || 'Unnamed'

  // Dashed bars: a visit with a linked task that has an open problem.
  const jobIds = useMemo(() => [...new Set(visits.filter((v) => v.taskIds?.length).map((v) => v.job_id))].sort(), [visits])
  const blocked = useQuery({
    queryKey: ['schedules', 'blocked', jobIds],
    enabled: jobIds.length > 0,
    queryFn: async () => {
      const { data, error } = await createClient().from('roadblocks').select('task_id').eq('status', 'open').in('job_id', jobIds)
      if (error) throw error
      return data.flatMap((r) => (r.task_id ? [r.task_id] : []))
    },
  })
  const blockedTasks = new Set(blocked.data ?? [])
  const isDep = (v: ScheduleVisit) => (v.taskIds ?? []).some((t) => blockedTasks.has(t))

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['schedules'] })
    queryClient.invalidateQueries({ queryKey: ['tasks'] })
  }
  const undo = useMutation({
    mutationFn: (c: LookAheadChange) => applyLookAheadChange(createClient(), c),
    onSuccess: () => toast.success('Move undone'),
    onError: () => toast.error('Couldn’t undo the move'),
    onSettled: refresh,
  })
  const drop = useMutation({
    mutationFn: (p: DropVars) => applyLookAheadDrop(createClient(), p),
    onMutate: async (p) => {
      await queryClient.cancelQueries({ queryKey })
      const prev = queryClient.getQueryData<ScheduleVisit[]>(queryKey)
      queryClient.setQueryData<ScheduleVisit[]>(queryKey, (old) => old && withPlan(old, p.plan))
      if (p.focus) focusBar.current = `${p.visit.id}:${p.toUserId}`
      return { prev }
    },
    onError: (_e, _p, ctx) => {
      queryClient.setQueryData(queryKey, ctx?.prev)
      toast.error('Couldn’t move the visit')
    },
    onSuccess: ({ change, undo: back }, p) => {
      const who = p.toUserId !== p.fromUserId ? `${nameOf(p.toUserId).split(' ')[0]}, ` : ''
      const n = change.addTasks.length
      toast.success(`Moved ${visitLabel(p.visit)} to ${who}${spanText(visitSpan(p.plan))}${n ? ` · ${n === 1 ? '1 task' : `${n} tasks`}` : ''}`,
        { action: { label: 'Undo', onClick: () => undo.mutate(back) } })
    },
    onSettled: refresh,
  })
  const go = (visit: ScheduleVisit, plan: DropPlan, fromUserId: string | null, toUserId: string, focus = false) => {
    if (!plan.noop) drop.mutate({ visit, plan, fromUserId, toUserId, focus })
  }

  const planFor = (d: Drag, grabDay: string | null, over: Cell) => planDrag(d.ahead, d.visit, d.fromUserId, grabDay, over)
  const overCell = (e: DragOverEvent | DragEndEvent) => {
    const o = e.over?.data.current as Partial<Cell> | undefined
    return o?.dayKey && o.userId ? (o as Cell) : null
  }
  useDndMonitor({
    onDragStart(e: DragStartEvent) {
      const d = e.active.data.current as Drag | undefined
      if (!d?.ahead) return
      // The day under the pointer at the start, so a long bar grabbed by its middle keeps its offset.
      const ev = e.activatorEvent as MouseEvent | TouchEvent | null
      const pt = ev && ('touches' in ev ? ev.touches[0] : ev)
      const under = pt ? document.elementsFromPoint(pt.clientX, pt.clientY).find((el) => el instanceof HTMLElement && el.dataset.cellDay) : undefined
      drag.current = { data: d, startDay: (under as HTMLElement | undefined)?.dataset.cellDay ?? null }
      setPreview({ kind: d.ahead, visitId: d.visit.id, plan: null })
    },
    onDragOver(e) {
      const r = drag.current
      if (!r) return
      const o = overCell(e)
      if (o && r.startDay === null) r.startDay = o.dayKey
      setPreview({ kind: r.data.ahead, visitId: r.data.visit.id, plan: o ? planFor(r.data, r.startDay, o) : null })
    },
    onDragEnd(e) {
      const r = drag.current
      drag.current = null
      setPreview(null)
      if (!r) return
      lastDrop.current = Date.now()
      const o = overCell(e)
      if (o) go(r.data.visit, planFor(r.data, r.startDay, o), r.data.fromUserId, r.data.ahead === 'bar' || r.data.ahead === 'tray' ? o.userId : r.data.fromUserId)
    },
    onDragCancel() {
      drag.current = null
      setPreview(null)
    },
  })

  // Arrow keys move a focused bar a day (skipping hidden weekends); Shift+Up/Down hands it to the next person.
  function onKey(bar: Bar<ScheduleVisit>, e: React.KeyboardEvent) {
    if (!canDrag) return
    const v = bar.visit
    const { first } = visitSpan(v)
    if (!e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      const dir = e.key === 'ArrowRight' ? 1 : -1
      let d = addDaysKey(first, dir)
      while (!weekends && isWeekend(d)) d = addDaysKey(d, dir)
      go(v, planDrop({ visit: v, fromUserId: bar.userId, toUserId: bar.userId, newStart: d }), bar.userId, bar.userId, true)
    } else if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const next = crew[bar.row + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) go(v, planDrop({ visit: v, fromUserId: bar.userId, toUserId: next.id, newStart: first }), bar.userId, next.id, true)
    }
  }
  // A drop ends with a click on the bar under the pointer; that click must not open the visit.
  const open = (visit: ScheduleVisit, fromUserId: string | null) => () => {
    if (Date.now() - lastDrop.current > 300) setOpened({ visit, fromUserId })
  }

  const previewVisits = preview?.plan ? withPlan(visits, preview.plan) : visits
  // A dragged bar follows the pointer; a stretch or a tray drop shows where it will land.
  const laidOut = preview?.plan && preview.kind !== 'bar' ? previewVisits : visits
  const bars = barsFor(laidOut, crew, days)
  const live = conflicts(previewVisits)
  const cfKeys = new Set(live.flatMap((c) => c.visitIds.map((id) => `${id}:${c.userId}`)))
  const isCf = (b: Bar<ScheduleVisit>) => cfKeys.has(`${b.visit.id}:${b.userId}`) || (preview?.visitId === b.visit.id && live.some((c) => c.visitIds.includes(b.visit.id)))
  const load = weeklyLoad(visits, crew, allDays)
  const tray = visits.filter((v) => v.assigneeIds.length === 0 && v.status !== 'cancelled')

  // The banner: real conflicts (not the drag preview) and visits waiting on a problem.
  const found = conflicts(visits)
  const byId = new Map(visits.map((v) => [v.id, v]))
  const lines = found.slice(0, 3).map((c) => {
    const week = load.get(c.userId)?.find((w) => w.week === startOfWeekKey(c.day))
    const labels = c.visitIds.map((id) => visitLabel(byId.get(id)!)).join(' + ')
    return `${shortName(nameOf(c.userId))} is double-booked ${dayText(c.day)} (${labels})${week ? `, ${Math.round(week.hours)} h that week` : ''}.`
  })
  if (found.length > 3) lines.push(`And ${found.length - 3} more.`)
  const deps = visits.filter((v) => v.status !== 'cancelled' && isDep(v))
  if (deps.length) lines.push(`${[...new Set(deps.map(visitLabel))].join(', ')} ${deps.length === 1 ? 'has a task' : 'have tasks'} waiting on an open problem.`)

  const weeks: { week: string; count: number }[] = []
  for (const d of days) {
    const w = startOfWeekKey(d)
    if (weeks.at(-1)?.week === w) weeks.at(-1)!.count++
    else weeks.push({ week: w, count: 1 })
  }
  const cols = `repeat(${days.length}, minmax(0, 1fr))`
  const weekStart = (i: number) => i === 0 || startOfWeekKey(days[i]) !== startOfWeekKey(days[i - 1])

  return (
    <div className="flex flex-col gap-4 [--bar-h:44px] max-sm:[--bar-h:56px]">
      <div className="flex flex-wrap items-start gap-3">
        <button type="button" aria-pressed={weekends} onClick={() => setWeekends(!weekends)}
          className="min-h-8 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink-muted pointer-coarse:min-h-11 max-lg:min-h-11 max-sm:text-base aria-pressed:bg-navy-50 aria-pressed:text-navy">
          Weekends
        </button>
        {(found.length > 0 || deps.length > 0) && (
          <div role="status" className="flex min-w-0 flex-1 basis-80 items-start gap-2.5 rounded-[10px] border border-[#f6c4cb] bg-status-block-50 px-3.5 py-2.5 text-[13px] text-[#7d1220] max-sm:text-base">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-block" aria-hidden />
            <div>
              {found.length > 0 && <b>{found.length === 1 ? '1 conflict.' : `${found.length} conflicts.`} </b>}
              {lines.join(' ')}
            </div>
          </div>
        )}
      </div>

      {/* relative: the sr-only text inside is absolute; without a containing block in here the scroller can't clip it and the page scrolls sideways */}
      <section aria-label="Look-ahead" className="relative overflow-x-auto overscroll-x-contain rounded-xl border border-line bg-surface shadow-card">
        <div className="grid" style={{ gridTemplateColumns: `${NAME_W}px minmax(0, 1fr) ${LOAD_W}px`, minWidth: NAME_W + LOAD_W + days.length * COL_MIN }}>
          <div className={`sticky left-0 z-20 flex items-end border-b border-line bg-surface px-3 py-2 font-medium text-ink-muted ${SMALL}`}>Crew</div>
          <div className="grid border-b border-line" style={{ gridTemplateColumns: cols }}>
            {weeks.map((w) => (
              <div key={w.week} style={{ gridColumn: `span ${w.count}` }}
                className="truncate border-l border-line px-2 pt-2 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase max-sm:text-base max-sm:normal-case">
                {monthDay(w.week)}
              </div>
            ))}
            {days.map((d, i) => (
              <div key={d} className={`border-l px-1 py-1.5 text-center whitespace-nowrap ${weekStart(i) ? 'border-line' : 'border-line2'} ${SMALL} ${d === todayKey ? 'text-navy' : 'text-ink-muted'}`}>
                {fromLocalDateKey(d).toLocaleDateString('en-US', { weekday: 'short' })}
                <b className={`mx-auto block w-fit text-[13px] font-semibold max-sm:text-base ${d === todayKey ? 'rounded-md bg-navy px-1.5 text-white' : 'text-ink'}`}>
                  {fromLocalDateKey(d).getDate()}
                </b>
              </div>
            ))}
          </div>
          <div className={`flex items-end border-b border-l border-line px-2.5 py-2 font-medium text-ink-muted ${SMALL}`}>Load</div>

          {crew.map((p, row) => {
            const mine = bars.filter((b) => b.row === row)
            const lanes = Math.max(1, ...mine.map((b) => b.lane + 1))
            const hours = load.get(p.id) ?? []
            const name = p.full_name || 'Unnamed'
            return (
              <Fragment key={p.id}>
                <div data-ahead-person={name} className="sticky left-0 z-10 flex items-center border-b border-line2 bg-surface px-3 py-2">
                  <div className="min-w-0">
                    <b className="block truncate text-[13px] font-semibold text-ink max-sm:text-base">{name}</b>
                    <small className={`block text-ink-muted capitalize ${SMALL}`}>{p.role}</small>
                  </div>
                </div>
                <div data-ahead-lane={name} className="grid border-b border-line2"
                  style={{ gridTemplateColumns: cols, gridTemplateRows: `repeat(${lanes}, calc(var(--bar-h) + 4px))` }}>
                  {days.map((d, i) => <DayCell key={d} cell={{ dayKey: d, userId: p.id }} col={i} isToday={d === todayKey} weekStart={weekStart(i)} />)}
                  {mine.map((b) => (
                    <AheadBar key={`${b.visit.id}:${b.userId}`} bar={b} cf={isCf(b)} dep={isDep(b.visit)} canDrag={canDrag}
                      onOpen={open(b.visit, b.userId)} onKey={(e) => onKey(b, e)} />
                  ))}
                </div>
                <div data-ahead-load={name} className="flex flex-col justify-center gap-1 border-b border-l border-line2 px-2.5 py-2">
                  <div className="flex h-[26px] items-end gap-[3px]" aria-hidden>
                    {hours.map((w) => (
                      <i key={w.week} className={`flex-1 rounded-t-[2px] ${w.hours > 40 ? 'bg-status-block' : 'bg-[#9fb0d6]'}`}
                        style={{ height: `${Math.max(4, Math.min(100, (w.hours / 50) * 100))}%` }} />
                    ))}
                  </div>
                  <small className={`tabular-nums ${SMALL} ${hours.some((w) => w.hours > 40) ? 'font-semibold text-status-block-ink' : 'text-ink-muted'}`}>
                    <span className="sr-only">Hours per week: </span>{hours.map((w) => Math.round(w.hours)).join(' · ')} h
                  </small>
                </div>
              </Fragment>
            )
          })}
        </div>
      </section>

      <section aria-label="Unassigned visits" className="rounded-xl border border-line bg-surface shadow-card">
        <div className="flex items-center gap-2 border-b border-line2 px-4 py-3">
          <h2 className={`${CARD_HEAD} max-sm:text-base`}>Unassigned</h2>
          <span className={`${CARD_COUNT} max-sm:text-base`}>{tray.length}</span>
          {canDrag && <span className="ml-auto text-xs text-ink-muted max-sm:text-base">drag onto a row</span>}
        </div>
        {tray.length === 0 ? (
          <p className="px-4 py-3 text-xs text-ink-muted max-sm:text-base">Every visit in this range has someone on it.</p>
        ) : (
          <ul className="grid gap-2.5 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {tray.map((v) => <TrayVisit key={v.id} visit={v} canDrag={canDrag} onOpen={open(v, null)} />)}
          </ul>
        )}
        {walks.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-line2 px-4 py-3">
            <h3 className={`${CARD_HEAD} max-sm:text-base`}>Site walks</h3>
            <ul className="flex flex-wrap gap-2">
              {walks.map((w) => (
                <li key={w.id}>
                  <Link href={walkHref(w.id)} className="flex min-h-8 items-center gap-1.5 rounded-md border border-l-[3px] border-line border-l-status-review bg-status-review-50 px-2 py-1 text-xs text-status-review-ink pointer-coarse:min-h-11 max-lg:min-h-11 max-sm:text-base">
                    <Camera className="size-3.5 shrink-0" aria-hidden />
                    <span className="font-semibold">{walkChipLabel(w)}</span>
                    <span>· {dayText(toLocalDateKey(new Date(w.visit_starts_at)))}{w.assignee_ids.length ? ` · ${w.assignee_ids.map((id) => shortName(nameOf(id))).join(', ')}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {opened && (
        <VisitDialog
          key={opened.visit.id}
          open
          onClose={() => setOpened(null)}
          visit={opened.visit}
          defaultDate={visitSpan(opened.visit).first}
          jobs={jobs}
          crew={crew}
          jobHrefPrefix={jobHrefPrefix}
          onMove={canDrag ? () => { setMoving(opened); setOpened(null) } : undefined}
        />
      )}
      {moving && (
        <MoveSheet key={moving.visit.id} target={moving} crew={crew} onClose={() => setMoving(null)}
          onMove={(plan, to) => { setMoving(null); go(moving.visit, plan, moving.fromUserId, to) }} />
      )}
    </div>
  )
}
