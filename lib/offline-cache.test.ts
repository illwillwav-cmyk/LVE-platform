import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachOfflineCache, clearOfflineCache, hydrateOfflineCache, markStaleAfterSave, queryDefaults, shouldPersistKey } from './offline-cache'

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

it('a save marks other screens stale (the next one opened reloads), but not the catalogue', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: queryDefaults } })
  await qc.fetchQuery({ queryKey: ['field', 'home'], queryFn: async () => 1 })
  await qc.fetchQuery({ queryKey: ['items'], queryFn: async () => [], staleTime: 10 * 60_000 })
  const stale = (k: string[]) => qc.getQueryCache().find({ queryKey: k })!.isStale()
  expect(stale(['field', 'home'])).toBe(false)   // fresh for a minute
  await markStaleAfterSave(qc)
  expect(stale(['field', 'home'])).toBe(true)
  expect(stale(['items'])).toBe(false)
})

it('never writes the vault\'s reads to the phone, and never loads one back', async () => {
  vi.useFakeTimers()
  const store = new Map<string, string>()
  fakeWindow(store)
  const qc = new QueryClient()
  const detach = attachOfflineCache(qc, 'u1')
  const MADE_UP = 'made-up-Zq7!login'
  for (const key of [['vault-logins', 's1'], ['vault-status'], ['vault-events'], ['vault-notes'], ['vault', 'x']]) {
    expect(shouldPersistKey(key)).toBe(false)
    await qc.fetchQuery({ queryKey: key, queryFn: async () => [{ username: MADE_UP }] })
  }
  await qc.fetchQuery({ queryKey: ['site-notes', 's1'], queryFn: async () => [{ body: 'Park in back' }] })
  vi.advanceTimersByTime(700)
  expect(store.get(KEY)).toContain('Park in back')
  expect(store.get(KEY)).not.toContain(MADE_UP)
  expect(store.get(KEY)).not.toContain('vault')
  detach()

  // a payload someone wrote by hand with a vault key in it is not loaded
  store.set(KEY, JSON.stringify({ savedAt: Date.now(), userId: 'u1', entries: [{ queryKey: ['vault-logins', 's1'], data: [MADE_UP], updatedAt: Date.now() }] }))
  const fresh = new QueryClient()
  hydrateOfflineCache(fresh, 'u1')
  expect(fresh.getQueryData(['vault-logins', 's1'])).toBeUndefined()
  vi.useRealTimers()
  delete (globalThis as { window?: unknown }).window
})

describe('offline cache while viewing as someone', () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; vi.useRealTimers() })

  it('saves nothing, loads nothing back, and drops the office user\'s saved data so the two are never mixed', async () => {
    vi.useFakeTimers()
    const store = new Map([[KEY, saved('office')]])
    fakeWindow(store)
    const qc = new QueryClient()
    const detach = attachOfflineCache(qc, 'office', { viewing: true })
    expect(qc.getQueryData(['tasks', 'j1'])).toBeUndefined()
    expect(store.has(KEY)).toBe(false)
    await qc.fetchQuery({ queryKey: ['my', 'jobs'], queryFn: async () => [{ id: 'tech-job' }] })
    vi.advanceTimersByTime(700)
    expect(store.has(KEY)).toBe(false)
    detach()
  })

  it('after Exit (a fresh attach as the office user) nothing of the viewed tech is loaded back', async () => {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    fakeWindow(store)
    const viewing = new QueryClient()
    attachOfflineCache(viewing, 'office', { viewing: true })()
    await viewing.fetchQuery({ queryKey: ['my', 'jobs'], queryFn: async () => [{ id: 'tech-job' }] })
    vi.advanceTimersByTime(700)
    const after = new QueryClient()
    const detach = attachOfflineCache(after, 'office')
    expect(after.getQueryData(['my', 'jobs'])).toBeUndefined()
    detach()
  })
})

it('keeps one job\'s problems for a blocked card offline, but no list of every problem', () => {
  expect(shouldPersistKey(['roadblocks', 'job', 'j1'])).toBe(true)
  expect(shouldPersistKey(['roadblocks', 'all'])).toBe(false)
  expect(shouldPersistKey(['roadblocks', 'open-count'])).toBe(false)
  expect(shouldPersistKey(['my', 'pin-codes', 'j1'])).toBe(true)
})
