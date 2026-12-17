import { createClient } from '@/lib/supabase/client'

// Crew-safe browser helpers for Web Push. A browser subscription belongs to one user's row; on a shared device these
// keep the two in step so a signed-out (or switched) user's notices stop arriving.
async function current() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return null
  // getRegistration, not .ready: .ready never settles when no worker is registered
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

// Before sign-out: delete this user's row and unsubscribe the browser. Never throws; gives up after 3 s so sign-out can't hang.
export async function dropPushSubscription(): Promise<void> {
  const run = async () => {
    const sub = await current()
    if (!sub) return
    await createClient().from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
  await Promise.race([run().catch(() => {}), new Promise((r) => setTimeout(r, 3000))])
}

// True when this browser is subscribed AND the signed-in user owns that subscription's row. A subscription left by
// someone else is unsubscribed here (the push service then answers 410 and the sender drops the old owner's row).
export async function pushIsOn(): Promise<boolean> {
  const sub = await current()
  if (!sub || Notification.permission !== 'granted') return false
  const { data, error } = await createClient().from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint).maybeSingle()
  if (error) return false
  if (!data) {
    await sub.unsubscribe()
    return false
  }
  return true
}
