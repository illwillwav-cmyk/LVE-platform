'use client'

import { useQuery } from '@tanstack/react-query'
import { Fragment, useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Role } from '@/lib/auth'
import { removedPeopleIds } from '@/lib/view-as-actions'

export interface TaskProfile { id: string; full_name: string; role: Role }

const RANK = { tech: 0, supervisor: 1, office: 2 }

const nameOf = (p: TaskProfile) => p.full_name || 'Unnamed user'

// People whose access was removed in Settings: left out of the pickers (unless already on the task).
export const removedPeopleQuery = { queryKey: ['profiles', 'removed'], queryFn: () => removedPeopleIds(), staleTime: 5 * 60_000 }

// The people a picker lists, searched: the people on this job first ("On this job"), then everyone else; techs, then
// supervisors, then office within each. Removed people are hidden unless `keep` holds them.
export function pickerGroups(profiles: TaskProfile[], search: string, onJob: ReadonlySet<string> | undefined, removed: ReadonlySet<string>, keep: readonly string[] = []) {
  const s = search.trim().toLowerCase()
  const shown = profiles
    .filter((p) => (!removed.has(p.id) || keep.includes(p.id)) && nameOf(p).toLowerCase().includes(s))
    .sort((a, b) => RANK[a.role] - RANK[b.role]) // the sort keeps name order within each role
  if (!onJob?.size) return [{ label: null, people: shown }]
  return [
    { label: 'On this job', people: shown.filter((p) => onJob.has(p.id)) },
    { label: 'Everyone else', people: shown.filter((p) => !onJob.has(p.id)) },
  ].filter((g) => g.people.length > 0)
}

function PeopleList({ profiles, onJob, keep, row }: {
  profiles: TaskProfile[]; onJob?: ReadonlySet<string>; keep?: readonly string[]; row: (p: TaskProfile) => ReactNode
}) {
  const [search, setSearch] = useState('')
  const { data: removed } = useQuery(removedPeopleQuery)
  const groups = pickerGroups(profiles, search, onJob, new Set(removed ?? []), keep)
  return (
    <>
      <Input aria-label="Search people" placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="flex max-h-60 flex-col overflow-y-auto">
        {groups.map((g) => (
          <Fragment key={g.label ?? 'all'}>
            {g.label && <li role="presentation" className="px-1 pt-2 pb-0.5 text-xs font-semibold tracking-[.04em] text-ink-muted uppercase">{g.label}</li>}
            {g.people.map((p) => <li key={p.id}>{row(p)}</li>)}
          </Fragment>
        ))}
        {groups.every((g) => g.people.length === 0) && <li className="px-1 py-1 text-ink-muted">Nobody matches.</li>}
      </ul>
    </>
  )
}

const ROW = 'flex min-h-8 w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-accent pointer-coarse:min-h-11'

// Names only: nothing here reads or shows a rate.
export function AssigneePicker({ profiles, assigneeIds, onToggle, open, onOpenChange, onJob }: {
  profiles: TaskProfile[]
  assigneeIds: string[]
  onToggle: (userId: string, assigned: boolean) => void
  open?: boolean // set by the list's "a" key; left out, the picker opens and closes itself
  onOpenChange?: (open: boolean) => void
  onJob?: ReadonlySet<string> // people on this job's visits and tasks, listed first
}) {
  const names = assigneeIds.map((id) => { const p = profiles.find((x) => x.id === id); return p ? nameOf(p) : '…' })
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={`Assignees: ${names.join(', ') || 'nobody'}`}
        className="h-8 max-w-48 truncate rounded-md border bg-background px-2 text-left text-sm"
      >
        {names.join(', ') || <span className="text-ink-muted">Unassigned</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <PeopleList profiles={profiles} onJob={onJob} keep={assigneeIds} row={(p) => (
          <label className={ROW}>
            <input type="checkbox" checked={assigneeIds.includes(p.id)} onChange={(e) => onToggle(p.id, e.target.checked)} />
            <span className="min-w-0 flex-1 truncate">{nameOf(p)}</span>
            <span className="text-xs text-ink-muted capitalize">{p.role}</span>
          </label>
        )} />
      </PopoverContent>
    </Popover>
  )
}

// The bulk "Assign…" / "Unassign…" button: pick one person, and it applies to every selected task.
export function BulkPeopleButton({ label, profiles, onJob, onPick, disabled, only }: {
  label: string; profiles: TaskProfile[]; onJob?: ReadonlySet<string>; onPick: (userId: string) => void; disabled?: boolean
  only?: ReadonlySet<string> // Unassign lists only the people on the selected tasks
}) {
  const [open, setOpen] = useState(false)
  const people = only ? profiles.filter((p) => only.has(p.id)) : profiles
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={disabled}
        className="h-8 rounded-md border bg-background px-3 text-sm font-medium disabled:opacity-50 max-lg:min-h-11 pointer-coarse:min-h-11">
        {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <PeopleList profiles={people} onJob={onJob} keep={only ? [...only] : []} row={(p) => (
          <button type="button" className={ROW} onClick={() => { onPick(p.id); setOpen(false) }}>
            <span className="min-w-0 flex-1 truncate">{nameOf(p)}</span>
            <span className="text-xs text-ink-muted capitalize">{p.role}</span>
          </button>
        )} />
      </PopoverContent>
    </Popover>
  )
}
