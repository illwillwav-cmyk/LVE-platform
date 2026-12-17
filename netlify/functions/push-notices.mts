// Device push (docs/superpowers/specs/2026-12-16-lve-device-push-design.md): every minute, sends new bell notices to opted-in devices.
// Sends nothing until all three VAPID variables are set in Netlify.
import { sendNotification, setVapidDetails } from 'web-push'
import { runPush } from '../../lib/push-server'
import { createAdminClient } from '../../lib/supabase/admin'

export default async function handler() {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY, subject = process.env.VAPID_SUBJECT
  if (!pub || !priv || !subject) return new Response('push not set up', { status: 200 })
  setVapidDetails(subject, pub, priv)
  const result = await runPush(createAdminClient(), (sub, payload) =>
    sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 3600, timeout: 10_000, urgency: 'high' }), new Date())
  console.log('push notices', result)
  return new Response(JSON.stringify(result), { status: 200 })
}

export const config = { schedule: '* * * * *' }
