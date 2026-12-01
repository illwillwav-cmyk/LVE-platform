'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckSquare, Package, RefreshCw, Sparkles, Square, Users } from 'lucide-react'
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
  decipherScopeToTasks,
  fetchJobMaterialsForPicker,
  formatMaterialLine,
  jobMaterialsKey,
  taskLineItemsKey,
  type ProposedTask,
  type ScopeGenerationMode,
} from '@/lib/task-scope'
import { TASK_PRIORITIES, tasksKey, type TaskPriority } from '@/lib/tasks'

interface ActiveJobOption {
  id: string
  job_number: number
  phase_no: number | null
  title: string
  scope_of_work: string
}

const MODE_OPTIONS: { id: ScopeGenerationMode; label: string; hint: string }[] = [
  { id: 'smart', label: 'Smart (Scope + Line Items)', hint: 'Parses scope bullets and fills any uncovered line items by install phase' },
  { id: 'scope', label: 'Scope Bullets', hint: 'One task per scope bullet/step, auto-linked to matching line items' },
  { id: 'phases', label: 'Install Phases', hint: 'Groups all job line items into Rough-In, Devices, Head-End & Closeout' },
]

export function ScopeToTasksDialog({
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

  const [mode, setMode] = useState<ScopeGenerationMode>('smart')
  const [customScope, setCustomScope] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<ProposedTask[] | null>(null)
  const [bulkAssignees, setBulkAssignees] = useState<string[]>([])
  const [showScopeBox, setShowScopeBox] = useState(false)

  const { data: activeJobs } = useQuery({
    queryKey: ['active-jobs-for-scope'],
    enabled: open && !fixedJobId,
    staleTime: 60_000,
    queryFn: async (): Promise<ActiveJobOption[]> => {
      const { data, error } = await createClient()
        .from('jobs')
        .select('id, job_number, phase_no, title, scope_of_work')
        .eq('status', 'active')
        .order('job_number', { ascending: false })
      if (error) throw error
      return data
    },
  })

  const { data: fixedJob } = useQuery({
    queryKey: ['job-scope-header', fixedJobId],
    enabled: open && !!fixedJobId,
    staleTime: 60_000,
    queryFn: async (): Promise<ActiveJobOption> => {
      const { data, error } = await createClient()
        .from('jobs')
        .select('id, job_number, phase_no, title, scope_of_work')
        .eq('id', fixedJobId!)
        .single()
      if (error) throw error
      return data
    },
  })

  const currentJob = fixedJob ?? activeJobs?.find((j) => j.id === activeJobId)

  const { data: materials, isLoading: loadingMaterials } = useQuery({
    queryKey: jobMaterialsKey(activeJobId),
    enabled: open && !!activeJobId,
    staleTime: 60_000,
    queryFn: () => fetchJobMaterialsForPicker(createClient(), activeJobId),
  })

  const effectiveScope = customScope ?? currentJob?.scope_of_work ?? ''

  const generated = useMemo(() => {
    if (!activeJobId || !materials) return []
    return decipherScopeToTasks(effectiveScope, materials, mode)
  }, [activeJobId, materials, effectiveScope, mode])

  const tasks = drafts ?? generated
  const selectedTasks = tasks.filter((t) => t.included && t.title.trim())

  function regenerate(nextMode: ScopeGenerationMode = mode, nextScope: string | null = customScope) {
    setMode(nextMode)
    setCustomScope(nextScope)
    setDrafts(null)
  }

  function patchDraft(key: string, updater: (t: ProposedTask) => ProposedTask) {
    setDrafts((prev) => (prev ?? generated).map((t) => (t.key === key ? updater(t) : t)))
  }

  function applyBulkAssignees(userId: string, on: boolean) {
    const next = on ? [...new Set([...bulkAssignees, userId])] : bulkAssignees.filter((id) => id !== userId)
    setBulkAssignees(next)
    setDrafts((prev) =>
      (prev ?? generated).map((t) => ({
        ...t,
        assigneeIds: on ? [...new Set([...t.assigneeIds, userId])] : t.assigneeIds.filter((id) => id !== userId),
      })),
    )
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!activeJobId) throw new Error('Pick a job first')
      if (selectedTasks.length === 0) throw new Error('Select at least one task')
      return createLinkedTasks(
        createClient(),
        selectedTasks.map((t) => ({
          jobId: activeJobId,
          title: t.title,
          description: t.description,
          priority: t.priority,
          due_date: t.due_date,
          requires_photo: t.requires_photo,
          assigneeIds: t.assigneeIds,
          materialIds: t.materialIds,
        })),
        currentTaskCount,
      )
    },
    onSuccess: (ids) => {
      queryClient.invalidateQueries({ queryKey: tasksKey(activeJobId) })
      queryClient.invalidateQueries({ queryKey: tasksKey(undefined) })
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(activeJobId) })
      queryClient.invalidateQueries({ queryKey: taskLineItemsKey(undefined) })
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['job', activeJobId, 'task-titles'] })
      toast.success(`Created ${ids.length} tech task${ids.length === 1 ? '' : 's'} with linked line items`)
      handleClose()
    },
    onError: (err: Error) => {
      toast.error(`Could not create tasks: ${err.message}`)
    },
  })

  function handleClose() {
    setDrafts(null)
    setCustomScope(null)
    setBulkAssignees([])
    setShowScopeBox(false)
    onClose()
  }

  const positiveMaterials = useMemo(() => (materials ?? []).filter((m) => m.quantity > 0), [materials])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden />
            Decipher Scope into Tech Task List
          </DialogTitle>
          <DialogDescription>
            Breaks the job’s scope of work and line items into crew-safe field tasks (all pricing automatically stripped).
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {/* Job picker when opened from All Tasks */}
          {!fixedJobId && (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Job</label>
              <select
                className="h-10 w-full rounded-md border bg-background px-2.5 text-sm"
                value={pickedJobId}
                onChange={(e) => {
                  setPickedJobId(e.target.value)
                  setCustomScope(null)
                  setDrafts(null)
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

          {currentJob && (
            <>
              {/* Mode selector & scope preview toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {MODE_OPTIONS.map((opt) => (
                    <Button
                      key={opt.id}
                      type="button"
                      size="sm"
                      variant={mode === opt.id ? 'default' : 'outline'}
                      onClick={() => regenerate(opt.id, customScope)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowScopeBox((v) => !v)}
                  >
                    {showScopeBox ? 'Hide scope text' : 'Edit / paste scope text'}
                  </Button>
                  {drafts && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setDrafts(null)}
                      title="Reset edits back to auto-generated tasks"
                    >
                      <RefreshCw className="mr-1 size-3.5" aria-hidden />
                      Reset
                    </Button>
                  )}
                </div>
              </div>

              {showScopeBox && (
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    Scope of Work text (edit or paste bullet points to re-decipher)
                  </label>
                  <Textarea
                    rows={4}
                    value={effectiveScope}
                    placeholder="Paste scope bullets or field notes here…"
                    onChange={(e) => regenerate(mode, e.target.value)}
                  />
                </div>
              )}

              {/* Bulk assign bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Users className="size-3.5" aria-hidden />
                  Assign all tasks to:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <AssigneePicker
                    profiles={profiles}
                    assigneeIds={bulkAssignees}
                    onToggle={applyBulkAssignees}
                  />
                </div>
              </div>

              {loadingMaterials ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Loading job scope &amp; line items…</p>
              ) : tasks.length === 0 ? (
                <div className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
                  No scope bullets or line items found on this job yet. Click <strong>Edit / paste scope text</strong> above to paste scope notes and generate tasks.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {tasks.map((t) => (
                    <div
                      key={t.key}
                      className={`rounded-lg border p-3 transition-opacity ${t.included ? 'bg-background' : 'bg-muted/30 opacity-60'}`}
                    >
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => patchDraft(t.key, (prev) => ({ ...prev, included: !prev.included }))}
                          aria-label={t.included ? `Exclude ${t.title}` : `Include ${t.title}`}
                          className="mt-1.5 text-primary"
                        >
                          {t.included ? <CheckSquare className="size-4" /> : <Square className="size-4 text-muted-foreground" />}
                        </button>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <Input
                            aria-label="Proposed task title"
                            value={t.title}
                            onChange={(e) => patchDraft(t.key, (prev) => ({ ...prev, title: e.target.value }))}
                            className="font-medium"
                          />
                          <CrewTextWarning text={t.title} />
                          <Textarea
                            aria-label="Proposed task description"
                            rows={2}
                            value={t.description}
                            placeholder="Field instructions for the tech…"
                            onChange={(e) => patchDraft(t.key, (prev) => ({ ...prev, description: e.target.value }))}
                            className="text-xs"
                          />
                          <CrewTextWarning text={t.description} />

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <select
                              aria-label="Priority"
                              className="h-8 rounded-md border bg-background px-2 text-xs"
                              value={t.priority}
                              onChange={(e) =>
                                patchDraft(t.key, (prev) => ({ ...prev, priority: e.target.value as TaskPriority }))
                              }
                            >
                              {TASK_PRIORITIES.map((p) => (
                                <option key={p.id} value={p.id}>{p.label}</option>
                              ))}
                            </select>
                            <input
                              type="date"
                              aria-label="Due date"
                              className="h-8 rounded-md border bg-background px-2 text-xs"
                              value={t.due_date ?? ''}
                              onChange={(e) =>
                                patchDraft(t.key, (prev) => ({ ...prev, due_date: e.target.value || null }))
                              }
                            />
                            <label className="flex items-center gap-1.5 rounded-md border px-2 py-1">
                              <input
                                type="checkbox"
                                checked={t.requires_photo}
                                onChange={(e) =>
                                  patchDraft(t.key, (prev) => ({ ...prev, requires_photo: e.target.checked }))
                                }
                              />
                              Photo req.
                            </label>
                            <div className="ml-auto">
                              <AssigneePicker
                                profiles={profiles}
                                assigneeIds={t.assigneeIds}
                                onToggle={(userId, on) =>
                                  patchDraft(t.key, (prev) => ({
                                    ...prev,
                                    assigneeIds: on
                                      ? [...new Set([...prev.assigneeIds, userId])]
                                      : prev.assigneeIds.filter((id) => id !== userId),
                                  }))
                                }
                              />
                            </div>
                          </div>

                          {/* Linked line items pills */}
                          {positiveMaterials.length > 0 && (
                            <div className="flex flex-col gap-1 pt-1">
                              <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                <Package className="size-3" aria-hidden />
                                Linked line items ({t.materialIds.length}):
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {positiveMaterials.map((m) => {
                                  const linked = t.materialIds.includes(m.id)
                                  return (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() =>
                                        patchDraft(t.key, (prev) => ({
                                          ...prev,
                                          materialIds: linked
                                            ? prev.materialIds.filter((id) => id !== m.id)
                                            : [...prev.materialIds, m.id],
                                        }))
                                      }
                                      className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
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
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="border-t pt-3">
          <Button variant="outline" onClick={handleClose} disabled={createMutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() => createMutation.mutate()}
            disabled={!activeJobId || selectedTasks.length === 0 || createMutation.isPending}
          >
            {createMutation.isPending
              ? 'Creating…'
              : `Create ${selectedTasks.length} Task${selectedTasks.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
