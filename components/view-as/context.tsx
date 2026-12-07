'use client'

import { createContext, useContext, useEffect } from 'react'
import { toast } from 'sonner'
import { setReadOnlyAs } from '@/lib/supabase/client'
import { readOnlyMessage } from '@/lib/supabase/read-only'
import type { ViewAs } from '@/lib/view-as'

const ViewAsContext = createContext<ViewAs | null>(null)
const OfficeContext = createContext(false)

/** Who an office user is viewing as (set by the layout from the cookie, checked on the server), or null. */
export const useViewAs = () => useContext(ViewAsContext)

/** Whether write controls must be off: the office user is viewing as `name`. */
export function useReadOnly(): { readOnly: boolean; name?: string } {
  const viewAs = useViewAs()
  return viewAs ? { readOnly: true, name: viewAs.name } : { readOnly: false }
}

/** The field layout's call: an office user in field mode, not viewing as anyone (sees office extras like the Office detail). */
export const useFieldOffice = () => useContext(OfficeContext)

export function ViewAsProvider({ viewAs, office = false, children }: { viewAs: ViewAs | null; office?: boolean; children: React.ReactNode }) {
  // During render, before any child creates a client: every browser client below is read only while viewing.
  setReadOnlyAs(viewAs?.name ?? null)
  const message = viewAs ? readOnlyMessage(viewAs.name) : null
  // A write that slips past a disabled control throws; say why, whatever screen it came from.
  useEffect(() => {
    if (!message) return
    const say = (e: unknown) => {
      if (e instanceof Error && e.message === message) toast.error(message, { id: 'read-only' })
    }
    const onError = (e: ErrorEvent) => say(e.error)
    const onRejection = (e: PromiseRejectionEvent) => say(e.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [message])
  return (
    <ViewAsContext.Provider value={viewAs}>
      <OfficeContext.Provider value={office}>{children}</OfficeContext.Provider>
    </ViewAsContext.Provider>
  )
}
