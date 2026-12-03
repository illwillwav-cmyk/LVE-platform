'use client'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { attachOfflineCache, markStaleAfterSave, queryDefaults } from '@/lib/offline-cache'

// userId: the signed-in user (from the layout's session); the offline cache keeps only that user's data.
export function Providers({ userId, children }: { userId: string; children: React.ReactNode }) {
  // Every failed load says so, on every screen (not while offline); a screen may also show its own retry state.
  // Loaded data is kept 24 h and is fresh for a minute (queryDefaults, lib/offline-cache.ts). The other defaults
  // stay TanStack's on purpose: data older than that reloads when the tab comes back, and saves wait for signal
  // instead of failing (the field's queued saves rely on it; check-in and check-out set their own networkMode).
  const [queryClient] = useState(() => {
    // A save marks the other screens stale so the next one opened reloads (markStaleAfterSave).
    const client: QueryClient = new QueryClient({
      defaultOptions: { queries: queryDefaults },
      mutationCache: new MutationCache({ onSuccess: () => { void markStaleAfterSave(client) } }),
      queryCache: new QueryCache({
        onError: (e) => {
          if (typeof navigator !== 'undefined' && !navigator.onLine) return
          toast.error(`Could not load data: ${e.message}`)
        },
      }),
    })
    return client
  })

  useEffect(() => attachOfflineCache(queryClient, userId), [queryClient, userId])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>
  )
}
