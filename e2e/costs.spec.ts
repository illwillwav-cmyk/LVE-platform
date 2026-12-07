import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { newEstimate, signIn, signInSupervisor } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects to create estimate E-1001, so the estimates and jobs made here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
const cents = (text: string) => Math.round(Number(text.replace(/[$,]/g, '')) * 100)
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fits = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

let jobUrl = ''
let yesterday = ''

// Closed time for Dev Tech, from the job's Field log (Time on site), on the section task when one is named.
async function addTime(page: Page, url: string, from: string, to: string, task?: RegExp) {
  await page.goto(`${url}?tab=field-log`)
  await page.getByRole('button', { name: 'Add time' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Tech').selectOption({ label: 'Dev Tech' })
  await dialog.getByLabel('In', { exact: true }).fill(`${yesterday}T${from}`)
  await dialog.getByLabel('Out', { exact: true }).fill(`${yesterday}T${to}`)
  if (task) {
    const select = dialog.getByLabel('Task')
    await expect(select.locator('option', { hasText: task })).toHaveCount(1)
    await select.selectOption((await select.locator('option', { hasText: task }).getAttribute('value'))!)
  }
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
}

const costsTable = (p: Page) => p.getByRole('main').locator('table').first()
const sectionCells = (p: Page) => costsTable(p).locator('tbody tr').first().locator('td')

test('the Costs tab shows hours, labour at the bid rate and material against the bid', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/login')
  await signIn(page)
  yesterday = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  // J-1001 accepted with one dome camera (1.5 h bid), Dev Tech on the General task, as in field-team.spec.ts
  await newEstimate(page, 'Costs job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue('J-1001')
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  jobUrl = page.url()
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 1. One hour on the section task (the bid has 1.5): used 1, labour = the section's bid rate × 1, no state word yet
  await addTime(page, jobUrl, '07:00', '08:00', /General/)
  await page.goto(`${jobUrl}?tab=costs`)
  await expect(sectionCells(page).nth(2)).toHaveText('1')
  const bidHours = Number(await sectionCells(page).nth(1).innerText())
  const bidLabour = cents(await sectionCells(page).nth(4).innerText())
  expect(bidHours).toBe(1.5)
  expect(bidLabour).toBeGreaterThan(0)
  await expect(sectionCells(page).nth(5)).toHaveText(dollars(Math.round(bidLabour / bidHours)))
  await expect(sectionCells(page).nth(6)).toHaveText('')
  await expect(page.getByText('Material is at PO cost where the job’s PO has one, else catalogue cost.')).toBeVisible()

  // 2. Material: 2 dome cameras received into the warehouse (no job cost), then used on J-1001 at catalogue cost
  const materialRow = costsTable(page).locator('tfoot tr').filter({ hasText: 'Material' })
  const materialBefore = cents(await materialRow.locator('td').nth(3).innerText())
  expect(materialBefore).toBe(0)
  const domeCost = 18950 // the seed's catalogue cost for a Dome camera
  await page.goto('/inventory')
  const tx = async (type: 'receive' | 'Use on Job', qty: string) => {
    await page.getByRole('button', { name: /Move \/ Update Stock/ }).click()
    await page.getByRole('button', { name: type, exact: true }).click()
    const item = page.locator('select').filter({ has: page.locator('option', { hasText: 'Choose item…' }) })
    await item.selectOption((await item.locator('option', { hasText: 'Dome camera' }).first().getAttribute('value'))!)
    await page.locator('input[type=number]').first().fill(qty)
    const where = page.locator('select').filter({ has: page.locator('option', { hasText: type === 'receive' ? 'Choose destination…' : 'Choose source…' }) })
    await where.selectOption({ label: 'Main Warehouse (Warehouse)' })
    if (type === 'Use on Job') {
      const job = page.getByLabel('Job', { exact: true })
      await job.selectOption((await job.locator('option', { hasText: 'J-1001' }).getAttribute('value'))!)
    }
    await page.getByRole('button', { name: 'Record Transaction' }).click()
    await expect(page.getByText('Inventory updated')).toBeVisible()
  }
  await tx('receive', '2')
  await page.goto(`${jobUrl}?tab=costs`)
  await expect(materialRow.locator('td').nth(3)).toHaveText('$0.00')
  await page.goto('/inventory')
  await tx('Use on Job', '2')
  await page.goto(`${jobUrl}?tab=costs`)
  await expect(materialRow.locator('td').nth(3)).toHaveText(dollars(2 * domeCost))

  // 3. Two more hours: 3 of 1.5 is Over; the office home shows Over budget, and Open costs lands on the Costs tab
  await addTime(page, jobUrl, '09:00', '11:00', /General/)
  await page.goto(`${jobUrl}?tab=costs`)
  await expect(sectionCells(page).nth(2)).toHaveText('3')
  await expect(sectionCells(page).nth(6)).toHaveText('Over')
  await page.goto('/')
  const row = page.getByRole('main').locator('div').filter({ hasText: /^○Over budgetJ-1001 Costs job/, has: page.getByRole('link', { name: 'Open costs' }) })
  await expect(row).toContainText(/Hours 3 of 1\.5 · Cost \$[\d,]+\.\d\d over/)
  await row.getByRole('link', { name: 'Open costs' }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\?tab=costs$/)
  await expect(page.getByRole('tab', { name: 'Costs' })).toHaveAttribute('aria-selected', 'true')
})

test('the supervisor sees the same hours used, and no money but material', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await phone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto(jobUrl.replace('/jobs/', '/field/jobs/'))
  const budget = section(sup, 'Budget')
  await expect(budget.locator('thead')).toHaveText(/Section\s*Hours\s*Hours used\s*Material cost/)
  await expect(budget.locator('tbody tr').first().locator('td').nth(2)).toHaveText('3Over')
  await expect(budget.locator('tfoot td').nth(2)).toHaveText('3Over')
  await expect(sup.getByRole('main')).not.toContainText(/Labor|Profit|Value|Bid cost|Cost to date/)
  await fits(sup, 'supervisor job page')
  await phone.close()
})

test('/costs lists the job until it is completed, then under Profit; WIP and billed', async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto('/login')
  await signIn(page)

  // 5. Running jobs: J-1001 is Over
  // Job costs sits under the sidebar's "Other pages", closed on Home.
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Other pages' }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Job costs', exact: true }).click()
  await expect(page).toHaveURL(/\/costs$/)
  const running = page.getByRole('main').locator('tbody tr').filter({ hasText: 'J-1001' })
  await expect(running).toContainText('Over')
  await expect(running).toContainText('3 of 1.5')
  await expect(page.getByTestId('tile-Jobs over budget')).toHaveText('1')

  // Complete it: it leaves Running jobs and the home row goes; Profit (All) lists it
  // (slice 6: Complete comes through the Closeout tab; the office marks the three rows Not needed, then completes)
  await page.goto(`${jobUrl}?tab=closeout`)
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Not needed…' }).first().click()
    const skip = page.getByRole('dialog')
    await skip.getByLabel('Reason').fill('Costs test, nothing to hand over')
    await skip.getByRole('button', { name: 'Mark not needed' }).click()
    await expect(skip).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: 'Not needed…' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Complete job' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Complete job' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/^Completed .* · Warranty /)).toBeVisible()
  await page.goto('/costs')
  await expect(page.getByText('No active jobs.')).toBeVisible()
  await page.goto('/')
  await expect(page.getByText('Over budget', { exact: true })).toHaveCount(0)
  await page.goto('/costs?tab=profit')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const profit = page.getByRole('main').locator('tbody tr').filter({ hasText: 'J-1001' })
  await expect(profit).toBeVisible()
  await expect(profit.locator('td').nth(5)).toHaveText(/^-?\$[\d,]+\.\d\d$/) // gross profit is known: the bid has a rate

  // 6. WIP: re-open it; a percent complete shows, and billed to date turns into over/under billed
  await page.goto(jobUrl)
  await page.getByLabel('Status').selectOption('active')
  await page.waitForLoadState('networkidle')
  await page.goto('/costs?tab=wip')
  const wip = page.getByRole('main').locator('tbody tr').filter({ hasText: 'J-1001' })
  await expect(wip.locator('td').nth(3)).toHaveText('100%') // cost % capped
  await expect(wip.locator('td').nth(4)).toHaveText(/^\d+%$/) // work done from its tasks
  await expect(wip.locator('td').nth(7)).toHaveText('—') // nothing billed yet
  const earned = cents(await wip.locator('td').nth(5).innerText())

  await page.goto(`${jobUrl}?tab=costs`)
  await page.getByRole('button', { name: 'Update billed' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount billed').fill('100.00')
  await dialog.getByRole('button', { name: 'Save billed' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('billed-to-date')).toContainText('$100.00 as of')
  await page.goto('/costs?tab=wip')
  await expect(wip.locator('td').nth(6)).toHaveText('$100.00')
  const diff = 10000 - earned
  await expect(wip.locator('td').nth(7)).toHaveText(`${dollars(Math.abs(diff))} ${diff >= 0 ? 'over' : 'under'}`)
})

test('a job with no estimate shows its actuals and no budget', async ({ page }) => {
  // A site for the New job dialog, through the office login
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: authError } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (authError) throw authError
  const customer = crypto.randomUUID(), site = crypto.randomUUID()
  expect((await db.from('customers').insert({ id: customer, name: 'Service Co' })).error).toBeNull()
  expect((await db.from('properties').insert({ id: site, customer_id: customer, street1: '4 Repair Way' })).error).toBeNull()

  await page.goto('/login')
  await signIn(page)
  await page.goto(`/sites/${site}`)
  await page.getByRole('button', { name: 'New job', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill('Service call')
  await dialog.getByRole('button', { name: 'Create job' }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const serviceUrl = page.url()

  await addTime(page, serviceUrl, '13:00', '14:00')
  await page.goto(`${serviceUrl}?tab=costs`)
  await expect(page.getByText('No estimate — no budget to compare against.')).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Hours used 1 · Labor cost — · Material $0.00')
  await expect(page.getByRole('main')).not.toContainText(/\bOver\b|\bNear\b/)
  await page.goto('/costs?tab=wip')
  const wip = page.getByRole('main').locator('tbody tr').filter({ hasText: 'Service call' })
  await expect(wip.locator('td').nth(4)).toHaveText('—')
  await page.goto('/')
  await expect(page.getByText('Over budget', { exact: true })).toHaveCount(0)
})
