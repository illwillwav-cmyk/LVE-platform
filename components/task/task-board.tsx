'use client'

import { hasInstruction } from '@/lib/task-instructions'
import { Badge } from '@/components/ui/badge'
import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Package } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import type { TaskProfile } from '@/components/task/assignee-picker'
import { TaskDialog } from '@/components/task/task-dialog'
import { QuickAddTask } from '@/components/task/quick-add'
import { officeJobHref } from '@/components/task/task-list'
import { formatProgressLabel } from '@/components/tech/ui/task-progress'
import { jobLabel } from '@/lib/job-common'
import { formatMaterialLine, type TaskLineItem } from '@/lib/task-scope'
import {
  dropBeforeId, groupByStatus, isOverdue, moveEdits, newTask, TASK_STATUSES, taskKeyAction,
  type Task, type TaskEdit, type TaskStatus,
} from '@/lib/tasks'

const COLUMN = 'column:'

// With a mouse or a finger the answer is whatever is under the pointer, so an empty column beside a full one takes the drop.
const collision: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCorners(args) // keyboard drag: there is no pointer
  const hits = pointerWithin(args)
  const card = hits.find((h) => !String(h.id).startsWith(COLUMN))
  return card ? [card] : hits.slice(0, 1) // a card wins over its column; outside every column: nothing
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
// Using a control inside a card must never start a drag or reach the board's keys.
const stop = (e: React.SyntheticEvent) => e.stopPropagation()

interface CardProps {
  task: Task
  profiles: TaskProfile[]
  today: string
  showJob: boolean
  jobHref: (jobId: string) => string
  lineItems?: TaskLineItem[]
  onStatus?: (status: TaskStatus) => void // left out on the copy drawn under the pointer
}

function TaskCard({ task, profiles, today, showJob, jobHref, lineItems, onStatus }: CardProps) {
  const names = task.assigneeIds.map((id) => profiles.find((p) => p.id === id)?.full_name ?? '')
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-background p-2 text-sm shadow-xs">
      <div className="flex items-start gap-1.5">
        {(task.priority === 'urgent' || task.priority === 'high') && (
          <span
            role="img"
            aria-label={task.priority === 'urgent' ? 'Urgent' : 'High priority'}
            className={`mt-1.5 size-2 shrink-0 rounded-full ${task.priority === 'urgent' ? 'bg-destructive' : 'bg-amber-500'}`}
          />
        )}
        <span className="min-w-0 flex-1 break-words">{task.title}</span>
        {task.punch && <Badge variant="outline">Punch</Badge>}
      </div>
      {task.status === 'blocked' && <span className="text-xs break-words text-ink-muted">{task.blockedBy?.reason ?? 'No reason recorded'}</span>}
      {hasInstruction(task) && (
        <span title={task.special_instruction} className="mt-0.5 line-clamp-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs break-words whitespace-pre-wrap text-amber-950">
          <b>Special instruction:</b> {task.special_instruction}
        </span>
      )}
      {showJob && (
        <Link href={jobHref(task.job.id)} className="self-start text-xs text-ink-muted underline" onClick={stop} onMouseDown={stop} onTouchStart={stop} onKeyDown={stop}>
          {jobLabel(task.job.job_number, task.job.phase_no)} · {task.job.title}
        </Link>
      )}
      {task.progress_total !== null && (
        <span className="inline-flex self-start rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
          {formatProgressLabel(Number(task.progress_done), Number(task.progress_total), task.progress_unit)}
        </span>
      )}
      {lineItems && lineItems.length > 0 && (
        <span
          title={lineItems.map((li) => formatMaterialLine(li.material)).join('\n')}
          className="inline-flex self-start items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
        >
          <Package className="size-3" aria-hidden />
          {lineItems.length} item{lineItems.length === 1 ? '' : 's'}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
        {names.map((n, i) => (
          <span key={i} title={n} className="rounded-full bg-muted px-1.5 py-0.5 font-medium">{initials(n)}</span>
        ))}
        {task.due_date && <span className={isOverdue(task, today) ? 'font-medium text-destructive' : ''}>Due {task.due_date}</span>}
        <select
          aria-label="Status"
          className="ml-auto h-7 max-w-full rounded-md border bg-background px-1 text-xs text-foreground"
          value={task.status}
          onChange={(e) => onStatus?.(e.target.value as TaskStatus)}
          onClick={stop} onMouseDown={stop} onTouchStart={stop} onKeyDown={stop}
        >
          {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
    </div>
  )
}

function SortableCard({ onOpen, ...card }: CardProps & { onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.task.id })
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-task-card={card.task.id}
      // A tap or a click opens the task; the drag library swallows the click that ends a drag.
      onClick={onOpen}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      // A long press lifts the card instead of selecting text or opening the phone's own menu.
      className={`touch-manipulation rounded-md outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring ${isDragging ? 'opacity-40' : ''}`}
    >
      <TaskCard {...card} />
    </li>
  )
}

function Column({ status, label, count, outlined, children }: {
  status: TaskStatus; label: string; count: number; outlined: boolean; children: React.ReactNode
}) {
  const { setNodeRef } = useDroppable({ id: COLUMN + status })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      data-column={status}
      className={`flex min-w-64 flex-1 flex-col gap-2 rounded-md bg-muted/50 p-2 ${outlined ? 'outline-2 outline-ring' : ''}`}
    >
      <h3 className="text-sm font-medium">{label} <span className="font-normal text-ink-muted">{count}</span></h3>
      {children}
    </section>
  )
}

export function TaskBoard({ tasks, allTasks, job, profiles, me, today, dispatch, jobHref = officeJobHref, canDelete = true, lineItemsByTask }: {
  tasks: Task[]    // what the filter lets through
  allTasks: Task[] // unfiltered: moveEdits places a card among every card of its column, shown or not
  job?: Task['job'] // the job quick-add adds to; left out on the all-jobs screen, which has no quick-add
  profiles: TaskProfile[]
  me: string
  today: string
  dispatch: (e: TaskEdit) => void
  jobHref?: (jobId: string) => string
  canDelete?: boolean
  lineItemsByTask?: Record<string, TaskLineItem[]>
}) {
  const dndId = useId()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [overStatus, setOverStatus] = useState<TaskStatus | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // A card that changes status is drawn again in another column; this puts the focus back on it.
  const refocus = useRef<string | null>(null)
  useEffect(() => {
    if (!refocus.current) return
    root.current?.querySelector<HTMLElement>(`[data-task-card="${refocus.current}"]`)?.focus()
    refocus.current = null
  })

  const sensors = useSensors(
    // A plain click still focuses the card and its controls still click.
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // A finger must rest on the card before it lifts; a swipe moves sooner than that and scrolls as usual.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    // Enter is left out on purpose: on the board it opens the task.
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )

  const groups = groupByStatus(tasks)
  const statusOf = (overId: string) =>
    overId.startsWith(COLUMN) ? overId.slice(COLUMN.length) as TaskStatus : tasks.find((t) => t.id === overId)?.status ?? null
  const move = (id: string, status: TaskStatus, beforeId: string | null) =>
    moveEdits(allTasks, id, status, beforeId).forEach(dispatch)
  const clear = () => { setActiveId(null); setOverStatus(null) }

  function onDragEnd({ active, over }: DragEndEvent) {
    clear()
    const id = String(active.id)
    const overId = over ? String(over.id) : id
    const status = statusOf(overId)
    if (overId === id || !status) return
    refocus.current = id
    if (overId.startsWith(COLUMN)) move(id, status, null)
    else move(id, status, dropBeforeId(groups.find((g) => g.status === status)!.tasks, id, overId))
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const el = e.target as HTMLElement
    // While a card is being dragged the arrows belong to the drag.
    if (activeId || e.ctrlKey || e.metaKey || e.altKey || !el.matches?.('[data-task-card]')) return
    const task = tasks.find((t) => t.id === el.dataset.taskCard)
    const action = taskKeyAction(e.key, e.shiftKey, 'board')
    if (!task || !action) return
    e.preventDefault()
    if (action.type === 'focus') {
      const cards = [...root.current!.querySelectorAll<HTMLElement>('[data-task-card]')]
      cards[cards.indexOf(el) + action.delta]?.focus()
    } else if (action.type === 'open' || action.type === 'assign') setOpenId(task.id) // people are picked in the task
    else if (action.type === 'quickAdd') root.current?.querySelector<HTMLElement>(`[data-quick-add="${task.status}"]`)?.focus()
    else {
      const to = action.type === 'status' ? action.status
        : action.type === 'move' ? TASK_STATUSES[TASK_STATUSES.findIndex((s) => s.id === task.status) + action.delta]?.id : undefined
      if (!to || to === task.status) return
      refocus.current = task.id
      move(task.id, to, null)
    }
  }

  const active = activeId ? tasks.find((t) => t.id === activeId) : undefined
  const card = (t: Task) => ({ task: t, profiles, today, showJob: !job, jobHref, lineItems: lineItemsByTask?.[t.id] })

  return (
    <>
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={({ active }) => setActiveId(String(active.id))}
        onDragOver={({ over }) => setOverStatus(over ? statusOf(String(over.id)) : null)}
        onDragCancel={clear}
        onDragEnd={onDragEnd}
      >
        {/* The columns scroll sideways inside this box on a narrow screen; the page never does. */}
        <div ref={root} data-task-board className="flex gap-3 overflow-x-auto pb-1" onKeyDown={onKeyDown}>
          {groups.map((g) => (
            <Column key={g.status} status={g.status} label={g.label} count={g.tasks.length} outlined={overStatus === g.status}>
              <SortableContext items={g.tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                <ul className="flex flex-col gap-2">
                  {g.tasks.map((t) => (
                    <SortableCard key={t.id} {...card(t)} onOpen={() => setOpenId(t.id)} onStatus={(status) => move(t.id, status, null)} />
                  ))}
                </ul>
              </SortableContext>
              {/* Nothing is made Blocked without a reason, so the Blocked column has no quick-add. */}
              {job && g.status !== 'blocked' && (
                <QuickAddTask status={g.status} label={g.label} className="mt-auto"
                  onAdd={(title) => dispatch({ type: 'task.add', task: newTask(job, title, g.status, allTasks, me) })} />
              )}
            </Column>
          ))}
        </div>
        {/* The plain card, never the sortable one: two sortables with one id break the drag. */}
        <DragOverlay>{active && <TaskCard {...card(active)} />}</DragOverlay>
      </DndContext>
      {/* Outside the board, so keys typed in the dialog never reach the board's key handler. */}
      <TaskDialog task={allTasks.find((t) => t.id === openId)} profiles={profiles} dispatch={dispatch} onClose={() => setOpenId(null)} canDelete={canDelete} jobHref={jobHref} />
    </>
  )
}
