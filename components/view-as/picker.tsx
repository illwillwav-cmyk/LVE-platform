'use client'

import { useQuery } from '@tanstack/react-query'
import { useTransition } from 'react'
import { toast } from 'sonner'
import { leaveTo } from '@/components/view-as/banner'
import { setViewAs, viewAsPeople } from '@/lib/view-as-actions'

/** Office only (the caller decides): see the field screens as an active supervisor, or the tech app as a tech. */
export function ViewAsPicker({ className }: { className?: string }) {
  // Not a persisted key (lib/offline-cache.ts PERSIST_PREFIXES): the list stays off the phone.
  const people = useQuery({ queryKey: ['view-as-people'], queryFn: () => viewAsPeople(), staleTime: 5 * 60_000 })
  const [pending, start] = useTransition()
  const group = (role: 'supervisor' | 'tech') => (people.data ?? []).filter((p) => p.role === role)
  return (
    <select
      aria-label="View as"
      value=""
      disabled={pending || !people.data}
      className={`h-11 rounded-md border bg-background px-2 text-sm ${className ?? ''}`}
      onChange={(e) => {
        const id = e.target.value
        if (!id) return
        start(async () => {
          const r = await setViewAs(id)
          if (!r.ok) { toast.error(r.message); return }
          leaveTo(r.to)   // the page reloads clean: nothing of the office user's own is mixed in
        })
      }}
    >
      <option value="">View as</option>
      <optgroup label="Supervisors">{group('supervisor').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
      <optgroup label="Techs">{group('tech').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
    </select>
  )
}
