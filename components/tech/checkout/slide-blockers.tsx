'use client'

import { useEffect, useState } from 'react'
import { MaterialRequestForm } from '@/components/tech/material-request-form'
import { RoadblockForm } from '@/components/tech/roadblock-form'
import { Button } from '@/components/ui/button'
import type { TaskRow } from '@/lib/tasks'
import type { MyJob } from '@/lib/tech'

export function SlideBlockers({
  jobId,
  userId,
  tasks,
  materials,
  blocker,
  onSelect,
  onFormOpenChange,
}: {
  jobId: string
  userId: string
  tasks: TaskRow[]
  materials: MyJob['materials']
  blocker: 'none' | 'problem' | 'material' | null
  onSelect: (b: 'none' | 'problem' | 'material') => void
  // Next and Back wait while a form is open, so half-typed text is never thrown away.
  onFormOpenChange?: (open: boolean) => void
}) {
  const [form, setForm] = useState<'none' | 'problem' | 'material'>('none')
  useEffect(() => onFormOpenChange?.(form !== 'none'), [form, onFormOpenChange])

  if (form === 'problem') {
    return (
      <div className="flex flex-col gap-3 text-base">
        <h3 className="text-base font-semibold">Report a problem</h3>
        <RoadblockForm
          jobId={jobId}
          userId={userId}
          tasks={tasks}
          open
          onSent={() => onSelect('problem')}
          onClose={() => setForm('none')}
        />
      </div>
    )
  }

  if (form === 'material') {
    return (
      <div className="flex flex-col gap-3 text-base">
        <h3 className="text-base font-semibold">Need material</h3>
        <MaterialRequestForm
          jobId={jobId}
          userId={userId}
          materials={materials}
          tasks={tasks}
          open
          onSent={() => onSelect('material')}
          onClose={() => setForm('none')}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 text-base">
      <p className="text-muted-foreground">Anything stopping tomorrow&apos;s work?</p>
      <Button
        type="button"
        variant={blocker === 'none' ? 'default' : 'outline'}
        aria-pressed={blocker === 'none'}
        className="h-12 w-full justify-start px-4 text-base"
        onClick={() => onSelect('none')}
      >
        No, all good
      </Button>
      <Button
        type="button"
        variant={blocker === 'problem' ? 'default' : 'outline'}
        aria-pressed={blocker === 'problem'}
        className="h-12 w-full justify-start px-4 text-base"
        onClick={() => setForm('problem')}
      >
        Report a problem
      </Button>
      <Button
        type="button"
        variant={blocker === 'material' ? 'default' : 'outline'}
        aria-pressed={blocker === 'material'}
        className="h-12 w-full justify-start px-4 text-base"
        onClick={() => setForm('material')}
      >
        Need material
      </Button>
    </div>
  )
}
