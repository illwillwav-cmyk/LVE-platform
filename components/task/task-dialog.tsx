'use client'

import { Badge } from '@/components/ui/badge'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Package } from 'lucide-react'
import Link from 'next/link'
import { useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { startHref, UsefulButton } from '@/components/guide/field-queue'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { AssigneePicker, type TaskProfile } from '@/components/task/assignee-picker'
import { TaskGuides } from '@/components/task/task-guides'
import { photoCount } from '@/components/tech/photo-input'
import { formatProgressLabel } from '@/components/tech/ui/task-progress'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { jobLabel } from '@/lib/job-common'
import { fetchJobFiles, jobFilesKey } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'
import {
  fetchJobMaterialsForPicker,
  fetchTaskLineItems,
  formatMaterialLine,
  jobMaterialsKey,
  taskLineItemsKey,
  toggleTaskLineItem,
} from '@/lib/task-scope'
import { fetchInstructionReads, hasInstruction, instructionHash, instructionReadsKey, latestReadsByPerson, readByLine } from '@/lib/task-instructions'
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskEdit, type TaskPriority, type TaskStatus } from '@/lib/tasks'

const selectClass = 'h-8 w-full rounded-md border bg-background px-2 text-sm'

// Every field saves as it is changed; there is no Save button.
export function TaskDialog({ task, profiles, dispatch, onClose, canDelete, jobHref, readOnly = false }: {
  task: Task | undefined // undefined = closed
  readOnly?: boolean // every control disabled (a cancelled job, View as); links still work
  canDelete: boolean // tasks_delete is office-only: a supervisor changes and adds, never deletes
  profiles: TaskProfile[]
  dispatch: (e: TaskEdit) => void
  onClose: () => void
  jobHref?: (jobId: string) => string
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [typed, setTyped] = useState<{ title?: string; description?: string; special_instruction?: string }>({})   // for the price warning while typing; left, the saved (optimistic) text speaks
  // The job's photos, the same read as the job's other photo lists; this task's are picked out below.
  const photos = useQuery({
    queryKey: [...jobFilesKey(task?.job_id ?? ''), 'photo'], enabled: !!task,
    queryFn: () => fetchJobFiles(createClient(), task!.job_id, ['photo']), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000,
  })
  const jobMaterials = useQuery({
    queryKey: jobMaterialsKey(task?.job_id ?? ''),
    enabled: !!task,
    staleTime: 60_000,
    queryFn: () => fetchJobMaterialsForPicker(createClient(), task!.job_id),
  })
  const linkedItems = useQuery({
    queryKey: taskLineItemsKey(task?.job_id),
    enabled: !!task,
    staleTime: 30_000,
    queryFn: () => fetchTaskLineItems(createClient(), task!.job_id),
  })
  const toggleLineItem = useMutation({
    mutationFn: ({ materialId, linked }: { materialId: string; linked: boolean }) =>
      toggleTaskLineItem(createClient(), task!.id, task!.job_id, materialId, linked),
    onSuccess: () => {
      if (!task) return
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(task.job_id) })
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(undefined) })
    },
    onError: (err: Error) => toast.error(`Could not update line item: ${err.message}`),
  })
  const positiveMaterials = useMemo(() => (jobMaterials.data ?? []).filter((m) => m.quantity > 0), [jobMaterials.data])
  const linkedMaterialIds = useMemo(
    () => new Set((task ? linkedItems.data?.[task.id] ?? [] : []).map((li) => li.job_material_id)),
    [linkedItems.data, task],
  )
  const taskPhotos = photos.data?.filter((p) => p.task_id === task?.id)
  const close = () => {
    // Escape closes with the caret still in a box, and a box removed while focused never blurs: blur it first so it saves.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setConfirmDelete(false)
    onClose()
  }
  const update = (patch: Extract<TaskEdit, { type: 'task.update' }>['patch']) => task && dispatch({ type: 'task.update', id: task.id, patch })
  return (
    <Dialog open={!!task} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>Task</span>
            {task?.punch && <Badge variant="outline">Punch</Badge>}
            {task && (
              jobHref ? (
                <Link href={jobHref(task.job.id)} onClick={close} className="rounded-md bg-muted px-2 py-0.5 text-xs font-normal text-ink-muted underline hover:text-foreground">
                  {jobLabel(task.job.job_number, task.job.phase_no)} · {task.job.title}
                </Link>
              ) : (
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-normal text-ink-muted">
                  {jobLabel(task.job.job_number, task.job.phase_no)} · {task.job.title}
                </span>
              )
            )}
          </DialogTitle>
        </DialogHeader>
        {task && (
          <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}title`} className="text-sm font-medium">Title</label>
              <Input
                id={`${uid}title`}
                key={task.title}
                defaultValue={task.title}
                aria-describedby={`${uid}title-hint`}
                onChange={(e) => setTyped((t) => ({ ...t, title: e.target.value }))}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => {
                  setTyped((t) => ({ ...t, title: undefined }))
                  const title = e.target.value.trim()
                  // An emptied title is not saved: the old one comes back.
                  if (!title) e.target.value = task.title
                  else if (title !== task.title) update({ title })
                }}
              />
              <p id={`${uid}title-hint`} className="text-xs text-ink-muted">Visible to the crew</p>
              <CrewTextWarning text={typed.title ?? task.title} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}description`} className="text-sm font-medium">Description</label>
              <Textarea
                id={`${uid}description`}
                key={task.description}
                defaultValue={task.description}
                aria-describedby={`${uid}description-hint`}
                onChange={(e) => setTyped((t) => ({ ...t, description: e.target.value }))}
                onBlur={(e) => { setTyped((t) => ({ ...t, description: undefined })); if (e.target.value !== task.description) update({ description: e.target.value }) }}
              />
              <p id={`${uid}description-hint`} className="text-xs text-ink-muted">Visible to the assigned crew</p>
              <CrewTextWarning text={typed.description ?? task.description} />
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-amber-950">
              <label htmlFor={`${uid}instruction`} className="text-sm font-medium">Special instruction</label>
              <Textarea
                id={`${uid}instruction`}
                key={task.special_instruction}
                className="bg-surface text-foreground"
                defaultValue={task.special_instruction}
                maxLength={4000}
                placeholder="Something the crew must not miss"
                aria-describedby={`${uid}instruction-hint`}
                onChange={(e) => setTyped((t) => ({ ...t, special_instruction: e.target.value }))}
                onBlur={(e) => {
                  setTyped((t) => ({ ...t, special_instruction: undefined }))
                  if (e.target.value !== task.special_instruction) update({ special_instruction: e.target.value })
                }}
              />
              <p id={`${uid}instruction-hint`} className="text-xs">Pops up for the assigned crew when they open the job and when they tap Start, once a day, and they read it for 5 seconds</p>
              <CrewTextWarning text={typed.special_instruction ?? task.special_instruction} />
              {hasInstruction(task) && <InstructionReads task={task} profiles={profiles} />}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}status`} className="text-sm font-medium">Status</label>
                <select id={`${uid}status`} className={selectClass} value={task.status} onChange={(e) => update({ status: e.target.value as TaskStatus })}>
                  {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}priority`} className="text-sm font-medium">Priority</label>
                <select id={`${uid}priority`} className={selectClass} value={task.priority} onChange={(e) => update({ priority: e.target.value as TaskPriority })}>
                  {TASK_PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${uid}due`} className="text-sm font-medium">Due date</label>
                <input id={`${uid}due`} type="date" className={selectClass} value={task.due_date ?? ''} onChange={(e) => update({ due_date: e.target.value || null })} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5 rounded-md border bg-muted/30 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Progress</span>
                {task.progress_total !== null && (
                  <span className="text-xs font-medium text-foreground">
                    {formatProgressLabel(Number(task.progress_done), Number(task.progress_total), task.progress_unit)}
                  </span>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${uid}progress-total`} className="text-xs text-ink-muted">Total</label>
                  <Input
                    id={`${uid}progress-total`}
                    type="number"
                    min="1"
                    step="any"
                    key={`${task.id}-${task.progress_total ?? 'none'}`}
                    defaultValue={task.progress_total ?? ''}
                    placeholder="e.g. 15"
                    onBlur={(e) => {
                      const raw = e.target.value.trim()
                      const done = Number(task.progress_done)
                      const undo = (why: string) => {
                        e.target.value = task.progress_total === null ? '' : String(task.progress_total)
                        toast.error(why)
                      }
                      if (!raw) {
                        if (task.progress_total === null) return
                        if (done > 0) return undo(`The crew has counted ${done}, so the total can’t be cleared.`)
                        update({ progress_total: null })
                        return
                      }
                      const n = Number(raw)
                      if (!Number.isFinite(n) || n <= 0) return undo('Enter a total greater than 0.')
                      if (n < done) return undo(`The crew has already counted ${done}. The total can’t be less.`)
                      if (n !== Number(task.progress_total)) update({ progress_total: n })
                    }}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${uid}progress-unit`} className="text-xs text-ink-muted">Unit</label>
                  <Input
                    id={`${uid}progress-unit`}
                    type="text"
                    key={`${task.id}-${task.progress_unit}`}
                    defaultValue={task.progress_unit}
                    placeholder="e.g. cables"
                    onBlur={(e) => {
                      const u = e.target.value.trim()
                      if (u !== task.progress_unit) update({ progress_unit: u })
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Assignees</span>
              <AssigneePicker
                profiles={profiles}
                assigneeIds={task.assigneeIds}
                onToggle={(userId, on) => dispatch({ type: on ? 'task.assign' : 'task.unassign', id: task.id, userId })}
              />
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border p-2.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <Package className="size-3.5" aria-hidden />
                Linked job line items ({linkedMaterialIds.size})
              </span>
              {positiveMaterials.length === 0 ? (
                <p className="text-xs text-ink-muted">No line items on this job.</p>
              ) : (
                <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                  {positiveMaterials.map((m) => {
                    const linked = linkedMaterialIds.has(m.id)
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={toggleLineItem.isPending}
                        onClick={() => toggleLineItem.mutate({ materialId: m.id, linked: !linked })}
                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                          linked
                            ? 'border-primary bg-primary/10 font-medium text-primary'
                            : 'border-border bg-muted/40 text-ink-muted hover:bg-muted'
                        }`}
                      >
                        {formatMaterialLine(m)}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={task.requires_photo} onChange={(e) => update({ requires_photo: e.target.checked })} />
                Photo required to finish
              </label>
              {taskPhotos ? (
                <>
                  <p className="text-sm text-ink-muted">{photoCount(taskPhotos.length)} on this task</p>
                  {taskPhotos.length > 0 && <ul className="flex flex-wrap gap-2">{taskPhotos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}</ul>}
                  {taskPhotos.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {/* the oldest photo stands for the task, so a second tap after more photos finds it already queued */}
                      <UsefulButton kind="task_photo" id={taskPhotos[taskPhotos.length - 1].id} size="h-8 px-3 text-sm" />
                      <Link href={startHref('task_photo', task.id)} className="underline">Start a guide from these</Link>
                    </div>
                  )}
                </>
              ) : photos.isError && <LoadError what="the task's photos" onRetry={() => photos.refetch()} />}
            </div>
            <TaskGuides task={task} profiles={profiles} />
            {/* A task made from an estimate section carries the budget and the materials, so it stays. */}
            {canDelete && task.section_id === null && (confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">Delete this task? This cannot be undone.</span>
                <Button variant="destructive" size="sm" onClick={() => { dispatch({ type: 'task.delete', id: task.id }); close() }}>Delete the task</Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>Keep it</Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" className="self-start" onClick={() => setConfirmDelete(true)}>Delete</Button>
            ))}
          </fieldset>
        )}
      </DialogContent>
    </Dialog>
  )
}

// "Read by Sam · Dec 9, 8:02am", the latest read per person (the office and the job's leads read every read).
function InstructionReads({ task, profiles }: { task: Task; profiles: TaskProfile[] }) {
  const reads = useQuery({
    queryKey: instructionReadsKey(task.job_id), refetchInterval: 30_000,
    queryFn: () => fetchInstructionReads(createClient(), task.job_id),
  })
  if (!reads.data) return null
  const rows = latestReadsByPerson(reads.data.filter((r) => r.task_id === task.id), new Map(profiles.map((p) => [p.id, p.full_name])),
    instructionHash(task.special_instruction))
  if (!rows.length) return <p className="text-xs">Not read yet</p>
  return (
    <ul aria-label="Who read it" className="flex flex-col text-xs">
      {rows.map((r) => <li key={`${r.name}-${r.at}`}>{readByLine(r)}</li>)}
    </ul>
  )
}
