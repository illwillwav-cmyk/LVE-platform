import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachOfflineCache, clearOfflineCache, hydrateOfflineCache } from './offline-cache'

const KEY = 'lve-offline-cache-v1'
function fakeWindow(store: Map<string, string>) {
  ;(globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } },
  }
}
const saved = (userId: string) => JSON.stringify({
  savedAt: Date.now(), userId, entries: [{ queryKey: ['tasks', 'j1'], data: [{ id: 't1', status: 'scheduled' }], updatedAt: Date.now() }],
})

describe('offline cache', () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; vi.useRealTimers() })

  it('shows saved data at once but always as out of date, so it reloads when there is signal', () => {
    fakeWindow(new Map([[KEY, saved('u1')]]))
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    hydrateOfflineCache(qc, 'u1')
    expect(qc.getQueryData(['tasks', 'j1'])).toEqual([{ id: 't1', status: 'scheduled' }])
    expect(qc.getQueryState(['tasks', 'j1'])?.isInvalidated).toBe(true)
  })

  it('never shows another user\'s saved data, and drops it', () => {
    const store = new Map([[KEY, saved('userA')]])
    fakeWindow(store)
    const qc = new QueryClient()
    hydrateOfflineCache(qc, 'userB')
    expect(qc.getQueryData(['tasks', 'j1'])).toBeUndefined()
    expect(store.has(KEY)).toBe(false)
  })

  it('signing out cancels a pending save, so the old user\'s data is not written back', async () => {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    fakeWindow(store)
    const qc = new QueryClient()
    const detach = attachOfflineCache(qc, 'u1')
    await qc.fetchQuery({ queryKey: ['tasks', 'j1'], queryFn: async () => [{ id: 't1' }] })
    clearOfflineCache()
    vi.advanceTimersByTime(700)
    expect(store.has(KEY)).toBe(false)
    // still off for later loads until the next attach
    await qc.fetchQuery({ queryKey: ['tasks', 'j2'], queryFn: async () => [{ id: 't2' }] })
    vi.advanceTimersByTime(700)
    expect(store.has(KEY)).toBe(false)
    detach()
  })

  it('saves the signed-in user\'s data with their id', async () => {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    fakeWindow(store)
    const qc = new QueryClient()
    const detach = attachOfflineCache(qc, 'u1')
    await qc.fetchQuery({ queryKey: ['tasks', 'j1'], queryFn: async () => [{ id: 't1' }] })
    vi.advanceTimersByTime(700)
    expect(JSON.parse(store.get(KEY)!).userId).toBe('u1')
    detach()
  })
})
