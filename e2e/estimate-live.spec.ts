import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { newEstimate, signIn } from './helpers'

// Live estimates (design 2026-12-02): two office people in one estimate see each other's saves and who is editing what;
// a tech's Realtime connection gets no estimate change.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

// A second office person, made for this run only; the password never leaves the test.
const second = { email: `live-b-${Date.now()}@example.test`, password: crypto.randomUUID() }
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { autoRefreshToken: false, persistSession: false } })

test.beforeAll(async () => {
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data, error } = await admin.auth.admin.createUser({ email: second.email, password: second.password, email_confirm: true })
  if (error) throw error
  expect((await admin.from('profiles').upsert({ id: data.user.id, full_name: 'Sam Bishop', role: 'office' })).error).toBeNull()
})

// Signed in as someone, listening for every insert and update of estimate lines (no filter: RLS alone decides).
async function listen(email: string, password: string) {
  const db: SupabaseClient = anon()
  const { error } = await db.auth.signInWithPassword({ email, password })
  if (error) throw error
  await db.realtime.setAuth()
  const seen: Record<string, unknown>[] = []
  await new Promise<void>((ok, fail) => {
    db.channel(`lines-${email}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'estimate_lines' }, (p) => seen.push(p.new))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'estimate_lines' }, (p) => seen.push(p.new))
      .subscribe((s) => (s === 'SUBSCRIBED' ? ok() : s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? fail(new Error(s)) : undefined))
  })
  return { db, seen }
}

const noReload = (page: Page) => page.evaluate(() => ((window as unknown as { __noReload?: boolean }).__noReload = true))
const stillNoReload = (page: Page) => page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)

test('two estimators see each other live; a tech gets nothing', async ({ page: a, browser }) => {
  // A: a new estimate with 12 domes
  await a.goto('/login')
  await signIn(a)
  await newEstimate(a, 'Live collab')
  await a.getByPlaceholder(/Add item, assembly/).fill('dome')
  await a.keyboard.press('Enter')
  const rowA = a.getByRole('row', { name: /Dome camera/ })
  await expect(rowA.locator('.ag-cell-focus')).toBeVisible()
  await a.keyboard.type('12')
  await a.keyboard.press('Enter')
  await expect(rowA.getByRole('gridcell', { name: '$4,588.32' })).toBeVisible()

  // B: the second estimator opens the same estimate
  const ctxB = await browser.newContext()
  const b = await ctxB.newPage()
  await b.goto('/login')
  await b.getByLabel('Email').fill(second.email)
  await b.getByLabel('Password').fill(second.password)
  await b.getByRole('button', { name: 'Sign in' }).click()
  await expect(b).toHaveURL(/\/$/)
  await b.goto(a.url())
  const rowB = b.getByRole('row', { name: /Dome camera/ })
  await expect(rowB.getByRole('gridcell', { name: '$4,588.32' })).toBeVisible()
  await noReload(b)

  // Who's here, both ways, with initials
  await expect(a.getByRole('status', { name: "Who's here" })).toContainText('Sam is also here')
  const hereB = b.getByRole('status', { name: "Who's here" })
  await expect(hereB).toContainText('Office is also here')
  await expect(hereB.locator('[title="Office Admin"]')).toHaveText('OA')

  // A Realtime listener as the tech and one as the office, before the edit
  const tech = await listen(process.env.SEED_TECH_EMAIL!, process.env.SEED_TECH_PASSWORD!)
  const office = await listen(second.email, second.password)

  // A starts typing in the Qty cell: B sees the row edged in A's colour with A's name
  await rowA.locator('[col-id="quantity"]').click()
  await a.keyboard.type('1')
  await expect(a.locator('.ag-cell-inline-editing')).toHaveCount(1)
  const descB = rowB.locator('[col-id="description"]')
  await expect(descB).toContainText('Office')
  await expect(descB).toHaveCSS('box-shadow', /inset/)

  // A finishes 10: B sees the new quantity and line sell without a reload, and the edge goes
  await a.keyboard.type('0')
  await a.keyboard.press('Enter')
  await expect(rowB.getByRole('gridcell', { name: '$3,823.60' })).toBeVisible({ timeout: 5_000 })
  await expect(rowB.locator('[col-id="quantity"]')).toContainText('10')
  await expect(descB).toHaveCSS('box-shadow', 'none')
  expect(await stillNoReload(b)).toBe(true)
  // A's own screen did not flicker back: it stays at 10
  await expect(rowA.getByRole('gridcell', { name: '$3,823.60' })).toBeVisible()

  // The office listener heard the change; the tech's, on the same server at the same time, heard nothing
  await expect.poll(() => office.seen.some((r) => r.quantity === 10)).toBe(true)
  await a.waitForTimeout(1_000)
  expect(tech.seen).toEqual([])

  // B is typing in the row when A changes it again: B's typing stays, and the change lands once B is done
  await rowB.locator('[col-id="unit"]').click()
  await b.keyboard.type('bo')
  await expect(b.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await rowA.locator('[col-id="quantity"]').click()
  await a.keyboard.type('8')
  await a.keyboard.press('Enter')
  await expect.poll(() => office.seen.some((r) => r.quantity === 8)).toBe(true)
  await b.waitForTimeout(500)
  await expect(b.locator('.ag-cell-inline-editing input')).toHaveValue('bo')
  await expect(rowB.locator('[col-id="quantity"]')).toContainText('10')
  await b.keyboard.press('Escape')
  await expect(rowB.locator('[col-id="quantity"]')).toContainText('8')
  await expect(rowB.getByRole('status')).toHaveText('Updated by Office')
  expect(tech.seen).toEqual([])

  // 375 px: B's header still says who's here, inside the screen
  await b.setViewportSize({ width: 375, height: 800 })
  await expect(hereB).toBeVisible()
  const box = (await hereB.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(375)

  // A closes the tab: B's list empties
  await a.close()
  await expect(hereB).toHaveCount(0, { timeout: 10_000 })

  await tech.db.removeAllChannels()
  await office.db.removeAllChannels()
  await ctxB.close()
})
