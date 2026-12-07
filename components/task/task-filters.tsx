'use client'

import type { ReactNode } from 'react'
import type { TaskProfile } from '@/components/task/assignee-picker'
import { TASK_STATUSES, type TaskFilter } from '@/lib/tasks'

// children: more filters in the same row (the place filter on /tasks); othersSet makes Clear show for them too.
export function TaskFilters({ filter, me, profiles, onChange, onClear = () => onChange({ assignee: null, statuses: [] }), othersSet = false, children }: {
  filter: TaskFilter
  me: string
  profiles: TaskProfile[]
  onChange: (f: TaskFilter) => void
  onClear?: () => void
  othersSet?: boolean
  children?: ReactNode
}) {
  const known = filter.assignee === null || filter.assignee === 'unassigned' || filter.assignee === me || profiles.some((p) => p.id === filter.assignee)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <label className="flex items-center gap-2">
        Assignee
        <select
          className="h-8 rounded-md border bg-background px-2 text-sm max-lg:h-11 pointer-coarse:h-11"
          value={filter.assignee ?? ''}
          onChange={(e) => onChange({ ...filter, assignee: e.target.value || null })}
        >
          <option value="">Everyone</option>
          <option value={me}>Me</option>
          <option value="unassigned">Unassigned</option>
          {!known && <option value={filter.assignee!}>…</option>}
          {profiles.filter((p) => p.id !== me).map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Unnamed user'}</option>)}
        </select>
      </label>
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <legend className="sr-only">Status</legend>
        {TASK_STATUSES.map((s) => (
          <label key={s.id} className="flex items-center gap-1 whitespace-nowrap">
            <input
              type="checkbox"
              checked={filter.statuses.includes(s.id)}
              onChange={(e) => onChange({
                ...filter,
                // Kept in workflow order so the URL reads the same however the boxes were ticked.
                statuses: TASK_STATUSES.map((x) => x.id).filter((x) => (x === s.id ? e.target.checked : filter.statuses.includes(x))),
              })}
            />
            {s.label}
          </label>
        ))}
      </fieldset>
      {children}
      {(filter.assignee !== null || filter.statuses.length > 0 || othersSet) && (
        <button type="button" className="underline" onClick={onClear}>Clear</button>
      )}
    </div>
  )
}
