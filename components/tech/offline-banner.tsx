'use client'

// Crew-safe offline status banner: warns when cell signal drops and refreshes cached data when signal returns.
import { useQueryClient } from '@tanstack/react-query'
import { WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'

export function OfflineBanner() {
  const queryClient = useQueryClient()
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine)
    sync()
    const onOffline = () => setOffline(true)
    const onOnline = () => {
      setOffline(false)
      queryClient.invalidateQueries()
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [queryClient])

  if (!offline) return null

  return (
    <div
      role="status"
      className="mb-3 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-base text-amber-950"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
      <span>
        <strong>Offline</strong> — showing cached jobs and data. Changes will refresh automatically when service returns.
      </span>
    </div>
  )
}
