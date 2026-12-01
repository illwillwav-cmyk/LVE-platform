'use client'

import { useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { Input } from '@/components/ui/input'

// "Add a task, press Enter": the title reaches the crew, so a price in it is warned about while it is typed (spec
// section 8). The warning never stops the save.
export function QuickAddTask({ status, label, className, onAdd }: {
  status: string; label: string; className?: string; onAdd: (title: string) => void
}) {
  const [typed, setTyped] = useState('')
  return (
    <div className={className}>
      <Input
        data-quick-add={status}
        aria-label={`Add a task to ${label}`}
        placeholder="Add a task, press Enter"
        className="h-7"
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          const title = e.currentTarget.value.trim()
          if (e.key === 'Escape') e.currentTarget.value = ''
          else if (e.key === 'Enter' && title) {
            onAdd(title)
            e.currentTarget.value = '' // focus stays in the box for the next one
          } else return
          setTyped('')
        }}
      />
      <CrewTextWarning text={typed} />
    </div>
  )
}
