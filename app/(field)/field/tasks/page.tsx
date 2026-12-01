'use client'

import { Suspense } from 'react'
import { TaskViews } from '@/components/task/task-views'

const fieldJobHref = (jobId: string) => `/field/jobs/${jobId}`

// Every task on every active job, the office's list and board, each task linking to the field app's job page.
export default function FieldTasksPage() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Tasks</h1>
      {/* TaskViews reads the query string, which a prerendered page only has in the browser. */}
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <TaskViews jobHref={fieldJobHref} canDelete={false} />
      </Suspense>
    </div>
  )
}
