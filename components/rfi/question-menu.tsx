'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { rfiLibrary } from '@/app/(app)/rfis/actions'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { RfiQuestion } from '@/lib/rfi'
import { COMMON_QUESTIONS, commonLines, withNewIds } from '@/lib/rfi-library'

type Line = { who: string; what: string }
const lineText = (l: Line) => (l.who ? `${l.who}: ${l.what}` : l.what)

// A button that opens Blank, Common and Used before (fetched on open, office only through RLS), with a search box.
function LibraryMenu<T>({ label, search: searchLabel, blank, common, used, show, onPick }: {
  label: string; search: string; blank: string; common: T[]; used: 'questions' | 'lines'; show: (t: T) => string; onPick: (t: T | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const lib = useQuery({ queryKey: ['rfi-library'], queryFn: rfiLibrary, enabled: open, staleTime: 0 })
  const q = search.trim().toLowerCase()
  const match = (t: T) => show(t).toLowerCase().includes(q)
  const before = (lib.data?.ok ? lib.data[used] : []) as T[]
  const pick = (t: T | null) => { setOpen(false); setSearch(''); onPick(t) }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="sm" variant="outline" className="self-start" />}>{label}</PopoverTrigger>
      <PopoverContent align="start" className="w-[min(32rem,90vw)] p-0">
        <Command shouldFilter={false} label={searchLabel}>
          <CommandInput placeholder={searchLabel} value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            {!q && <CommandGroup><CommandItem value="blank" onSelect={() => pick(null)}>{blank}</CommandItem></CommandGroup>}
            <CommandGroup heading="Common">
              {common.filter(match).map((t, i) => <CommandItem key={i} value={`c${i}`} onSelect={() => pick(t)}>{show(t)}</CommandItem>)}
            </CommandGroup>
            <CommandGroup heading="Used before">
              {lib.isPending ? <p className="px-2 py-1.5 text-sm text-ink-muted">Loading…</p>
                : lib.data && !lib.data.ok ? <p className="px-2 py-1.5 text-sm text-destructive">{lib.data.message}</p>
                : lib.isError ? <p className="px-2 py-1.5 text-sm text-destructive">Could not load the library.</p>
                : before.filter(match).map((t, i) => <CommandItem key={i} value={`u${i}`} onSelect={() => pick(t)}>{show(t)}</CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

// Appends a copy with a new id; Blank is an empty question as before (Tick many, so it still asks for choices).
export function QuestionMenu({ onAdd }: { onAdd: (q: RfiQuestion) => void }) {
  return (
    <LibraryMenu<Omit<RfiQuestion, 'id'>> label="Add question" search="Search questions" blank="Blank question" common={COMMON_QUESTIONS} used="questions"
      show={(q) => q.text} onPick={(q) => onAdd(withNewIds(q ?? { text: '', detail: '', choices: [], kind: 'many' }))} />
  )
}

export function LineMenu({ customer, onAdd }: { customer: string; onAdd: (l: Line) => void }) {
  return (
    <LibraryMenu<Line> label="Add a line" search="Search lines" blank="Blank line" common={commonLines(customer)} used="lines"
      show={lineText} onPick={(l) => onAdd(l ? { ...l } : { who: '', what: '' })} />
  )
}
