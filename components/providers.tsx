'use client'

import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { attachOfflineCache } from '@/lib/offline-cache'

// userId: the signed-in user (from the layout's session); the offline cache keeps only that user's data.
export function Providers({ userId, children }: { userId: string; children: React.ReactNode }) {
  // Every failed load says so, on every screen (not while offline); a screen may also show its own retry state.
  // Loaded data is kept 24 h so a tech's job stays readable in a dead zone (lib/offline-cache.ts). The other defaults
  // stay TanStack's on purpose: data reloads when the tab comes back, and saves wait for signal instead of failing
  // (the field's queued saves rely on it; check-in and check-out set their own networkMode).
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { gcTime: 24 * 60 * 60 * 1000 } },
        queryCache: new QueryCache({
          onError: (e) => {
            if (typeof navigator !== 'undefined' && !navigator.onLine) return
            toast.error(`Could not load data: ${e.message}`)
          },
        }),
      }),
  )

  useEffect(() => attachOfflineCache(queryClient, userId), [queryClient, userId])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>
  )
}
