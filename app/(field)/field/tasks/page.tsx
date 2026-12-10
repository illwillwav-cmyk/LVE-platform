'use client'

import { useQuery } from '@tanstack/react-query'
import { Suspense, useMemo } from 'react'
import { TaskViews } from '@/components/task/task-views'
import { meQuery } from '@/components/tech/check-in-card'
import { useInstructionGate } from '@/components/tech/special-instruction'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { useReadOnly } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'
import { fetchTasks, tasksKey } from '@/lib/tasks'

const fieldJobHref = (jobId: string) => `/field/jobs/${jobId}`

// Every task on every active job, the office's list and board, each task linking to the field app's job page.
// Starting a task I'm on waits for its special instruction's OK, once a day each (never in View as).
export default function FieldTasksPage() {
  const { readOnly } = useReadOnly()
  const { data: signedIn } = useQuery(meQuery)
  const me = readOnly ? undefined : signedIn
  // The same query TaskViews runs, so nothing is read twice.
  const tasks = useQuery({ queryKey: tasksKey(), queryFn: () => fetchTasks(createClient()), refetchInterval: 15_000 })
  const mine = useMemo(() => (me ? (tasks.data ?? []).filter((t) => t.assigneeIds.includes(me)) : []), [me, tasks.data])
  const instructions = useInstructionGate({ tasks: mine, me, enabled: !!tasks.data, pop: false })
  return (
    <div className="flex flex-col gap-3">
      {instructions.modal}
      <LargeTitle title="Tasks" />
      {/* TaskViews reads the query string, which a prerendered page only has in the browser. */}
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}>
        <TaskViews jobHref={fieldJobHref} canDelete={false} instructions={me ? { me, gate: instructions.gate } : undefined} />
      </Suspense>
    </div>
  )
}
