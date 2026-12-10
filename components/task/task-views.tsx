'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Sparkles } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { PlaceFilterSelect } from '@/components/place-filter'
import { BlockDialog } from '@/components/roadblock/block-dialog'
import { NewTaskDialog } from '@/components/task/new-task-dialog'
import { ScopeToTasksDialog } from '@/components/task/scope-to-tasks-dialog'
import { TaskBoard } from '@/components/task/task-board'
import { TaskDialog } from '@/components/task/task-dialog'
import { TaskFilters } from '@/components/task/task-filters'
import { localToday, officeJobHref, TaskList } from '@/components/task/task-list'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { closeoutKey } from '@/lib/closeout'
import { profilesQuery } from '@/lib/job-common'
import { matchesPlace, parsePlaceFilter, placeFilterParams, type PlaceFilter } from '@/lib/place-filter'
import { optimisticMutationOptions, readOptimistic, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'
import { gatedTask } from '@/lib/task-instructions'
import { fetchTaskLineItems, taskLineItemsKey } from '@/lib/task-scope'
import { applyTaskEdit, asksWhyBlocked, atEnd, fetchTasks, filterTasks, parseTaskFilter, saveTaskEdit, taskFilterParams, tasksKey, type Task, type TaskEdit } from '@/lib/tasks'

// One job's tasks, or (no jobId) the tasks of every active job. It reads the URL, so a page that can be
// prerendered must wrap it in <Suspense>.
// readOnly: the tasks can be looked at but every change is refused (a cancelled job).
// jobHref: where a task's job link goes (the field app has its own job page).
// canDelete: false for supervisors, whom tasks_delete refuses.
// placeFilter: the customer and site filter (office /tasks only: customers are office-only, and on one job every task has the same site).
// instructions: the field app's special-instruction gate (useInstructionGate): starting a task I'm on waits for its OK.
export function TaskViews({ jobId, readOnly, jobHref = officeJobHref, canDelete = true, placeFilter = false, instructions }: {
  jobId?: string; readOnly?: boolean; jobHref?: (jobId: string) => string; canDelete?: boolean; placeFilter?: boolean; instructions?: InstructionGate
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [today] = useState(localToday)
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [scopeOpen, setScopeOpen] = useState(false)
  const { load, tasks, dispatch, blockDialog } = useTaskEdits(jobId, readOnly, instructions)
  // The people on this job's visits, for the pickers' "On this job".
  const { data: visitCrew } = useQuery({
    queryKey: ['job', jobId, 'visit-crew'], enabled: !!jobId,
    queryFn: async () => {
      const { data, error } = await createClient().from('job_schedule_assignees').select('user_id').eq('job_id', jobId!)
      if (error) throw error
      return [...new Set(data.map((a) => a.user_id))]
    },
  })
  const { data: lineItemsByTask } = useQuery({
    queryKey: taskLineItemsKey(jobId),
    queryFn: () => fetchTaskLineItems(createClient(), jobId),
    staleTime: 30_000,
  })
  const { data: profiles } = useQuery(profilesQuery)
  const { data: me } = useQuery({
    queryKey: ['me'], staleTime: Infinity,
    queryFn: async () => (await createClient().auth.getClaims()).data?.claims.sub ?? '',
  })
  // The job quick-add adds to. A job with no task yet still needs it, so it is read on its own.
  const { data: job } = useQuery({
    queryKey: ['task-job', jobId], enabled: !!jobId,
    queryFn: async (): Promise<Task['job']> => {
      const { data, error } = await createClient().from('jobs').select('id, job_number, phase_no, title, customer_id, property_id').eq('id', jobId!).single()
      if (error) throw error
      return data
    },
  })


  if (!tasks || !profiles || me === undefined || (jobId && !job)) {
    return load.isError ? <LoadError what="the tasks" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted">Loading…</p>
  }

  const filter = parseTaskFilter(new URLSearchParams(searchParams.toString()), me)
  const place: PlaceFilter = placeFilter ? parsePlaceFilter(new URLSearchParams(searchParams.toString())) : { customerId: null, siteId: null }
  const placed = tasks.filter((t) => matchesPlace(t.job, place))
  const view = searchParams.get('view') === 'board' ? 'board' : 'list'
  // Rewrites only the named parts of the query string; the rest (the job page's ?tab=) stays.
  const go = (drop: string[], add: string) => {
    const rest = new URLSearchParams(searchParams.toString())
    drop.forEach((k) => rest.delete(k))
    const qs = [rest.toString(), add].filter(Boolean).join('&')
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Tabs value={view} onValueChange={(v) => go(['view'], v === 'board' ? 'view=board' : '')}>
          <TabsList>
            <TabsTrigger value="list">List</TabsTrigger>
            <TabsTrigger value="board">Board</TabsTrigger>
          </TabsList>
        </Tabs>
        {/* Both filters are written together, so changing one keeps the other. */}
        <TaskFilters filter={filter} me={me} profiles={profiles}
          onChange={(f) => go(['assignee', 'status', 'customer', 'site'], [taskFilterParams(f, me), placeFilterParams(place)].filter(Boolean).join('&'))}
          onClear={() => go(['assignee', 'status', 'customer', 'site'], '')}
          othersSet={!!placeFilterParams(place)}>
          {placeFilter && <PlaceFilterSelect value={place} clear={false}
            onChange={(p) => go(['assignee', 'status', 'customer', 'site'], [taskFilterParams(filter, me), placeFilterParams(p)].filter(Boolean).join('&'))} />}
        </TaskFilters>
        {!readOnly && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setScopeOpen(true)}>
              <Sparkles className="mr-1.5 size-3.5" aria-hidden />
              Decipher scope
            </Button>
            <Button size="sm" onClick={() => setNewTaskOpen(true)}>
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              New task
            </Button>
          </div>
        )}
      </div>
      <p className="text-xs text-ink-muted">Task titles and descriptions are visible to the crew. Never put prices in them.</p>
      {view === 'board'
        ? <TaskBoard tasks={filterTasks(placed, filter)} allTasks={tasks} job={job} profiles={profiles} me={me} today={today} dispatch={dispatch} jobHref={jobHref} canDelete={canDelete} lineItemsByTask={lineItemsByTask} />
        : <TaskList tasks={filterTasks(placed, filter)} allTasks={tasks} job={job} profiles={profiles} me={me} dispatch={dispatch} jobHref={jobHref} canDelete={canDelete} lineItemsByTask={lineItemsByTask} visitCrew={visitCrew} />}
      <NewTaskDialog
        open={newTaskOpen}
        onClose={() => setNewTaskOpen(false)}
        jobId={jobId}
        profiles={profiles}
        currentTaskCount={tasks.length}
      />
      <ScopeToTasksDialog
        open={scopeOpen}
        onClose={() => setScopeOpen(false)}
        jobId={jobId}
        profiles={profiles}
        currentTaskCount={tasks.length}
      />
      {blockDialog}
    </div>
  )
}

// Who is acting (signed in, not viewing as) and their special-instruction gate.
export type InstructionGate = { me: string; gate: (task: Task, then: () => void) => void }

// One job's tasks (or every active job's) with their optimistic saves: what the list, the board and a task opened from
// elsewhere (a plan pin) edit through. `blockDialog` asks "What's blocking it?" for a move to Blocked; render it.
// Every status change goes through `dispatch`, so starting a task of mine passes the instruction popup here.
export function useTaskEdits(jobId?: string, readOnly?: boolean, instructions?: InstructionGate) {
  const queryClient = useQueryClient()
  const key = tasksKey(jobId)
  const mutationKey = useMemo(() => ['task-edit', jobId ?? 'all'], [jobId])
  // A move to Blocked waits here for "What's blocking it?"; the rest of its patch (a board drop's place) is saved after.
  const [blocking, setBlocking] = useState<{ task: Task; rest: Extract<TaskEdit, { type: 'task.update' }>['patch'] } | null>(null)

  const load = useQuery({ queryKey: key, queryFn: () => fetchTasks(createClient(), jobId), refetchInterval: 15_000 })
  const tasks = useOptimisticData<Task[], TaskEdit>(key, mutationKey, applyTaskEdit)
  const options = optimisticMutationOptions<Task[], TaskEdit>({
    queryClient, queryKey: key, mutationKey, apply: applyTaskEdit,
    // Saves run one at a time, so the cache already holds every earlier edit (a task is there before it is assigned).
    mutationFn: (e) => saveTaskEdit(createClient(), queryClient.getQueryData<Task[]>(key) ?? [], e),
    errorMessage: () => 'Couldn’t save the task. Your change was undone.',
  })
  const { mutate } = useMutation({
    ...options,
    onSuccess: (...args) => {
      options.onSuccess?.(...args)
      // The jobs list counts open tasks, the job's material list names its tasks, and the closeout counts punch items.
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      if (jobId) queryClient.invalidateQueries({ queryKey: ['job', jobId, 'task-titles'] })
      if (jobId) queryClient.invalidateQueries({ queryKey: ['job-flow-meta', jobId] })   // Assign crew on the flow bar
      queryClient.invalidateQueries({ queryKey: jobId ? closeoutKey(jobId) : ['closeout'] })
    },
    onError: (...args) => {
      options.onError?.(...args)
      // Usually someone else changed or deleted the task: show what is there now.
      queryClient.invalidateQueries({ queryKey: key })
    },
  })

  // A new task is numbered from the list as it is now, not as this render saw it.
  const dispatch = (e: TaskEdit) => {
    if (readOnly) return void toast.error('This job is cancelled. Its tasks cannot be changed.')
    const starts = instructions && gatedTask(e, readOptimistic(queryClient, key, mutationKey, applyTaskEdit) ?? [], instructions.me)
    if (starts) return instructions.gate(starts, () => save(e))
    save(e)
  }
  const save = (e: TaskEdit) => {
    const now = readOptimistic(queryClient, key, mutationKey, applyTaskEdit) ?? []
    if (asksWhyBlocked(e) && e.type === 'task.update') {
      const task = now.find((t) => t.id === e.id)
      // Already Blocked (a card reordered inside its column): nothing to ask.
      if (task && task.status !== 'blocked') {
        const rest = { ...e.patch }
        delete rest.status
        return setBlocking({ task, rest })
      }
    }
    mutate(e.type === 'task.add' ? { ...e, task: atEnd(now, e.task) } : e)
  }


  const blockDialog = blocking && (
    <BlockDialog task={blocking.task} onClose={(blocked) => {
      if (blocked && Object.keys(blocking.rest).length) mutate({ type: 'task.update', id: blocking.task.id, patch: blocking.rest })
      setBlocking(null)
    }} />
  )
  return { load, tasks, dispatch, blockDialog }
}

// A job's task opened on its own (from a plan pin): the same dialog and saves as the task list.
// readOnly (a cancelled job, View as): the dialog's controls are disabled, and nothing is saved.
export function OpenTaskDialog({ jobId, taskId, canDelete, jobHref = officeJobHref, readOnly = false, instructions, onClose }: {
  jobId: string; taskId: string; canDelete: boolean; jobHref?: (jobId: string) => string; readOnly?: boolean; instructions?: InstructionGate; onClose: () => void
}) {
  const { load, tasks, dispatch, blockDialog } = useTaskEdits(jobId, readOnly, instructions)
  const { data: profiles } = useQuery(profilesQuery)
  if (load.isError) return <LoadError what="the task" onRetry={() => load.refetch()} />
  const task = tasks?.find((t) => t.id === taskId)
  return (
    <>
      {profiles && task && <TaskDialog task={task} profiles={profiles} dispatch={dispatch} onClose={onClose} canDelete={canDelete} jobHref={jobHref} readOnly={readOnly} />}
      {blockDialog}
    </>
  )
}

// A task pin's "Open task" (office and /field): the task dialog over the pin.
export function OpenTaskButton(props: { jobId: string; taskId: string; canDelete: boolean; jobHref?: (jobId: string) => string; readOnly?: boolean; instructions?: InstructionGate }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button className="h-11 text-base" onClick={() => setOpen(true)}>Open task</Button>
      {open && <OpenTaskDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}
