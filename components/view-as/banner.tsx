'use client'

import { Eye } from 'lucide-react'
import { useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useViewAs } from '@/components/view-as/context'
import { clearOfflineCache } from '@/lib/offline-cache'
import { setViewAs } from '@/lib/view-as-actions'

// Clears what this page holds of someone else: the phone's saved data, and (a full load) everything in memory.
export function leaveTo(to: string) {
  clearOfflineCache()
  window.location.assign(to)
}

/** While viewing as someone: who, that it is read only, and the way out. */
export function ViewAsBanner() {
  const viewAs = useViewAs()
  const [pending, start] = useTransition()
  if (!viewAs) return null
  return (
    <div role="status" className="flex min-h-11 items-center gap-2 bg-amber-100 px-3 py-1 text-base text-amber-950">
      <Eye className="size-5 shrink-0" aria-hidden />
      <span className="flex-1 font-medium">Viewing as {viewAs.name} — read only</span>
      <Button variant="outline" className="h-11 shrink-0 bg-background" disabled={pending} onClick={() => start(async () => {
        const r = await setViewAs(null)
        if (!r.ok) { toast.error(r.message); return }
        leaveTo(r.to)
      })}>
        Exit
      </Button>
    </div>
  )
}
