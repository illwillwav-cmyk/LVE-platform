// Crew-safe persistent localStorage cache for tech & field queries so field techs can view
// their assigned jobs, tasks, scope, materials, site notes, and pickup status with poor/no signal.
// NEVER persists office pricing, estimates, or BOM cost queries.
import type { QueryClient } from '@tanstack/react-query'

const STORAGE_KEY = 'lve-offline-cache-v1'
const MAX_AGE_MS = 24 * 60 * 60 * 1000 // 24 hours
// The app's query defaults (components/providers.tsx). Loaded data is kept as long as this cache so a tech's job stays
// readable in a dead zone; it counts as fresh for a minute, so a tab switch or a return to a screen doesn't reload it.
export const queryDefaults = { gcTime: MAX_AGE_MS, staleTime: 60_000 }
// Any save marks every loaded screen stale except the catalogue's (its saves invalidate it themselves), without
// reloading what is on screen: the next screen opened reloads, as it did before the minute of freshness. Only screens
// opened with no save in between are served from the cache.
const SAVES_INVALIDATE_THEMSELVES = new Set(['items', 'assemblies', 'labour-classes', 'company-settings', 'suppliers'])
export function markStaleAfterSave(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ refetchType: 'none', predicate: (q) => !SAVES_INVALIDATE_THEMSELVES.has(String(q.queryKey[0])) })
}
const MAX_BYTES = 2_500_000 // ~2.5 MB soft cap so localStorage never overflows

// Only crew-safe query key prefixes are persisted to localStorage.
const PERSIST_PREFIXES = new Set([
  'me',
  'profiles',
  'my',
  'my-jobs',
  'my-job',
  'my-time',
  'my-open-entry',
  'my-requests',
  'my-roadblocks',
  'field-jobs',
  'field-job',
  'job-pos',
  'field-log',
  'tasks',
  'site-notes',
  'site-files',
  'inventory',
  'job-walks',
  'job-walk',
  'weather',
])

interface StoredEntry {
  queryKey: readonly unknown[]
  data: unknown
  updatedAt: number
}

interface StoredPayload {
  savedAt: number
  userId: string   // whose data this is: another user's payload is never shown
  entries: StoredEntry[]
}

// The vault's reads (logins, activity, notes to review) never reach the phone's storage, even if one is added above.
// Revealed passwords are never in a query at all: screens keep them in component state for 30 seconds.
export const NEVER_PERSIST = /^vault/

export function shouldPersistKey(queryKey: readonly unknown[]): boolean {
  const head = queryKey[0]
  // One job's problems (jobRoadblocksKey), so a blocked card keeps its reason offline; never the office's lists of all of them.
  if (head === 'roadblocks') return queryKey[1] === 'job'
  return typeof head === 'string' && !NEVER_PERSIST.test(head) && PERSIST_PREFIXES.has(head)
}

// The one pending save (only one cache is attached at a time) and whether saving is off: signing out clears the
// cache, and a save already scheduled must not write the old user's data back before the page leaves.
let pendingPersist: ReturnType<typeof setTimeout> | null = null
let suspended = false

export function clearOfflineCache(): void {
  if (pendingPersist) clearTimeout(pendingPersist)
  pendingPersist = null
  suspended = true
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore storage errors in private mode
  }
}

export function getOfflineCacheSavedAt(): number | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredPayload
    return typeof parsed.savedAt === 'number' ? parsed.savedAt : null
  } catch {
    return null
  }
}

export function hydrateOfflineCache(queryClient: QueryClient, userId: string): void {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as StoredPayload
    if (!parsed || !Array.isArray(parsed.entries)) return
    if (parsed.userId !== userId) {
      clearOfflineCache()
      return
    }
    const now = Date.now()
    for (const entry of parsed.entries) {
      if (!entry || !Array.isArray(entry.queryKey) || !shouldPersistKey(entry.queryKey)) continue
      if (now - entry.updatedAt > MAX_AGE_MS) continue
      // Only hydrate if not already populated in memory.
      if (queryClient.getQueryData(entry.queryKey) === undefined) {
        queryClient.setQueryData(entry.queryKey, entry.data, { updatedAt: entry.updatedAt })
        // Shown at once (offline too), but always out of date: the screen that uses it reloads it as soon as there is
        // signal. Without this a saved list counted as fresh and hid changes made since (a task blocked elsewhere).
        void queryClient.invalidateQueries({ queryKey: entry.queryKey, exact: true, refetchType: 'none' })
      }
    }
  } catch {
    // corrupted cache: clear silently
    clearOfflineCache()
  }
}

// viewing: an office user viewing as someone (View as). Nothing is loaded or saved, and the office user's own saved data
// is dropped, so the viewed person's screens never mix with it and nothing of theirs is left on the phone after Exit.
export function attachOfflineCache(queryClient: QueryClient, userId: string, { viewing = false } = {}): () => void {
  if (typeof window === 'undefined') return () => {}
  if (viewing) {
    clearOfflineCache()
    return () => {}
  }
  hydrateOfflineCache(queryClient, userId)
  suspended = false   // after hydrating: dropping a bad or foreign payload clears (and suspends) on the way

  const persist = () => {
    pendingPersist = null
    if (suspended) return
    try {
      const now = Date.now()
      const entries: StoredEntry[] = []
      for (const q of queryClient.getQueryCache().getAll()) {
        if (q.state.status !== 'success' || q.state.data === undefined) continue
        if (!shouldPersistKey(q.queryKey)) continue
        if (now - q.state.dataUpdatedAt > MAX_AGE_MS) continue
        entries.push({ queryKey: q.queryKey, data: q.state.data, updatedAt: q.state.dataUpdatedAt })
      }
      if (entries.length === 0) return
      // Keep newest entries if payload exceeds soft cap.
      entries.sort((a, b) => b.updatedAt - a.updatedAt)
      let json = JSON.stringify({ savedAt: now, userId, entries } satisfies StoredPayload)
      while (json.length > MAX_BYTES && entries.length > 1) {
        entries.pop()
        json = JSON.stringify({ savedAt: now, userId, entries } satisfies StoredPayload)
      }
      if (json.length <= MAX_BYTES) {
        window.localStorage.setItem(STORAGE_KEY, json)
      }
    } catch {
      // ignore quota / private browsing errors
    }
  }

  const unsub = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return
    if (suspended || !shouldPersistKey(event.query.queryKey)) return
    if (pendingPersist) clearTimeout(pendingPersist)
    pendingPersist = setTimeout(persist, 600)
  })

  return () => {
    unsub()
    if (pendingPersist) clearTimeout(pendingPersist)
    pendingPersist = null
  }
}
