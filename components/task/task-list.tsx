'use client'

import { hasInstruction } from '@/lib/task-instructions'
import { Badge } from '@/components/ui/badge'
import { ChevronDownIcon, ChevronRightIcon, Package } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { AssigneePicker, BulkPeopleButton, type TaskProfile } from '@/components/task/assignee-picker'
import { TaskDialog } from '@/components/task/task-dialog'
import { QuickAddTask } from '@/components/task/quick-add'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatProgressLabel } from '@/components/tech/ui/task-progress'
import { phoenixToday } from '@/lib/az-clock'
import { jobLabel } from '@/lib/job-common'
import { formatHours } from '@/lib/money'
import { formatMaterialLine, type TaskLineItem } from '@/lib/task-scope'
import {
  groupByStatus, isOverdue, newTask, TASK_PRIORITIES, TASK_STATUSES, taskKeyAction,
  type Task, type TaskEdit, type TaskPriority, type TaskStatus,
} from '@/lib/tasks'

const selectClass = 'h-8 rounded-md border bg-background px-2 text-sm'

// YYYY-MM-DD on Arizona's calendar, whatever zone this device is in.
export const localToday = phoenixToday

export const officeJobHref = (jobId: string) => `/jobs/${jobId}?tab=tasks`

export function TaskList({ tasks, allTasks, job, profiles, me, dispatch, jobHref = officeJobHref, canDelete = true, lineItemsByTask, visitCrew }: {
  tasks: Task[]    // what the filter lets through
  allTasks: Task[] // unfiltered: a new task goes after the last one in its status, shown or not
  job?: Task['job'] // the job quick-add adds to; left out on the all-jobs screen, which has no quick-add
  profiles: TaskProfile[]
  me: string
  dispatch: (e: TaskEdit) => void
  jobHref?: (jobId: string) => string
  canDelete?: boolean
  lineItemsByTask?: Record<string, TaskLineItem[]>
  visitCrew?: string[] // people on this job's visits: with its task assignees, the pickers list them first
}) {
  const [today] = useState(localToday)
  const [collapsed, setCollapsed] = useState<TaskStatus[]>([])
  const [focusId, setFocusId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [assignFor, setAssignFor] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  // Ticked rows, for the bulk Assign / Unassign. Only ticked rows still shown count.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const root = useRef<HTMLDivElement>(null)
  // A row that changes status is drawn again in another group; this puts the focus back on it.
  const refocus = useRef<string | null>(null)
  useEffect(() => {
    if (!refocus.current) return
    root.current?.querySelector<HTMLElement>(`[data-task-row="${refocus.current}"]`)?.focus()
    refocus.current = null
  })

  const quickAdd = (status?: TaskStatus) =>
    root.current?.querySelector<HTMLElement>(status ? `[data-quick-add="${status}"]` : '[data-quick-add]')?.focus()
  // "n" with nothing focused still starts a task (in To do).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== document.body || e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return
      const box = root.current?.querySelector<HTMLElement>('[data-quick-add]')
      if (!box) return
      e.preventDefault()
      box.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = groupByStatus(tasks)
  const shown = groups.filter((g) => !collapsed.includes(g.status)).flatMap((g) => g.tasks)
  // Roving tabindex: Tab reaches one row, the arrows move between rows.
  const tabbable = shown.some((t) => t.id === focusId) ? focusId : shown[0]?.id
  const selected = shown.filter((t) => ticked.has(t.id))
  const allTicked = shown.length > 0 && selected.length === shown.length
  const tick = (id: string, on: boolean) => setTicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  // On one job: the people on its tasks and visits are listed first in every picker.
  const onJob = job ? new Set([...allTasks.flatMap((t) => t.assigneeIds), ...(visitCrew ?? [])]) : undefined
  const assignedOnSelected = new Set(selected.flatMap((t) => t.assigneeIds))

  function onKeyDown(e: React.KeyboardEvent) {
    const el = e.target as HTMLElement
    // Popovers are drawn elsewhere in the page but their keys still arrive here.
    if (!root.current?.contains(el) || e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return
    const action = taskKeyAction(e.key, e.shiftKey, 'list')
    if (!action) return
    const rowEl = el.closest<HTMLElement>('[data-task-row]')
    const task = tasks.find((t) => t.id === rowEl?.dataset.taskRow)
    if (action.type === 'quickAdd') {
      e.preventDefault()
      return quickAdd(task?.status)
    }
    // The other keys act on a row only while the row itself has focus, so Enter on a button inside it still presses the button.
    if (!task || el !== rowEl) return
    e.preventDefault()
    if (action.type === 'focus') {
      const rows = [...root.current.querySelectorAll<HTMLElement>('[data-task-row]')]
      rows[rows.indexOf(rowEl) + action.delta]?.focus()
    } else if (action.type === 'edit') setEditingId(task.id)
    else if (action.type === 'assign') setAssignFor(task.id)
    else if (action.type === 'status' && action.status !== task.status) {
      refocus.current = task.id
      dispatch({ type: 'task.update', id: task.id, patch: { status: action.status } })
    }
  }

  const update = (id: string, patch: Extract<TaskEdit, { type: 'task.update' }>['patch']) => dispatch({ type: 'task.update', id, patch })

  return (
    <>
      <div ref={root} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
        {shown.length > 0 && (
          <div role="toolbar" aria-label="Selected tasks" className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 px-1 max-lg:min-h-11 pointer-coarse:min-h-11">
              <input type="checkbox" className="size-4" checked={allTicked} ref={(el) => { if (el) el.indeterminate = selected.length > 0 && !allTicked }}
                onChange={(e) => setTicked(e.target.checked ? new Set(shown.map((t) => t.id)) : new Set())} />
              {selected.length ? `${selected.length} selected` : 'Select all'}
            </label>
            {selected.length > 0 && (
              <>
                <BulkPeopleButton label="Assign…" profiles={profiles} onJob={onJob}
                  onPick={(userId) => selected.filter((t) => !t.assigneeIds.includes(userId)).forEach((t) => dispatch({ type: 'task.assign', id: t.id, userId }))} />
                <BulkPeopleButton label="Unassign…" profiles={profiles} onJob={onJob} only={assignedOnSelected} disabled={assignedOnSelected.size === 0}
                  onPick={(userId) => selected.filter((t) => t.assigneeIds.includes(userId)).forEach((t) => dispatch({ type: 'task.unassign', id: t.id, userId }))} />
                <Button variant="ghost" size="sm" className="max-lg:min-h-11 pointer-coarse:min-h-11" onClick={() => setTicked(new Set())}>Clear</Button>
              </>
            )}
          </div>
        )}
        {groups.map((g) => {
          const open = !collapsed.includes(g.status)
          return (
            <section key={g.status} aria-label={g.label}>
              <div className="flex flex-wrap items-center gap-2 border-b bg-muted/50 px-1 py-1">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex items-center gap-1 text-sm font-medium"
                  onClick={() => setCollapsed(open ? [...collapsed, g.status] : collapsed.filter((s) => s !== g.status))}
                >
                  {open ? <ChevronDownIcon className="size-4" /> : <ChevronRightIcon className="size-4" />}
                  {g.label} <span className="font-normal text-ink-muted">{g.tasks.length}</span>
                </button>
                {/* Nothing is made Blocked without a reason, so the Blocked group has no quick-add. */}
                {job && g.status !== 'blocked' && (
                  <QuickAddTask status={g.status} label={g.label} className="max-w-xs flex-1"
                    onAdd={(title) => dispatch({ type: 'task.add', task: newTask(job, title, g.status, allTasks, me) })} />
                )}
              </div>
              {open && (
                <ul>
                  {g.tasks.map((t) => (
                    <li
                      key={t.id}
                      data-task-row={t.id}
                      tabIndex={t.id === tabbable ? 0 : -1}
                      onFocus={(e) => e.target === e.currentTarget && setFocusId(t.id)}
                      className="flex flex-wrap items-center gap-2 border-b px-1 py-1.5 outline-none focus-visible:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <label className="-my-1 grid place-items-center self-stretch px-1 max-lg:min-w-11 pointer-coarse:min-w-11">
                        <input type="checkbox" className="size-4" aria-label={`Select ${t.title}`} checked={ticked.has(t.id)} onChange={(e) => tick(t.id, e.target.checked)} />
                      </label>
                      <div className="flex min-w-40 flex-1 flex-col items-start">
                        {editingId === t.id ? (
                          <Input
                            autoFocus
                            aria-label="Task title"
                            defaultValue={t.title}
                            // Enter and Escape both leave the box, so the title is saved in one place.
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') e.currentTarget.value = t.title
                              if (e.key !== 'Enter' && e.key !== 'Escape') return
                              refocus.current = t.id // back to the row, so the arrows keep working
                              e.currentTarget.blur()
                            }}
                            onBlur={(e) => {
                              const title = e.target.value.trim()
                              setEditingId(null)
                              // An emptied title is not saved.
                              if (title && title !== t.title) update(t.id, { title })
                            }}
                          />
                        ) : (
                          <button type="button" tabIndex={-1} title="Edit the title" className="text-left text-sm break-words" onClick={() => setEditingId(t.id)}>
                            {t.title}
                          </button>
                        )}
                        {t.punch && <Badge variant="outline">Punch</Badge>}
                        {hasInstruction(t) && (
                          <span title={t.special_instruction} className="mt-0.5 line-clamp-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs break-words whitespace-pre-wrap text-amber-950">
                            <b>Special instruction:</b> {t.special_instruction}
                          </span>
                        )}
                        {t.status === 'blocked' && <span className="text-xs break-words text-ink-muted">{t.blockedBy?.reason ?? 'No reason recorded'}</span>}
                        {!job && (
                          <Link href={jobHref(t.job.id)} className="text-xs text-ink-muted underline">
                            {jobLabel(t.job.job_number, t.job.phase_no)} · {t.job.title}
                          </Link>
                        )}
                        {t.progress_total !== null && (
                          <span className="mt-0.5 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                            {formatProgressLabel(Number(t.progress_done), Number(t.progress_total), t.progress_unit)}
                          </span>
                        )}
                        {(lineItemsByTask?.[t.id]?.length ?? 0) > 0 && (
                          <span
                            title={lineItemsByTask![t.id].map((li) => formatMaterialLine(li.material)).join('\n')}
                            className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                          >
                            <Package className="size-3" aria-hidden />
                            {lineItemsByTask![t.id].length} line item{lineItemsByTask![t.id].length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                      <AssigneePicker
                        profiles={profiles}
                        assigneeIds={t.assigneeIds}
                        open={assignFor === t.id}
                        onOpenChange={(o) => setAssignFor(o ? t.id : null)}
                        onToggle={(userId, on) => dispatch({ type: on ? 'task.assign' : 'task.unassign', id: t.id, userId })}
                        onJob={onJob}
                      />
                      <input
                        type="date"
                        aria-label="Due date"
                        className={`${selectClass} ${isOverdue(t, today) ? 'border-destructive text-destructive' : ''}`}
                        value={t.due_date ?? ''}
                        onChange={(e) => update(t.id, { due_date: e.target.value || null })}
                      />
                      <select aria-label="Priority" className={selectClass} value={t.priority} onChange={(e) => update(t.id, { priority: e.target.value as TaskPriority })}>
                        {TASK_PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                      <select aria-label="Status" className={selectClass} value={t.status} onChange={(e) => update(t.id, { status: e.target.value as TaskStatus })}>
                        {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                      <span title="Budget hours" className="w-16 text-right text-sm tabular-nums text-ink-muted">
                        {t.budgetHours === null ? '–' : `${formatHours(t.budgetHours)} h`}
                      </span>
                      <Button variant="outline" size="sm" onClick={() => setOpenId(t.id)}>Open</Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
      {/* Outside the list, so keys typed in the dialog never reach the list's key handler. */}
      <TaskDialog task={allTasks.find((t) => t.id === openId)} profiles={profiles} dispatch={dispatch} onClose={() => setOpenId(null)} canDelete={canDelete} jobHref={jobHref} />
    </>
  )
}
