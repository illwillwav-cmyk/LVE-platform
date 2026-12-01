'use client'

import { Suspense } from 'react'
import { TaskViews } from '@/components/task/task-views'

export default function TasksPage() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Tasks</h1>
      {/* TaskViews reads the query string, which a prerendered page only has in the browser. */}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <TaskViews placeFilter />
      </Suspense>
    </div>
  )
}
