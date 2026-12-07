'use client'

// Office only (the office Nav is its one user): the ⌘K palette. Ctrl/Cmd+K, "/" (outside text fields), or the search
// button opens it. It jumps to a page (filtered here, no database read), or to an estimate, job, request, customer or
// site: one database read (quick_search, office only, under row-level security) per pause in typing.
import { useQuery } from '@tanstack/react-query'
import { Command as CommandPrimitive } from 'cmdk'
import { Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { Kbd } from '@/components/kbd'
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Button } from '@/components/ui/button'
import { usePerms } from '@/components/perms'
import { filterCommands, isTypingTarget, paletteCommands, type PaletteCommand } from '@/lib/shell'
import { createClient } from '@/lib/supabase/client'

const GROUPS = [
  ['estimate', 'Estimates'], ['job', 'Jobs'], ['request', 'Requests'], ['customer', 'Customers'], ['site', 'Sites'],
] as const


type Hit = { kind: string; id: string; label: string; detail: string }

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

const row = 'min-h-11 gap-2.5 rounded-lg! px-2.5 text-sm data-selected:bg-navy-50'
const groupHeading = '**:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:pt-2.5 **:[[cmdk-group-heading]]:text-[11px] **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:tracking-[.06em] **:[[cmdk-group-heading]]:text-ink-muted **:[[cmdk-group-heading]]:uppercase'

/** The palette's rows: matching pages first, then the search hits by kind. status: "Searching…" or the error line. */
export function PaletteList({ text, rows, status, onPage, onHit }: {
  text: string; rows: Hit[]; status: string | null; onPage: (cmd: PaletteCommand) => void; onHit: (kind: string, id: string) => void
}) {
  const perms = usePerms()
  const commands = useMemo(() => paletteCommands(perms), [perms])
  const pages = filterCommands(commands, text)
  return (
    <>
      {status ? <p className="px-3 py-2 text-sm text-ink-muted">{status}</p> : <CommandEmpty>Nothing found.</CommandEmpty>}
      {pages.length > 0 && (
        <CommandGroup heading="Go to" className={groupHeading}>
          {pages.map((cmd) => {
            const Icon = cmd.icon
            return (
              <CommandItem key={cmd.id} value={cmd.id} className={`group/row ${row}`} onSelect={() => onPage(cmd)}>
                <span className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-sunken text-ink2 group-data-selected/row:bg-navy group-data-selected/row:text-white">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
              </CommandItem>
            )
          })}
        </CommandGroup>
      )}
      {GROUPS.map(([kind, label]) => {
        const hits = rows.filter((r) => r.kind === kind)
        return hits.length ? (
          <CommandGroup key={kind} heading={label} className={groupHeading}>
            {hits.map((r) => {
              const num = /^([A-Z]+-\d+(?:-\d+)?)\s(.*)$/.exec(r.label)
              return (
                <CommandItem key={`${kind}:${r.id}`} value={`${kind}:${r.id}`} className={row} onSelect={() => onHit(kind, r.id)}>
                  <span className="min-w-0 flex-1 truncate">
                    {num ? <><span className="font-mono">{num[1]}</span> {num[2]}</> : r.label}
                  </span>
                  {r.detail && <span className="max-w-[40%] truncate text-ink-muted">{r.detail}</span>}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null
      })}
    </>
  )
}

export function PaletteFooter() {
  return (
    <div className="hidden flex-wrap items-center gap-3.5 border-t border-line px-3.5 py-2 text-xs text-ink-muted lg:flex">
      <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
      <span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span>
      <span className="flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
      <span className="flex items-center gap-1"><Kbd>/</Kbd> search</span>
    </div>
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
        return
      }
      // "/" is text in a field or a grid cell, and does nothing while this or another dialog is open.
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || open || isTypingTarget(e.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      e.preventDefault()
      onOpenChange(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChange, open])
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
  const typed = text.trim()
  const go = (href: string) => {
    onOpenChange(false)
    setText('')
    router.push(href)
  }
  const searching = typed.length >= 2
  const status = !searching ? null : found.isError ? 'Couldn’t search. Try again.' : found.isPending || q !== typed ? 'Searching…' : null
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search"
      description="Jump to a page, or find an estimate, job, request, customer or site"
      className="top-[12vh] w-[640px] max-w-[calc(100%-2rem)] gap-0 rounded-[14px]! shadow-[var(--shadow-pop)] sm:max-w-[640px]"
    >
      <Command shouldFilter={false} label="Search LVE" className="rounded-[14px]! p-0">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 shrink-0 text-ink-muted" aria-hidden />
          <CommandPrimitive.Input
            placeholder="Jump to a page, job, estimate or customer…"
            className="h-[54px] min-w-0 flex-1 bg-transparent text-base text-ink outline-hidden placeholder:text-ink-muted"
            value={text}
            onValueChange={setText}
          />
        </div>
        <CommandList className="max-h-[min(420px,56vh)] p-1.5">
          <PaletteList
            text={text}
            rows={searching ? found.data ?? [] : []}
            status={status}
            onPage={(cmd) => go(cmd.href)}
            onHit={(kind, id) => go(quickSearchHref(kind, id))}
          />
        </CommandList>
        <PaletteFooter />
      </Command>
    </CommandDialog>
  )
}
