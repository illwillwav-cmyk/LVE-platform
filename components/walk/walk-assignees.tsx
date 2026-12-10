'use client'

// Who is on a walk: anyone with a login, any number, ticked in a list grouped Office / Supervisors / Techs (modelled on
// the task AssigneePicker). Each tick calls onToggle; the walk page saves it at once, Start walk collects them.
import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { removedPeopleQuery } from '@/components/task/assignee-picker'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { profilesQuery } from '@/lib/job-common'

const ROLES = [['office', 'Office'], ['supervisor', 'Supervisors'], ['tech', 'Techs']] as const
// Finger-sized below 1024 px and on touch screens; 16 px text on a phone.
const TOUCH = 'max-lg:min-h-11 pointer-coarse:min-h-11 max-sm:text-base'

export function WalkPeoplePicker({ id, value, onToggle, disabled }: {
  id?: string; value: string[]; onToggle: (userId: string, on: boolean) => void; disabled?: boolean
}) {
  const [search, setSearch] = useState('')
  const { data: profiles } = useQuery(profilesQuery)
  const { data: removed } = useQuery(removedPeopleQuery)
  const gone = new Set(removed ?? [])
  const names = value.map((uid) => profiles?.find((p) => p.id === uid)?.full_name || '…')
  const s = search.trim().toLowerCase()
  // Removed people are left out unless already on the walk.
  const shown = (profiles ?? []).filter((p) => (!gone.has(p.id) || value.includes(p.id)) && (p.full_name || '').toLowerCase().includes(s))
  return (
    <Popover>
      <PopoverTrigger id={id} disabled={disabled} aria-label={`Assigned to: ${names.join(', ') || 'nobody'}`}
        className={`min-h-9 w-full rounded-md border border-line bg-surface px-2 py-1 text-left text-sm disabled:opacity-50 ${TOUCH}`}>
        {names.join(', ') || <span className="text-ink-muted">Not assigned</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)]">
        <Input aria-label="Search people" placeholder="Search people" className="h-11 text-base lg:h-9 lg:text-sm pointer-coarse:h-11" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="flex max-h-72 flex-col overflow-y-auto">
          {ROLES.map(([role, label]) => {
            const people = shown.filter((p) => p.role === role)
            return people.length > 0 && (
              <Fragment key={role}>
                <li role="presentation" className="px-1 pt-2 pb-0.5 text-xs font-semibold tracking-[.04em] text-ink-muted uppercase">{label}</li>
                {people.map((p) => (
                  <li key={p.id}>
                    <label className={`flex min-h-8 w-full items-center gap-2 rounded px-1 py-1 hover:bg-accent ${TOUCH}`}>
                      <input type="checkbox" className="size-4" checked={value.includes(p.id)} onChange={(e) => onToggle(p.id, e.target.checked)} />
                      <span className="min-w-0 flex-1 truncate">{p.full_name || 'Unnamed user'}</span>
                    </label>
                  </li>
                ))}
              </Fragment>
            )
          })}
          {shown.length === 0 && <li className="px-1 py-1 text-ink-muted">Nobody matches.</li>}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
