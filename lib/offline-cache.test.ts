import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateOfflineCache } from './offline-cache'

describe('offline cache', () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window })

  it('shows saved data at once but always as out of date, so it reloads when there is signal', () => {
    const store = new Map<string, string>([['lve-offline-cache-v1', JSON.stringify({
      savedAt: Date.now(), entries: [{ queryKey: ['tasks', 'j1'], data: [{ id: 't1', status: 'scheduled' }], updatedAt: Date.now() }],
    })]])
    ;(globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, removeItem: () => {} } }
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    hydrateOfflineCache(qc)
    expect(qc.getQueryData(['tasks', 'j1'])).toEqual([{ id: 't1', status: 'scheduled' }])
    expect(qc.getQueryState(['tasks', 'j1'])?.isInvalidated).toBe(true)
  })
})
