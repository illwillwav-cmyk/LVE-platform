'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

// Every screen saves through TanStack Query mutations, so one count covers them all. Offline, saves wait (paused)
// and still count as pending; they go out on reconnect.
export function SaveStatus() {
  // Read straight from the mutation cache, like the optimistic data (lib/optimistic.ts), so an edit shows on screen and
  // "Saving…" in the same render; useIsMutating lags a tick, long enough to read "All changes saved" before the save.
  const cache = useQueryClient().getMutationCache()
  const read = () => {
    const pending = cache.findAll({ status: 'pending' })
    return pending.length * 2 + (pending.some((m) => m.state.isPaused) ? 1 : 0)
  }
  const n = useSyncExternalStore((cb) => cache.subscribe(cb), read, () => 0)
  const pending = n >> 1
  // "Offline" means a save is being held for the connection. Check in and check out are never held (lib/time.ts,
  // TIME_MUTATION): with no signal they fail at once, so they read "Saving…" and then show their own Retry.
  const held = (n & 1) === 1
  // Closing or reloading the tab would drop the waiting saves, so the browser asks first.
  useEffect(() => {
    if (!pending) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending])
  return (
    <span role="status" className={`text-sm whitespace-nowrap ${pending && held ? 'font-medium text-amber-700' : 'text-muted-foreground'}`}>
      {/* One line always: the short form on phones and tablets, the full sentence on wider screens. */}
      <span className="lg:hidden">{!pending ? 'Saved' : held ? 'Offline' : 'Saving…'}</span>
      <span className="hidden lg:inline">
        {!pending ? 'All changes saved' : held ? 'Offline — changes will save when you reconnect' : 'Saving…'}
      </span>
    </span>
  )
}
