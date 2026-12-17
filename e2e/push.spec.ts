import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

const admin = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } })
const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`

test.beforeEach(async ({ context, page }) => {
  await context.grantPermissions(['notifications'])
  // Headless Chromium can't reach a real push service, so subscribe/getSubscription are stubbed with a fake subscription.
  // The fake subscription is kept in localStorage so it survives reloads like a real browser subscription.
  await page.addInitScript((ep) => {
    const fake = () => ({ endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: 'p256dh-test', auth: 'auth-test' } }), unsubscribe: async () => { localStorage.removeItem('fakeSub'); return true } }) as unknown as PushSubscription
    // Headless Chromium keeps reporting 'denied' even after grantPermissions, so the permission is faked as well.
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    PushManager.prototype.subscribe = async () => { localStorage.setItem('fakeSub', '1'); return fake() }
    PushManager.prototype.getSubscription = async () => (localStorage.getItem('fakeSub') ? fake() : null)
  }, endpoint)
  await page.goto('/login')
  await signIn(page)
})

test('the bell toggle saves and removes this device', async ({ page }) => {
  await openBell(page)
  const toggle = toggleOf(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await rows()).toHaveLength(1)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await rows()).toHaveLength(0)
})

const rows = async () => (await admin().from('push_subscriptions').select('endpoint').eq('endpoint', endpoint)).data ?? []
const toggleOf = (page: Page) => page.getByRole('switch', { name: 'Push notifications on this device' })
const openBell = (page: Page) => page.getByRole('button', { name: /notification/i }).first().click()

test("signing out drops this device's subscription and row", async ({ page }) => {
  await openBell(page)
  await toggleOf(page).click()
  await expect(toggleOf(page)).toHaveAttribute('aria-checked', 'true')
  expect(await rows()).toHaveLength(1)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(page).toHaveURL(/\/login/)
  expect(await rows()).toHaveLength(0)
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()))).toBeNull()
})

test('a subscription the signed-in user does not own shows Off and is dropped', async ({ page }) => {
  await openBell(page)
  await toggleOf(page).click()
  await expect(toggleOf(page)).toHaveAttribute('aria-checked', 'true')
  await admin().from('push_subscriptions').delete().eq('endpoint', endpoint) // as if another login's row were gone
  await page.reload()
  await openBell(page)
  await expect(toggleOf(page)).toHaveAttribute('aria-checked', 'false')
  expect(await page.evaluate(() => localStorage.getItem('fakeSub'))).toBeNull()
})

test('the service worker shows a pushed notice', async ({ page, context }) => {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  await page.evaluate(() => navigator.serviceWorker.ready)
  // Headless Chromium refuses showNotification inside the worker even with the permission granted, so the call is
  // recorded instead of shown; what is under test is the handler turning the push payload into that call.
  const shown = await worker.evaluate(async () => {
    const sw = self as unknown as { registration: { showNotification(t: string, o: object): Promise<void> }; dispatchEvent(e: Event): void; PushEvent: new (t: string, i: object) => Event }
    const calls: unknown[][] = []
    sw.registration.showNotification = async (t, o) => { calls.push([t, o]) }
    sw.dispatchEvent(new sw.PushEvent('push', { data: JSON.stringify({ title: 'LVE', body: 'Test body', url: '/my' }) }))
    sw.dispatchEvent(new sw.PushEvent('push', {}))
    await new Promise((r) => setTimeout(r, 200))
    return calls
  })
  expect(shown).toMatchObject([['LVE', { body: 'Test body', data: { url: '/my' } }], ['LVE', { data: { url: '/' } }]])
})

test('tapping a notification focuses the open tab and goes to its link, else opens a window', async ({ page, context }) => {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  await page.evaluate(() => navigator.serviceWorker.ready)
  // self.clients is replaced with a recorder; the click event is a plain Event carrying a fake notification.
  const log = await worker.evaluate(async () => {
    const sw = self as unknown as { dispatchEvent(e: Event): void; location: Location }
    const out: string[] = []
    const click = async (navigateFails: boolean | null) => {
      const win = { url: `${sw.location.origin}/field`, focus: async () => { out.push('focus') }, navigate: async (u: string) => { if (navigateFails) throw new Error('no'); out.push(`navigate ${u}`) } }
      Object.defineProperty(self, 'clients', { configurable: true, value: { matchAll: async () => (navigateFails === null ? [] : [win]), openWindow: async (u: string) => { out.push(`open ${u}`) } } })
      const done: Promise<unknown>[] = []
      const e = Object.assign(new Event('notificationclick'), { notification: { close: () => out.push('close'), data: { url: '/my/walks/W' } }, waitUntil: (p: Promise<unknown>) => done.push(p) })
      sw.dispatchEvent(e)
      await Promise.all(done)
    }
    await click(false)
    await click(true)
    await click(null)
    return out
  })
  expect(log).toEqual(['close', 'focus', 'navigate /my/walks/W', 'close', 'focus', 'open /my/walks/W', 'close', 'open /my/walks/W'])
})

test('the bell popover fits phones and the Surface', async ({ browser }) => {
  for (const [width, height] of [[375, 812], [390, 844], [768, 1024], [1440, 960]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true })
    const page = await ctx.newPage()
    await page.goto('/login')
    await signIn(page)
    await openBell(page)
    // Polled: the popover scales in, so the box is smaller for the first moments.
    const sw = toggleOf(page)
    await expect.poll(async () => (await sw.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await ctx.close()
  }
})
