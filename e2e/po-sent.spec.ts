import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Mark ordered (BOM lines bought without a PO) and PO sent (a QuickBooks PO, how it's coming), spec 2026-12-06.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const ids = { customer: crypto.randomUUID(), site: crypto.randomUUID(), marks: '', sent: '' }

async function office(): Promise<Db> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const reason = (p: Page) => p.getByRole('group', { name: 'Next step' }).getByTestId('next-reason')
const poSection = (p: Page) => p.locator('section[aria-label="Vendor POs & Material Fulfillment"]')
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}
// Every visible control under the roots is 44px tall (a checkbox counts by its label's hit area).
const shortControls = (p: Page, roots: string) => p.evaluate((roots) => [...document.querySelectorAll(roots)]
  .flatMap((r) => [...r.querySelectorAll('button, input, select, label:has([role=checkbox])')])
  .filter((el) => !el.matches('[role=checkbox], [aria-hidden=true], input[type=checkbox], input[type=hidden]'))
  .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 43.5 })
  .map((el) => `${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)} (${el.getBoundingClientRect().height}px)`), roots)

test.beforeAll(async () => {
  const db = await office()
  const people = ok(await db.from('profiles').select('id, full_name').in('full_name', ['Dev Tech', 'Dev Supervisor']))
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Pat Ruiz', company_name: 'Tempe Library' }).select())
  ok(await db.from('properties').insert({ id: ids.site, customer_id: ids.customer, street1: '3500 S Rural Rd', city: 'Tempe' }).select())
  for (const [k, title] of [['marks', 'Library cameras'], ['sent', 'Library card readers']] as const) {
    // Right after another spec's db reset, PostgREST may not list the functions yet (PGRST202): retry a few seconds.
    let made = await db.rpc('create_job_from_site', { p_customer_id: ids.customer, p_property_id: ids.site, p_title: title, p_details: '' })
    for (let n = 0; made.error?.code === 'PGRST202' && n < 20; n++) {
      await new Promise((r) => setTimeout(r, 1000))
      made = await db.rpc('create_job_from_site', { p_customer_id: ids.customer, p_property_id: ids.site, p_title: title, p_details: '' })
    }
    ids[k] = ok(made)
    const task = ok(await db.from('tasks').insert({ job_id: ids[k], title: 'Rough in', sort_order: 10 }).select('id').single())
    ok(await db.from('task_assignees').insert(people.map((p) => ({ task_id: task.id, job_id: ids[k], user_id: p.id }))).select())
  }
  ok(await db.from('job_materials').insert([
    { job_id: ids.marks, description: 'Dome camera', unit: 'ea', quantity: 2, sort_order: 1 },
    { job_id: ids.marks, description: 'Back box', unit: 'ea', quantity: 2, sort_order: 2 },
    { job_id: ids.sent, description: 'Card reader', unit: 'ea', quantity: 3, sort_order: 1 },
  ]).select())
})

test('Mark ordered covers a line, Undo brings it back, and a marked job orders nothing twice', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.marks}?tab=materials`)
  await expect(reason(page)).toHaveText('2 items not ordered.')

  await page.getByRole('checkbox', { name: 'Select Dome camera' }).click()
  const bar = page.getByRole('group', { name: 'Mark ordered' })
  await expect(bar).toContainText('1 selected')
  await bar.getByLabel('Order note (optional)').fill('Graybar counter')
  await bar.getByRole('button', { name: 'Mark ordered' }).click()
  await expect(page.getByText('Marked 1 ordered').first()).toBeVisible()
  await expect(page.getByRole('row', { name: /Dome camera/ })).toContainText('Ordered ·')
  await expect(reason(page)).toHaveText('1 item not ordered.')

  await page.getByRole('button', { name: 'Undo ordered for Dome camera' }).click()
  await expect(page.getByText('Ordered mark removed').first()).toBeVisible()
  await expect(reason(page)).toHaveText('2 items not ordered.')

  await page.getByRole('checkbox', { name: 'Select Dome camera' }).click()
  await page.getByRole('checkbox', { name: 'Select Back box' }).click()
  await bar.getByRole('button', { name: 'Mark ordered' }).click()
  await expect(page.getByText('Marked 2 ordered').first()).toBeVisible()
  await expect(page.getByRole('group', { name: 'Next step' })).not.toContainText('not ordered')
  await poSection(page).getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(page.getByText('Nothing new to order').first()).toBeVisible()
})

test('PO sent records the QuickBooks PO and pickup, and editing never moves the status back', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.sent}?tab=materials`)
  const section = poSection(page)
  await section.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(section).toContainText('Card reader')

  // On a draft PO: no checkbox, so it can't be marked ordered and still be bought on the PO
  await expect(page.getByRole('row', { name: /Card reader/ }).filter({ hasText: 'Draft PO · Unassigned Vendor' })).toHaveCount(1)
  await expect(page.getByRole('checkbox', { name: 'Select Card reader' })).toHaveCount(0)

  // The Sent step goes through the PO sent form (QuickBooks PO # required), never straight to PO Issued
  await section.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Sent', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'PO sent' })).toBeVisible()
  await expect(section).toContainText('Waiting for PO')
  await dialog.getByLabel('QuickBooks PO #').fill('QB-10482')
  await dialog.getByRole('button', { name: 'Pickup', exact: true }).click()
  await dialog.getByLabel('Pickup location').fill('Anixter Tempe')
  await dialog.getByLabel('Ready', { exact: true }).fill('2026-12-08T07:00')
  await dialog.getByLabel('Pickup or order #').fill('88123')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('PO QB-10482 sent').first()).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(section).toContainText('PO QB-10482 sent')
  await expect(section).toContainText('Pickup at Anixter Tempe, ready Tue Dec 8 7:00 AM, order #88123')
  await expect(section).toContainText('PO Issued')

  const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_orders'))
  await section.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Ready for pickup' }).click()
  await patched
  await expect(section).toContainText('Ready for Pickup')
  await expect(section.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Ready for pickup' })).toHaveAttribute('aria-pressed', 'true')
  await section.getByRole('button', { name: 'Edit sent details' }).click()
  await expect(dialog.getByLabel('Pickup location')).toHaveValue('Anixter Tempe')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(section).toContainText('Ready for Pickup')
  await expect(section).not.toContainText('PO Issued')
})

test('the crew sees how it is coming, with no price', async ({ browser }) => {
  for (const [signInAs, path] of [[signInTech, `/my/jobs/${ids.sent}`], [signInSupervisor, `/field/jobs/${ids.sent}`]] as const) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await page.goto('/login')
    await signInAs(page)
    await page.goto(path)
    await expect(page.getByText('Pickup at Anixter Tempe').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'PO sent' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Mark ordered' })).toHaveCount(0)
    expect(await page.locator('main').innerText(), path).not.toContain('$')
    await ctx.close()
  }
})

test('44px controls and no sideways scroll at 375, 768 and 1440x960', async ({ browser }) => {
  test.setTimeout(150_000)
  for (const [width, height] of [[375, 812], [768, 1024], [1440, 960]] as const) {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true })
    const page = await ctx.newPage()
    await page.goto('/login')
    await signIn(page)
    await page.goto(`/jobs/${ids.marks}?tab=materials`)
    await page.getByRole('button', { name: 'Undo ordered for Back box' }).click()
    await expect(page.getByText('Ordered mark removed').first()).toBeVisible()
    await page.getByRole('checkbox', { name: 'Select Back box' }).click()
    await expect(page.getByRole('group', { name: 'Mark ordered' })).toBeVisible()
    await noSideScroll(page, `materials ${width}`)
    expect(await shortControls(page, '[role=group][aria-label="Mark ordered"], main table'), `materials ${width}`).toEqual([])
    // put the mark back for the next size
    await page.getByRole('group', { name: 'Mark ordered' }).getByRole('button', { name: 'Mark ordered' }).click()
    await expect(page.getByText('Marked 1 ordered').first()).toBeVisible()

    await page.goto(`/jobs/${ids.sent}?tab=materials`)
    await expect(poSection(page)).toContainText('Card reader')
    await noSideScroll(page, `PO card ${width}`)
    expect(await shortControls(page, 'section[aria-label="Vendor POs & Material Fulfillment"] .bg-card'), `PO card ${width}`).toEqual([])
    await poSection(page).getByRole('button', { name: 'Edit sent details' }).click()
    await page.waitForTimeout(200)   // the dialog animates in
    await noSideScroll(page, `dialog ${width}`)
    expect(await shortControls(page, '[role=dialog]'), `dialog ${width}`).toEqual([])
    if (width === 375) {
      expect(await page.evaluate(() => [...document.querySelectorAll('[role=dialog] input:not([type=hidden])')]
        .map((i) => parseFloat(getComputedStyle(i).fontSize)).filter((s) => s < 16)), 'dialog inputs at 16px').toEqual([])
    }
    await ctx.close()
  }
})

test('viewing as a tech, no Mark ordered or PO sent control', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await page.getByLabel('View as').selectOption({ label: 'Dev Tech' })
  await expect(page).toHaveURL(/\/my$/)
  await page.goto(`/my/jobs/${ids.sent}`)
  await expect(page.getByText('Pickup at Anixter Tempe').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /PO sent|Edit sent details|Mark ordered|^Undo/ })).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /^Select / })).toHaveCount(0)
})
