'use client'

import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { pushIsOn } from '@/lib/push-client'
import { createClient } from '@/lib/supabase/client'

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''

function keyBytes(b64url: string) {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

type Mode = 'hidden' | 'needs-install' | 'off' | 'on'

// Crew-safe: per-device Web Push switch. Hidden without the public key or Push support; iPhone/iPad Safari outside the
// Home Screen has no PushManager, so it shows a disabled switch with the install hint instead.
export function PushToggle() {
  const [mode, setMode] = useState<Mode | null>(null)
  const [busy, setBusy] = useState(false)
  const hintId = useId()

  useEffect(() => {
    let alive = true
    async function init() {
      if (!KEY) return 'hidden'
      if (!('serviceWorker' in navigator)) return 'hidden'
      if (!('PushManager' in window)) {
        return /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'needs-install' : 'hidden'
      }
      return (await pushIsOn()) ? 'on' : 'off'
    }
    init().then((m) => alive && setMode(m), () => alive && setMode('hidden'))
    return () => { alive = false }
  }, [])

  async function turnOn() {
    if ((await Notification.requestPermission()) !== 'granted') {
      toast.error('Notifications are blocked — allow them in this device’s settings')
      return
    }
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) })
    const { endpoint, keys } = sub.toJSON()
    const { error } = await createClient().rpc('save_push_subscription', { p_endpoint: endpoint ?? '', p_p256dh: keys?.p256dh ?? '', p_auth: keys?.auth ?? '' })
    if (error) {
      await sub.unsubscribe()
      throw error
    }
    setMode('on')
  }

  async function turnOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
    if (sub) {
      const { error } = await createClient().from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      if (error) throw error
      await sub.unsubscribe()
    }
    setMode('off')
  }

  async function toggle() {
    setBusy(true)
    try {
      await (mode === 'on' ? turnOff() : turnOn())
    } catch (e) {
      console.error(e)
      toast.error('Couldn’t change notifications on this device. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!mode || mode === 'hidden') return null
  const disabled = mode === 'needs-install' || busy
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={mode === 'on'}
        aria-label="Push notifications on this device"
        aria-describedby={mode === 'needs-install' ? hintId : undefined}
        disabled={disabled}
        onClick={toggle}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md px-2 text-left text-base hover:bg-muted disabled:opacity-60"
      >
        <span>Push notifications on this device</span>
        <span className={`rounded-full px-2 py-0.5 text-sm ${mode === 'on' ? 'bg-primary text-primary-foreground' : 'bg-muted text-ink-muted'}`}>{mode === 'on' ? 'On' : 'Off'}</span>
      </button>
      {mode === 'needs-install' && <p id={hintId} className="px-2 text-ink-muted">Add LVE to your Home Screen to get notifications on this iPhone</p>}
    </div>
  )
}
