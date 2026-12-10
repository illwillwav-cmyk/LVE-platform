'use client'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PermsProvider } from '@/components/perms'
import { Toaster } from '@/components/ui/sonner'
import { ViewAsBanner } from '@/components/view-as/banner'
import { ViewAsProvider } from '@/components/view-as/context'
import { attachOfflineCache, markStaleAfterSave, queryDefaults } from '@/lib/offline-cache'
import { isStaleDeployError } from '@/lib/stale-deploy'
import type { Permission } from '@/lib/permissions'
import type { ViewAs } from '@/lib/view-as'

// One notice however many loads or saves hit it; reloading picks up the new build.
function showUpdated() {
  toast('LVE was updated. Reload to keep working.', {
    id: 'lve-updated', duration: Infinity, action: { label: 'Reload', onClick: () => window.location.reload() },
  })
}

// userId: the signed-in user (from the layout's session); the offline cache keeps only that user's data.
// viewAs: an office user viewing as someone (checked on the server): read only, a banner, and nothing saved offline.
// office: office extras on the field screens (the field layout passes it, false while viewing as; useFieldOffice reads it).
// phoneBar: a field/tech screen. Its bottom edge holds the tab bar, the red + and the ActionBar's main buttons, so
// toasts drop in at the top, just under the 56 px header, where they can't cover an action (a hovered toast never
// closes, so one sitting on "Need material" blocked it on a Surface with a mouse).
const BELOW_HEADER = 'calc(4rem + env(safe-area-inset-top))'

// perms: the permission set the screens follow (lib/view-as screenPerms: the viewed person's while viewing as).
export function Providers({ userId, viewAs = null, office = false, phoneBar = false, perms = [], hidden = [], children }: {
  userId: string; viewAs?: ViewAs | null; office?: boolean; phoneBar?: boolean; perms?: readonly Permission[]; hidden?: readonly Permission[]
  children: React.ReactNode
}) {
  // Every failed load says so, on every screen (not while offline); a screen may also show its own retry state.
  // Loaded data is kept 24 h and is fresh for a minute (queryDefaults, lib/offline-cache.ts). The other defaults
  // stay TanStack's on purpose: data older than that reloads when the tab comes back, and saves wait for signal
  // instead of failing (the field's queued saves rely on it; check-in and check-out set their own networkMode).
  const [queryClient] = useState(() => {
    // A save marks the other screens stale so the next one opened reloads (markStaleAfterSave).
    const client: QueryClient = new QueryClient({
      defaultOptions: { queries: queryDefaults },
      mutationCache: new MutationCache({
        onSuccess: () => { void markStaleAfterSave(client) },
        onError: (e) => { if (isStaleDeployError(e)) showUpdated() },
      }),
      queryCache: new QueryCache({
        onError: (e, query) => {
          if (query.meta?.quiet) return   // the query shows its own quiet failure (the weather strip)
          if (typeof navigator !== 'undefined' && !navigator.onLine) return
          if (isStaleDeployError(e)) return showUpdated()
          toast.error(`Could not load data: ${e.message}`)
        },
      }),
    })
    return client
  })

  const viewing = !!viewAs
  useEffect(() => attachOfflineCache(queryClient, userId, { viewing }), [queryClient, userId, viewing])

  return (
    <QueryClientProvider client={queryClient}>
      <ViewAsProvider viewAs={viewAs} office={office}>
        <PermsProvider perms={perms}>
          <ViewAsBanner hidden={hidden} />
          {children}
        </PermsProvider>
      </ViewAsProvider>
      {/* office: above the phone/tablet bottom bar (--office-bar is 0 from 1024 px up) */}
      <Toaster {...(phoneBar
        ? { position: 'top-center' as const, offset: { top: BELOW_HEADER }, mobileOffset: { top: BELOW_HEADER } }
        : { offset: { bottom: 'calc(var(--office-bar, 0px) + 24px)' }, mobileOffset: { bottom: 'calc(var(--office-bar, 0px) + 16px)' } })} />
    </QueryClientProvider>
  )
}
