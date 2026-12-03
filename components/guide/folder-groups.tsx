'use client'

// Crew-safe: a list of guides in folders, each a section that opens and closes with its count. Which folders are open
// is remembered per person on this device (`storageKey`, try/catch: a private window just forgets).
import { ChevronRight } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { groupByFolder } from '@/lib/guides'

// Read through useSyncExternalStore so the server render (all closed) and the browser's first render agree (as
// guide-view's Quick / Full). The stored string is the snapshot, so it only changes when the list does.
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
function read(key: string | null): string {
  try { return (key && window.localStorage.getItem(key)) || '[]' } catch { return '[]' }
}
function parse(raw: string): string[] {
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter((f) => typeof f === 'string') : [] } catch { return [] }
}

// openByDefault: every folder starts open and the closed ones are remembered (a to-do list such as the approvals);
// otherwise they start closed and the open ones are remembered.
export function FolderGroups<T extends { folder: string | null }>({ items, storageKey, label, openByDefault = false, children }: {
  items: T[]; storageKey: string | null; label: string; openByDefault?: boolean; children: (items: T[]) => React.ReactNode
}) {
  const listed = parse(useSyncExternalStore(subscribe, () => read(storageKey), () => '[]'))
  const isOpen = (folder: string) => listed.includes(folder) !== openByDefault
  // the toggle event also fires when a remembered folder opens on load: then nothing changes
  const toggle = (folder: string, now: boolean) => {
    const prev = parse(read(storageKey))
    const list = now !== openByDefault
    if (prev.includes(folder) === list || !storageKey) return
    try { window.localStorage.setItem(storageKey, JSON.stringify(list ? [...prev, folder] : prev.filter((f) => f !== folder))) } catch { /* not remembered */ }
    listeners.forEach((f) => f())
  }
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      {groupByFolder(items).map((g) => (
        <details key={g.folder} open={isOpen(g.folder)} onToggle={(e) => toggle(g.folder, e.currentTarget.open)}
          className="group rounded-md border" data-folder={g.folder}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 text-lg font-semibold hover:bg-muted [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-90" />
            <span className="min-w-0 flex-1 break-words">{g.folder}</span>
            <span className="shrink-0 rounded-full bg-muted px-2 text-base font-medium text-muted-foreground">{g.items.length}<span className="sr-only">{g.items.length === 1 ? ' guide' : ' guides'}</span></span>
          </summary>
          <div className="px-3">{children(g.items)}</div>
        </details>
      ))}
    </div>
  )
}
