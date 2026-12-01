'use client'

// Crew-safe PWA installer + Camera / GPS / Notification permission controls for iPhone & Android.
import { Bell, Camera, CheckCircle2, Download, MapPin, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type PermState = 'granted' | 'denied' | 'prompt' | 'unsupported'

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // ignore SW registration failure in restricted environments
    })
  }, [])
  return null
}

export function MobilePermissionsCard({ compact = false }: { compact?: boolean }) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  })
  const [isIos] = useState(() => (typeof window !== 'undefined' ? /iPad|iPhone|iPod/.test(window.navigator.userAgent) : false))
  const [notif, setNotif] = useState<PermState>(() => {
    if (typeof window === 'undefined') return 'prompt'
    if (!('Notification' in window)) return 'unsupported'
    return Notification.permission === 'default' ? 'prompt' : (Notification.permission as PermState)
  })
  const [cam, setCam] = useState<PermState>(() =>
    typeof window !== 'undefined' && !navigator.mediaDevices?.getUserMedia ? 'unsupported' : 'prompt',
  )
  const [gps, setGps] = useState<PermState>(() =>
    typeof window !== 'undefined' && !navigator.geolocation ? 'unsupported' : 'prompt',
  )
  const [expanded, setExpanded] = useState(!compact)

  useEffect(() => {
    if (typeof window === 'undefined') return
    // Query browser Permissions API asynchronously (callback-only setState)
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'camera' as PermissionName }).then((r) => setCam(r.state as PermState)).catch(() => {})
      navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((r) => setGps(r.state as PermState)).catch(() => {})
    }

    const onPrompt = (e: Event) => {
      e.preventDefault()
      setInstallEvent(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setInstallEvent(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  async function requestNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast.error('Notifications are not supported in this browser (on iPhone, add LVE to Home Screen first).')
      return
    }
    try {
      const res = await Notification.requestPermission()
      setNotif(res === 'default' ? 'prompt' : (res as PermState))
      if (res === 'granted') toast.success('Notifications enabled')
      else toast.error('Notifications blocked — enable in phone Settings')
    } catch {
      toast.error('Couldn’t request notification permission')
    }
  }

  async function requestCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('Camera access is not available in this browser')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      stream.getTracks().forEach((t) => t.stop())
      setCam('granted')
      toast.success('Camera access enabled')
    } catch {
      setCam('denied')
      toast.error('Camera access denied — enable in browser/phone Settings')
    }
  }

  function requestGps() {
    if (!navigator.geolocation) {
      toast.error('GPS is not supported on this device')
      return
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        setGps('granted')
        toast.success('GPS location enabled')
      },
      (err) => {
        setGps(err.code === 1 ? 'denied' : 'prompt')
        toast.error(err.code === 1 ? 'GPS denied — enable Location in phone Settings' : 'Could not get GPS lock')
      },
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  async function handleInstall() {
    if (!installEvent) return
    await installEvent.prompt()
    const choice = await installEvent.userChoice
    if (choice.outcome === 'accepted') {
      setInstalled(true)
      setInstallEvent(null)
      toast.success('LVE installed on your home screen')
    }
  }

  const allGranted = notif === 'granted' && cam === 'granted' && gps === 'granted'

  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-muted/15 p-3 text-base" aria-label="App install and permissions">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex min-h-11 items-center justify-between gap-2 text-left"
      >
        <span className="inline-flex items-center gap-2 font-semibold">
          <Smartphone className="h-4 w-4 text-primary" />
          Mobile App &amp; Permissions
        </span>
        {allGranted && installed ? (
          <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-900">Ready</Badge>
        ) : (
          <span className="text-base text-muted-foreground">{expanded ? 'Hide' : 'Setup'}</span>
        )}
      </button>

      {expanded && (
        <div className="flex flex-col gap-2.5 pt-1">
          {!installed && (
            <div className="rounded-md border bg-background p-2.5 text-base">
              {installEvent ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Install <strong>LVE</strong> on your home screen for full-screen &amp; offline access.</span>
                  <Button className="h-11" onClick={handleInstall}>
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Install App
                  </Button>
                </div>
              ) : isIos ? (
                <span>
                  <strong>Install on iPhone:</strong> Tap the Safari <strong>Share</strong> button, then tap{' '}
                  <strong>Add to Home Screen</strong>. (Notifications on iPhone require opening LVE from the Home Screen.)
                </span>
              ) : (
                <span>
                  <strong>Install as App:</strong> Open your browser menu (⋮) and tap <strong>Install app</strong> or{' '}
                  <strong>Add to Home Screen</strong>.
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button
              type="button"
              variant={notif === 'granted' ? 'secondary' : 'outline'}
              className="h-11 justify-start gap-2 text-base"
              onClick={requestNotifications}
            >
              {notif === 'granted' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Bell className="h-4 w-4" />}
              <span className="truncate">Notifications: {notif === 'granted' ? 'On' : notif === 'denied' ? 'Blocked' : 'Allow'}</span>
            </Button>

            <Button
              type="button"
              variant={cam === 'granted' ? 'secondary' : 'outline'}
              className="h-11 justify-start gap-2 text-base"
              onClick={requestCamera}
            >
              {cam === 'granted' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Camera className="h-4 w-4" />}
              <span className="truncate">Camera: {cam === 'granted' ? 'On' : cam === 'denied' ? 'Blocked' : 'Allow'}</span>
            </Button>

            <Button
              type="button"
              variant={gps === 'granted' ? 'secondary' : 'outline'}
              className="h-11 justify-start gap-2 text-base"
              onClick={requestGps}
            >
              {gps === 'granted' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <MapPin className="h-4 w-4" />}
              <span className="truncate">GPS: {gps === 'granted' ? 'On' : gps === 'denied' ? 'Blocked' : 'Allow'}</span>
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
