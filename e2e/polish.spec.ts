import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { newEstimate, signIn, signInSupervisor } from './helpers'

test.describe.configure({ mode: 'serial' })

const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

async function asUser(email: string, password: string) {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await db.auth.signInWithPassword({ email, password })
  if (error) throw error
  return { db, userId: data.user.id }
}

const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
})

let jobUrl = ''
let jobId = ''

test.beforeAll(async () => {
  const db = admin()
  // Seed 105 customers in one insert for the Show more scenario.
  // Named ZZ-Bulk-001 .. ZZ-Bulk-105 so they sort after the seeded customer(s).
  const bulk = Array.from({ length: 105 }, (_, i) => ({
    name: `ZZ-Bulk-${String(i + 1).padStart(3, '0')}`,
    company_name: `Bulk Co ${i + 1}`,
  }))
  const { error } = await db.from('customers').insert(bulk)
  if (error) throw error
})

test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

test('1. Setup list ticks as items are completed, hides with Not needed, and syncs with Office Home', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)

  // Accept an estimate into a new job
  await newEstimate(page, 'Polish Setup Job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(/Accepted\. Job J-\d+ created\./)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: /^J-\d+$/ }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  jobUrl = page.url()
  jobId = jobUrl.split('/').pop()!

  // Overview shows "Get this job ready" and "Ready n of 8"
  const card = page.getByRole('region', { name: 'Get this job ready' })
  await expect(card).toBeVisible()
  const countText = await card.getByText(/^Ready \d of 8$/).textContent()
  expect(countText).toMatch(/^Ready [0-7] of 8$/)
  const ready0 = Number(countText!.split(' ')[1])

  // Office Home shows Set up job with that count
  await page.goto('/')
  await expect(page.getByText('Set up job')).toBeVisible()
  await expect(page.getByText(countText!)).toBeVisible()
  await page.getByRole('link', { name: 'Finish setup' }).first().click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}$`))

  // Fill in site contact: the line ticks
  await page.getByLabel('Site contact').fill('Alex 480-555-0199')
  await page.getByLabel('Site contact').blur()
  await expect(card.getByText('Alex 480-555-0199')).toBeVisible()
  await expect(card.getByText(`Ready ${ready0 + 1} of 8`)).toBeVisible()

  // Rename the General task (and assign Dev Tech for later scenarios)
  await page.goto(`${jobUrl}?tab=tasks`)
  const generalRow = page.getByRole('listitem').filter({ hasText: 'General' })
  await generalRow.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await page.keyboard.press('Escape')
  await generalRow.getByRole('button', { name: 'Open' }).click()
  const titleInput = page.getByRole('dialog').getByLabel('Title')
  await titleInput.fill('Camera rough-in')
  await titleInput.blur()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listitem').filter({ hasText: 'Camera rough-in' })).toBeVisible()

  // Upload a print on Files (wait for the saved link, not just the optimistic uploading row)
  await page.goto(`${jobUrl}?tab=files`)
  await page.locator('input[type="file"]').first().setInputFiles(png('floorplan.png'))
  await expect(page.getByRole('link', { name: 'floorplan.png' })).toBeVisible()

  // Back to Overview: Tasks, Crew, Prints, and Site contact are ticked
  await page.goto(jobUrl)
  await expect(card.getByText('1 task ready')).toBeVisible()
  await expect(card.getByText('1 print uploaded')).toBeVisible()
  await expect(card.getByText(/No one is assigned yet/)).toHaveCount(0)   // Crew ticked by assigning Dev Tech
  await expect(card.getByText(/still called "General"/)).toHaveCount(0)   // Tasks ticked by the rename itself
  await expect(card.getByText(`Ready ${ready0 + 4} of 8`)).toBeVisible()

  // Press "Not needed for this job" on every remaining line
  const notNeeded = card.getByRole('button', { name: 'Not needed for this job' })
  for (let left = await notNeeded.count(); left > 0; left--) {
    await notNeeded.first().click()
    if (left > 1) await expect(notNeeded).toHaveCount(left - 1)
  }
  await expect(card).toHaveCount(0)

  // Office Home no longer shows the Set up job row
  await page.goto('/')
  await expect(page.getByText('Set up job')).toHaveCount(0)
})

test('2. Catalog Home row appears for unconfirmed item on draft estimate and clears after confirming', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)

  // Create a new unconfirmed item
  await page.goto('/library/items')
  await page.getByRole('button', { name: 'New item' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Polish Unconfirmed Widget')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Polish Unconfirmed Widget/ })).toBeVisible()

  // Add it to a draft estimate
  await newEstimate(page, 'Polish Catalog Est')
  await page.getByPlaceholder(/Add item, assembly/).fill('Polish Unconfirmed Widget')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Polish Unconfirmed Widget/ }).locator('.ag-cell-focus')).toBeVisible()

  // Home shows Catalog row
  await page.goto('/')
  await expect(page.getByText('1 item on recent estimates needs a device type')).toBeVisible()

  // Review items opens Items with Unconfirmed filter on
  await page.getByRole('link', { name: 'Review items' }).click()
  await expect(page).toHaveURL(/\/library\/items\?filter=unconfirmed/)
  await expect(page.getByRole('row', { name: /Polish Unconfirmed Widget/ })).toBeVisible()

  // Confirm it: Home row disappears
  await page.getByRole('button', { name: 'Confirm shown' }).click()
  await expect(page.getByRole('row', { name: /Polish Unconfirmed Widget/ })).toHaveCount(0)
  await page.goto('/')
  await expect(page.getByText(/needs? a device type/)).toHaveCount(0)
})

test('3. Target margin sets material markup and hits exact margin with 10% overhead', async ({ page }) => {
  // Seed a material-only item (0 labour hours, $100 cost) so the estimate is material-only
  const db = admin()
  const { error } = await db.from('items').insert({
    name: 'Polish Material Only Box',
    unit_cost_cents: 10000,
    labour_hours_per_unit: 0,
    is_active: true,
    device_type_confirmed: true,
  })
  if (error) throw error

  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Polish Margin Est')
  await page.getByPlaceholder(/Add item, assembly/).fill('Polish Material Only Box')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Polish Material Only Box/ }).locator('.ag-cell-focus')).toBeVisible()

  // Open Settings, set Overhead 10% and Material margin 20%
  await page.getByRole('button', { name: 'Settings' }).click()
  const overhead = page.getByLabel('Overhead')
  await overhead.fill('10%')
  await overhead.blur()
  const margin = page.getByLabel('Material margin')
  await margin.fill('20%')
  await margin.blur()

  // Material markup reads 25.00% and totals bar Net margin reads 20.00%
  await expect(page.getByLabel('Material markup')).toHaveValue('25.00%')
  await expect(page.getByLabel('Estimate totals')).toContainText('Net margin 20.00%')
})

test('4. Show more caps Customers at 100 rows and search finds past the cap without pressing', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/customers')

  // Wait for table rows to draw; 105th bulk customer is past the first 100
  await expect(page.locator('tbody tr')).toHaveCount(100)
  await expect(page.getByRole('link', { name: 'ZZ-Bulk-105' })).toHaveCount(0)

  // Searching finds it immediately without pressing Show more
  await page.getByLabel('Search customers').fill('ZZ-Bulk-105')
  await expect(page.getByRole('link', { name: 'ZZ-Bulk-105' })).toBeVisible()

  // Clearing search resets to 100; pressing Show more reveals ZZ-Bulk-105
  await page.getByLabel('Search customers').fill('')
  await expect(page.locator('tbody tr')).toHaveCount(100)
  await page.getByRole('button', { name: /^Show \d+ more/ }).click()
  await expect(page.getByRole('link', { name: 'ZZ-Bulk-105' })).toBeVisible()
})

test('5. Supervisor 5-slot phone bar at 375px shows live Problems count, More drawer, and no horizontal scroll', async ({ browser }) => {
  // Seed one open problem on the active job as Dev Tech so Problems count is 1
  const { db } = await asUser(process.env.SEED_TECH_EMAIL!, process.env.SEED_TECH_PASSWORD!)
  const { error } = await db.from('roadblocks').insert({
    job_id: jobId,
    kind: 'problem',
    reason: 'Polish test open problem',
  })
  if (error) throw error

  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await ctx.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)

  const bar = sup.getByRole('navigation', { name: 'Field quick navigation' })
  for (const name of ['Today', 'Jobs', 'Plans']) await expect(bar.getByRole('link', { name })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Quick actions' })).toBeVisible()
  await expect(bar.getByRole('button', { name: /^Notifications/ })).toBeVisible()
  const more = sup.getByRole('navigation', { name: 'Supervisor navigation' }).getByRole('button', { name: 'More' })
  await expect(more).toBeVisible()
  await more.click()
  const menu = sup.getByRole('dialog', { name: 'Supervisor menu' })
  await expect(menu.getByRole('link', { name: 'Tasks' })).toBeVisible()
  await expect(menu.getByRole('link', { name: /Problems/ })).toBeVisible()
  await expect(menu.getByRole('link', { name: /Review/ })).toBeVisible()

  // Problems badge matches the count on the Problems page
  await expect(menu.getByLabel('1 open', { exact: true })).toBeVisible()
  await menu.getByRole('link', { name: /Problems/ }).click()
  await expect(sup).toHaveURL(/\/field\/roadblocks$/)
  await expect(sup.getByText('Polish test open problem')).toBeVisible()

  // No horizontal scroll
  const [content, width] = await sup.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content).toBeLessThanOrEqual(width)

  // More opens Supervisor menu with Schedule and Sign out
  await more.click()
  await expect(menu.getByRole('link', { name: 'Schedule' })).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Sign out' })).toBeVisible()

  await ctx.close()
})

test('6. Field log photo thumbnail uses /render/image/ while its link opens the full object URL', async ({ page }) => {
  // Seed a field log note + PNG photo on the job as Office Admin so we can inspect its Thumb img and link
  const { db, userId } = await asUser(process.env.SEED_OFFICE_EMAIL!, process.env.SEED_OFFICE_PASSWORD!)
  const noteId = crypto.randomUUID()
  const fileId = crypto.randomUUID()
  const storagePath = `${jobId}/reports/${userId}/${noteId}/${fileId}-thumb-test.png`

  const up = await db.storage.from('job-files').upload(storagePath, png('thumb-test.png').buffer, { contentType: 'image/png' })
  if (up.error) throw up.error
  const noteRes = await db.from('job_notes').insert({
    id: noteId,
    job_id: jobId,
    body: 'Photo note for thumbnail check',
  })
  if (noteRes.error) throw noteRes.error
  const fileRes = await db.from('job_files').insert({
    id: fileId,
    job_id: jobId,
    job_note_id: noteId,
    kind: 'photo',
    file_name: 'thumb-test.png',
    storage_path: storagePath,
    mime_type: 'image/png',
    size_bytes: png('thumb-test.png').buffer.length,
  })
  if (fileRes.error) throw fileRes.error

  await page.goto('/login')
  await signIn(page)
  await page.goto(`${jobUrl}?tab=field-log`)

  const img = page.getByRole('img', { name: 'Photo thumb-test.png' })
  await expect(img).toBeVisible()
  await expect(img).toHaveAttribute('src', /\/render\/image\//)
  const link = img.locator('..')
  await expect(link).toHaveAttribute('href', /\/object\/sign\//)
  const href = await link.getAttribute('href')
  expect(href).not.toContain('/render/image/')
})
