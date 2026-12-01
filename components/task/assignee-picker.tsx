'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Role } from '@/lib/auth'

export interface TaskProfile { id: string; full_name: string; role: Role }

const RANK = { tech: 0, supervisor: 1, office: 2 }

const nameOf = (p: TaskProfile) => p.full_name || 'Unnamed user'

// Names only: nothing here reads or shows a rate.
export function AssigneePicker({ profiles, assigneeIds, onToggle, open, onOpenChange }: {
  profiles: TaskProfile[]
  assigneeIds: string[]
  onToggle: (userId: string, assigned: boolean) => void
  open?: boolean // set by the list's "a" key; left out, the picker opens and closes itself
  onOpenChange?: (open: boolean) => void
}) {
  const [search, setSearch] = useState('')
  const names = assigneeIds.map((id) => { const p = profiles.find((x) => x.id === id); return p ? nameOf(p) : '…' })
  const shown = profiles
    .filter((p) => nameOf(p).toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => RANK[a.role] - RANK[b.role]) // techs, then supervisors, then office; the sort keeps name order within each
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={`Assignees: ${names.join(', ') || 'nobody'}`}
        className="h-8 max-w-48 truncate rounded-md border bg-background px-2 text-left text-sm"
      >
        {names.join(', ') || <span className="text-muted-foreground">Unassigned</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <Input aria-label="Search people" placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="flex max-h-60 flex-col overflow-y-auto">
          {shown.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2 rounded px-1 py-1 hover:bg-accent">
                <input type="checkbox" checked={assigneeIds.includes(p.id)} onChange={(e) => onToggle(p.id, e.target.checked)} />
                <span className="min-w-0 flex-1 truncate">{nameOf(p)}</span>
                <span className="text-xs text-muted-foreground capitalize">{p.role}</span>
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="px-1 py-1 text-muted-foreground">Nobody matches.</li>}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
