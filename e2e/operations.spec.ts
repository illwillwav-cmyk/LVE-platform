import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'

// Slice 1: the hand-offs. Walk → estimate, PO → stock, stock → job, visit status, search, and the ways in.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
})
const selectWith = (p: Page, firstOption: string) => p.locator('select').filter({ has: p.locator('option', { hasText: firstOption }) })

test('a job walk carries its customer, site and photos into the estimate', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto('/walks')
  await page.getByRole('button', { name: 'New Job Walk' }).click()
  await expect(async () => {
    await page.getByRole('option', { name: /Alex Sample/ }).click()
    await expect(page.getByLabel('Site', { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByPlaceholder(/Walk title/).fill('Lobby cameras walk')
  // who walks it is picked while setting the walk up, not after
  await page.getByRole('button', { name: 'Assigned to: nobody' }).click()
  await page.getByRole('checkbox', { name: 'Dev Tech' }).check()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Start Walk & Capture' }).click()
  await expect(page).toHaveURL(/\/walks\/[0-9a-f-]+$/)
  await expect(page.getByRole('button', { name: /^Assigned to: .*Dev Tech/ })).toBeVisible()
  const walkUrl = page.url()

  await page.locator('section[aria-label="Site photos"] input[type=file]').nth(1).setInputFiles(png('lobby.png'))
  await page.getByRole('dialog', { name: 'Mark up photo' }).getByRole('button', { name: 'Skip' }).click()   // no markup
  await expect(page.getByRole('heading', { name: 'Site Photos (1)' })).toBeVisible()
  await page.getByRole('button', { name: 'Convert to estimate' }).click()
  await expect(page.getByText("Estimate made. 1 photo added to the site's crew files.")).toBeVisible()

  await expect(page).toHaveURL(/\/estimates\//) // the convert opens the new estimate
  await expect(page.getByRole('link', { name: 'From job walk: Lobby cameras walk' })).toHaveAttribute('href', new URL(walkUrl).pathname)
  await expect(page.getByRole('main').getByRole('button', { name: /Alex Sample/ })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Site', exact: true }).click()
  await expect(page).toHaveURL(/\/sites\//)
  await page.getByRole('tab', { name: 'Files' }).click()
  await expect(page.getByText('lobby.png')).toBeVisible()

  // Search: the customers list finds the fixture customer by its email
  await page.goto('/customers')
  await page.getByRole('searchbox', { name: 'Search customers' }).fill('sample-dental')
  await expect(page.getByRole('link', { name: 'Alex Sample' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search customers' }).fill('nobody here')
  await expect(page.getByText('No customer matches.')).toBeVisible()
})

test('a PO receives into stock, a tech uses it on the job, and a check-in starts the visit', async ({ page, browser }) => {
  test.setTimeout(240_000)
  // 1. J-1001 with a dome camera, Dev Tech on its task
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Ops job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 2. Generate the PO; it receives into the main warehouse; receive 2
  await page.goto(`${jobUrl}?tab=materials`)
  await page.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(selectWith(page, 'Not into stock')).toHaveValue(/[0-9a-f-]{36}/)
  const received = page.getByRole('row', { name: /Dome camera/ }).getByRole('spinbutton')
  await received.fill('2')
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_order_items'))
  await received.blur()
  await saved
  await page.goto('/inventory')
  await expect(page.getByRole('row', { name: /Dome camera/ })).toContainText('2')

  // 3. A visit for today with Dev Tech
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Schedule visit' }).click()
  const dialog = page.getByRole('dialog')
  const jobSelect = dialog.getByLabel('Job', { exact: true })
  await jobSelect.selectOption((await jobSelect.locator('option', { hasText: 'J-1001 — Ops job' }).getAttribute('value'))!)
  await dialog.getByRole('button', { name: 'Dev Tech' }).click()
  await dialog.getByRole('button', { name: 'Schedule visit' }).click()
  await expect(dialog).toHaveCount(0)

  // 4. The tech: Schedule tab shows it Scheduled; check in; it is In progress
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, geolocation: { latitude: 33.45, longitude: -112.07 }, permissions: ['geolocation'] })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.getByRole('navigation', { name: 'Tech quick navigation' }).getByRole('link', { name: 'Jobs' }).click()
  await expect(tech).toHaveURL(/\/my\/schedule$/)
  await expect(tech.getByRole('link', { name: /Ops job/ })).toContainText('Scheduled')
  await tech.getByRole('link', { name: /Ops job/ }).click()
  await tech.getByRole('button', { name: 'Check in', exact: true }).first().click()
  await expect(tech.getByText(/On site since/)).toBeVisible()
  // in-app navigation, as a tech does: a full reload can draw the saved copy before the refresh lands
  await tech.getByRole('navigation', { name: 'Tech quick navigation' }).getByRole('link', { name: 'Jobs' }).click()
  await expect(tech.getByRole('link', { name: /Ops job/ })).toContainText('In progress')

  // 5. The tech uses 1 on the job (picked for them: they're checked in on it)
  await tech.goto('/my/inventory')
  await tech.getByRole('button', { name: /Move \/ Update Stock/ }).click()
  await tech.getByRole('button', { name: 'Use on Job' }).click()
  const itemSelect = selectWith(tech, 'Choose item…')
  await itemSelect.selectOption((await itemSelect.locator('option', { hasText: 'Dome camera' }).first().getAttribute('value'))!)
  await selectWith(tech, 'Choose source…').selectOption({ label: 'Main Warehouse (Warehouse)' })
  await expect(tech.getByLabel('Job')).toHaveValue(new URL(jobUrl).pathname.split('/').pop()!)
  await tech.getByRole('button', { name: 'Record Transaction' }).click()
  await expect(tech.getByText('Inventory updated')).toBeVisible()
  await phone.close()

  // 6. Stock shows 1; the job's Stock used shows 1
  await page.goto('/inventory')
  await expect(page.getByRole('row', { name: /Dome camera/ })).toContainText('1')
  await page.goto(`${jobUrl}?tab=materials`)
  await expect(page.getByRole('region', { name: 'Stock used on this job' }).getByRole('row', { name: /Dome camera/ })).toContainText('1')
})

test('every new screen has a way in', async ({ page, browser }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  await page.getByRole('searchbox', { name: 'Search jobs' }).fill('ops')
  await expect(page.getByRole('link', { name: 'J-1001', exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search jobs' }).fill('zzz')
  await expect(page.getByRole('link', { name: 'J-1001', exact: true })).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^From the field/ }).click()
  await expect(page).toHaveURL(/\/roadblocks$/)

  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const sup = await ctx.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.getByRole('navigation', { name: 'Field quick navigation' }).getByRole('link', { name: 'Jobs' }).click()
  await expect(sup).toHaveURL(/\/field\/jobs$/)
  await sup.getByRole('link', { name: /J-1001/ }).click()
  await expect(sup).toHaveURL(/\/field\/jobs\/[0-9a-f-]+$/)
  await ctx.close()
})
