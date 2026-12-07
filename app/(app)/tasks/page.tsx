'use client'

import { Suspense } from 'react'
import { TaskViews } from '@/components/task/task-views'
import { CARD_BODY, CARD_FRAME, PageHead, StudioPage } from '@/components/ui/studio-page'

export default function TasksPage() {
  return (
    <StudioPage>
      <PageHead eyebrow="Every active job" title="Tasks" />
      {/* One white card, as on the job page's Tasks tab, so the views' muted text sits on white. */}
      <div className={`${CARD_FRAME} ${CARD_BODY}`}>
        {/* TaskViews reads the query string, which a prerendered page only has in the browser. */}
        <Suspense fallback={<p className="text-sm text-ink-muted">Loading…</p>}>
          <TaskViews placeFilter />
        </Suspense>
      </div>
    </StudioPage>
  )
}
