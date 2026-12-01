'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Package, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { AssigneePicker, type TaskProfile } from '@/components/task/assignee-picker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import {
  createLinkedTasks,
  fetchJobMaterialsForPicker,
  formatMaterialLine,
  jobMaterialsKey,
  taskLineItemsKey,
} from '@/lib/task-scope'
import { TASK_PRIORITIES, TASK_STATUSES, tasksKey, type TaskPriority, type TaskStatus } from '@/lib/tasks'

interface ActiveJobChoice {
  id: string
  job_number: number
  phase_no: number | null
  title: string
}

const selectClass = 'h-9 w-full rounded-md border bg-background px-2.5 text-sm'

export function NewTaskDialog({
  open,
  onClose,
  jobId: fixedJobId,
  profiles,
  currentTaskCount,
}: {
  open: boolean
  onClose: () => void
  jobId?: string
  profiles: TaskProfile[]
  currentTaskCount: number
}) {
  const queryClient = useQueryClient()
  const [pickedJobId, setPickedJobId] = useState(fixedJobId ?? '')
  const activeJobId = fixedJobId ?? pickedJobId

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [priority, setPriority] = useState<TaskPriority>('normal')
  const [dueDate, setDueDate] = useState('')
  const [requiresPhoto, setRequiresPhoto] = useState(false)
  const [assigneeIds, setAssigneeIds] = useState<string[]>([])
  const [materialIds, setMaterialIds] = useState<string[]>([])

  const { data: activeJobs } = useQuery({
    queryKey: ['active-jobs-for-new-task'],
    enabled: open && !fixedJobId,
    staleTime: 60_000,
    queryFn: async (): Promise<ActiveJobChoice[]> => {
      const { data, error } = await createClient()
        .from('jobs')
        .select('id, job_number, phase_no, title')
        .eq('status', 'active')
        .order('job_number', { ascending: false })
      if (error) throw error
      return data
    },
  })

  const { data: materials } = useQuery({
    queryKey: jobMaterialsKey(activeJobId),
    enabled: open && !!activeJobId,
    staleTime: 60_000,
    queryFn: () => fetchJobMaterialsForPicker(createClient(), activeJobId),
  })

  const positiveMaterials = useMemo(() => (materials ?? []).filter((m) => m.quantity > 0), [materials])

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!activeJobId) throw new Error('Pick a job')
      if (!title.trim()) throw new Error('Enter a task title')
      return createLinkedTasks(
        createClient(),
        [
          {
            jobId: activeJobId,
            title,
            description,
            status,
            priority,
            due_date: dueDate || null,
            requires_photo: requiresPhoto,
            assigneeIds,
            materialIds,
          },
        ],
        currentTaskCount,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tasksKey(activeJobId) })
      queryClient.invalidateQueries({ queryKey: tasksKey(undefined) })
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(activeJobId) })
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(undefined) })
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['job', activeJobId, 'task-titles'] })
      toast.success('Task created')
      resetAndClose()
    },
    onError: (err: Error) => {
      toast.error(`Could not create task: ${err.message}`)
    },
  })

  function resetAndClose() {
    setTitle('')
    setDescription('')
    setStatus('todo')
    setPriority('normal')
    setDueDate('')
    setRequiresPhoto(false)
    setAssigneeIds([])
    setMaterialIds([])
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && resetAndClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <Plus className="size-4 text-primary" aria-hidden />
            New Task
          </DialogTitle>
          <DialogDescription>
            Link the task to a job, attach line items, and assign crew members.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {!fixedJobId && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">Job</label>
              <select
                className={selectClass}
                value={pickedJobId}
                onChange={(e) => {
                  setPickedJobId(e.target.value)
                  setMaterialIds([])
                }}
              >
                <option value="">Select an active job…</option>
                {activeJobs?.map((j) => (
                  <option key={j.id} value={j.id}>
                    {jobLabel(j.job_number, j.phase_no)} · {j.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Title</label>
            <Input
              value={title}
              placeholder="e.g., Mount & aim 2x dome cameras on Barn 1"
              onChange={(e) => setTitle(e.target.value)}
            />
            <CrewTextWarning text={title} />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Instructions for tech</label>
            <Textarea
              rows={3}
              value={description}
              placeholder="Location details, mounting notes, cable labels…"
              onChange={(e) => setDescription(e.target.value)}
            />
            <CrewTextWarning text={description} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">Status</label>
              <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
                {TASK_STATUSES.filter((s) => s.id !== 'blocked').map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">Priority</label>
              <select className={selectClass} value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
                {TASK_PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">Due date</label>
              <input type="date" className={selectClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Assign crew</span>
            <AssigneePicker
              profiles={profiles}
              assigneeIds={assigneeIds}
              onToggle={(userId, on) =>
                setAssigneeIds((prev) => (on ? [...new Set([...prev, userId])] : prev.filter((id) => id !== userId)))
              }
            />
          </div>

          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={requiresPhoto} onChange={(e) => setRequiresPhoto(e.target.checked)} />
            Photo required to finish
          </label>

          {activeJobId && (
            <div className="flex flex-col gap-1.5 rounded-lg border p-2.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Package className="size-3.5" aria-hidden />
                Link job line items ({materialIds.length} selected)
              </span>
              {positiveMaterials.length === 0 ? (
                <p className="text-xs text-muted-foreground">No line items on this job yet.</p>
              ) : (
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pt-1">
                  {positiveMaterials.map((m) => {
                    const linked = materialIds.includes(m.id)
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setMaterialIds((prev) => (linked ? prev.filter((id) => id !== m.id) : [...prev, m.id]))
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                          linked
                            ? 'border-primary bg-primary/10 font-medium text-primary'
                            : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {formatMaterialLine(m)}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t pt-3">
          <Button variant="outline" onClick={resetAndClose} disabled={createMutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() => createMutation.mutate()}
            disabled={!activeJobId || !title.trim() || createMutation.isPending}
          >
            {createMutation.isPending ? 'Creating…' : 'Create Task'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
