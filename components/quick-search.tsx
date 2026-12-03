'use client'

// Office only (the office Nav is its one user): Ctrl/Cmd+K, or the search button, jumps to an estimate, job, request,
// customer or site. One database read (quick_search, office only, under row-level security) per pause in typing.
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

const GROUPS = [
  ['estimate', 'Estimates'], ['job', 'Jobs'], ['request', 'Requests'], ['customer', 'Customers'], ['site', 'Sites'],
] as const

export const quickSearchHref = (kind: string, id: string): string =>
  kind === 'estimate' ? `/estimates/${id}` : kind === 'job' ? `/jobs/${id}` : kind === 'request' ? `/requests?open=${id}`
    : kind === 'customer' ? `/customers/${id}` : `/sites/${id}`

export function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="ghost" className="size-11 shrink-0" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" onClick={onOpen}>
      <Search className="size-5" aria-hidden />
    </Button>
  )
}

export function QuickSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChange])
  const found = useQuery({
    queryKey: ['quick-search', q],
    enabled: open && q.length >= 2,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await createClient().rpc('quick_search', { q })
      if (error) throw error
      return data
    },
  })
  const go = (kind: string, id: string) => {
    onOpenChange(false)
    setText('')
    router.push(quickSearchHref(kind, id))
  }
  const rows = q.length >= 2 ? found.data ?? [] : []
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search" description="Find an estimate, job, request, customer or site">
      <Command shouldFilter={false}>
        <CommandInput aria-label="Search LVE" placeholder="Number, name or address" className="text-base sm:text-sm" value={text} onValueChange={setText} />
        <CommandList className="max-h-[60dvh]">
          <CommandEmpty>
            {q.length < 2 ? 'Type a number like E-12 or J-1001, a name or an address.' : found.isPending ? 'Searching…' : found.isError ? 'Couldn’t search. Try again.' : 'Nothing found.'}
          </CommandEmpty>
          {GROUPS.map(([kind, label]) => {
            const hits = rows.filter((r) => r.kind === kind)
            return hits.length ? (
              <CommandGroup key={kind} heading={label}>
                {hits.map((r) => (
                  <CommandItem key={`${kind}:${r.id}`} value={`${kind}:${r.id}`} className="min-h-11" onSelect={() => go(kind, r.id)}>
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    {r.detail && <span className="max-w-[40%] truncate text-muted-foreground">{r.detail}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null
          })}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
