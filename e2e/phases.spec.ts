import { execSync } from 'node:child_process'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { newEstimate, signIn, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects an empty pipeline and estimate E-1001, so everything made here is wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
// The tech's job page shows one tab at a time: Tasks, Info, Files, Site.
const jobView = (p: Page, name: 'Tasks' | 'Info' | 'Files' | 'Site') =>
  p.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
})
// Review Focus 1: a field named like money in anything the database answered a tech (the jobs plan's expression).
const MONEY_KEY = /"[a-z_]*(cents|cost|markup|margin|sell|price|budget|overhead|_bp)[a-z_]*"\s*:/i
const cents = (money: string) => Math.round(Number(money.replace(/[$,]/g, '')) * 100)
const money = async (cell: Locator) => cents(await cell.innerText())
// On a phase estimate: one line of dome cameras.
const addDomes = async (page: Page, quantity: string, sell: string) => {
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const row = page.getByRole('row', { name: /Dome camera/ })
  // Focus moves to the new line's Qty cell once the row is drawn; typing sooner would go to the add-line box.
  await expect(row.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type(quantity)
  await page.keyboard.press('Enter')
  await expect(row).toContainText(sell)
  await page.waitForLoadState('networkidle')
}

test('a two-phase project becomes two jobs at one site, and the crew sees the site but no price', async ({ page, browser }) => {
  test.setTimeout(300_000)
  const dialog = page.getByRole('dialog')

  // 1. The site: a note and two files, one for the crew and one for the office
  await page.goto('/login')
  await signIn(page)
  // The customers come from the (fake) Jobber sync, which nothing has run yet on a fresh database.
  await page.goto('/settings?tab=jobber')
  await page.getByRole('button', { name: 'Sync customers now' }).click()
  await expect(page.getByRole('button', { name: 'Sync customers now' })).toBeEnabled()
  // The button can read enabled before its pending state renders, so wait for the synced customer itself.
  const alex = page.getByRole('link', { name: 'Alex Sample', exact: true })
  await expect(async () => {
    await page.goto('/customers')
    await expect(alex).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })
  await alex.click()
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/)
  const customerUrl = page.url()
  const customerId = new URL(customerUrl).pathname.split('/').pop()!
  await page.locator('a[href^="/sites/"]').first().click()
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}$/)
  const siteId = new URL(page.url()).pathname.split('/').pop()!
  const sitePath = `/sites/${siteId}`
  await page.goto(`${sitePath}?tab=notes`)
  await page.getByLabel('Add a site note').fill('Gate code 4411')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByRole('textbox', { name: 'Note by Office Admin' })).toHaveValue('Gate code 4411')
  // emptied in place and left: the saved text comes back rather than a blank box that looks deleted
  await page.getByRole('textbox', { name: 'Note by Office Admin' }).fill('')
  await page.getByRole('textbox', { name: 'Note by Office Admin' }).blur()
  await expect(page.getByRole('textbox', { name: 'Note by Office Admin' })).toHaveValue('Gate code 4411')
  // editing a note in place warns on a price as it is typed, like the add box
  const priceWarning = page.getByRole('status').filter({ hasText: 'Looks like a price or a proposal link. The crew will see this.' })
  await page.getByRole('textbox', { name: 'Note by Office Admin' }).fill('Use the $40 drill')
  await expect(priceWarning).toBeVisible()
  await page.getByRole('textbox', { name: 'Note by Office Admin' }).fill('Gate code 4411')
  await expect(priceWarning).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Note by Office Admin' }).blur()
  await page.goto(`${sitePath}?tab=files`)
  await page.getByLabel('Upload to Crew files').setInputFiles(pdf('asbuilt.pdf'))
  await expect(page.getByRole('link', { name: 'asbuilt.pdf' })).toBeVisible()
  await page.getByLabel('Upload to Office files').setInputFiles(pdf('contract.pdf'))
  await expect(page.getByRole('link', { name: 'contract.pdf' })).toBeVisible()

  // 2. A project at that site with two phases
  await page.goto('/estimates')
  await page.getByRole('button', { name: 'New project' }).click()
  await dialog.getByLabel('Title').fill('Campus')
  await expect(async () => {
    await dialog.getByRole('option', { name: /Alex Sample/ }).click()
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await expect(dialog.getByLabel('Site')).toHaveValue(siteId) // the customer's one site is picked with it
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('button', { name: 'Add phase' })).toBeVisible()
  const projectUrl = page.url()
  const projectId = new URL(projectUrl).pathname.split('/').pop()!
  for (const [title, quantity, sell] of [['Building A', '2', '$764.72'], ['Building B', '3', '$1,147.09']]) {
    await page.getByRole('button', { name: 'Add phase' }).click()
    await dialog.getByLabel('Title').fill(title)
    await dialog.getByRole('button', { name: 'Add phase' }).click()
    await expect(page.getByRole('link', { name: /^Phase \d of E-\d+ Campus$/ })).toBeVisible()
    await expect(page.getByTitle('A phase takes its customer and site from its project')).toBeDisabled()
    await addDomes(page, quantity, sell)
    await page.getByRole('link', { name: /^Phase \d of E-\d+ Campus$/ }).click()
    await expect(page).toHaveURL(projectUrl)
  }

  // 3. The pipeline: the project once, its phases beneath, the money counted once (Review Focus 5)
  await page.goto('/estimates')
  const projectRow = page.getByRole('row').filter({ hasText: 'Campus' })
  await expect(projectRow).toHaveCount(1)
  await expect(projectRow).toContainText('Project')
  const phaseRow = (n: number) => page.getByRole('row').filter({ has: page.getByRole('link', { name: new RegExp(`^Phase ${n} · E-\\d+$`) }) })
  await expect(phaseRow(1)).toContainText('Building A')
  await expect(phaseRow(2)).toContainText('Building B')
  const valueA = await money(phaseRow(1).getByRole('cell').nth(3))
  const valueB = await money(phaseRow(2).getByRole('cell').nth(3))
  const sum = valueA + valueB
  expect(valueA).toBeGreaterThan(0)
  expect(valueB).toBeGreaterThan(valueA)
  expect(await money(projectRow.getByRole('cell').nth(3))).toBe(sum)
  expect(await money(page.getByTestId('tile-Open value'))).toBe(sum)
  await expect(page.getByRole('button', { name: 'draft 2', exact: true })).toBeVisible()

  // 4. Accept project: both phases, one number, two jobs
  await page.goto(projectUrl)
  await page.getByRole('button', { name: 'Accept project' }).click()
  await expect(dialog.getByText('Building A')).toBeVisible()
  await expect(dialog.getByText('Building B')).toBeVisible()
  // each phase's open checks under its own heading, read through the project's sibling phases
  const phaseChecks = (n: number) => dialog.locator(`p:text-is("Phase ${n}") + section[aria-label="Open checks"]`)
  await expect(phaseChecks(1).getByRole('listitem').filter({ hasText: 'Camera: 2 of 2 without a cable run' })).toBeVisible()
  await expect(phaseChecks(2).getByRole('listitem').filter({ hasText: 'Camera: 3 of 3 without a cable run' })).toBeVisible()
  await expect(phaseChecks(1)).not.toContainText('Camera: 3 of 3')
  await expect(dialog.getByLabel('Job number')).toHaveValue('J-1001')
  await dialog.getByRole('button', { name: 'Accept 2 phases' }).click()
  await expect(page.getByText('Accepted. Jobs J-1001-1 and J-1001-2 created.')).toBeVisible()
  await page.goto(`${projectUrl}?tab=jobs`)
  const jobsTotalSell = page.locator('tfoot tr').first().getByRole('cell').nth(3)
  await expect.poll(() => money(jobsTotalSell)).toBe(sum)
  // slice 4: each phase job's percent complete, and the project's pooled over both (no task is done yet)
  for (const n of [1, 2]) await expect(page.getByRole('row').filter({ hasText: `J-1001-${n}` }).getByRole('cell').last()).toHaveText('0%')
  await expect(page.locator('tfoot tr').first().getByRole('cell').last()).toHaveText('0%')
  await page.goto('/jobs')
  await expect(page.getByRole('link', { name: 'J-1001-1', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'J-1001-2', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'J-1001-1', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/)
  const jobAUrl = page.url()
  await page.goto('/jobs')
  await page.getByRole('link', { name: 'J-1001-2', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/)
  const jobBUrl = page.url()
  await page.goto('/estimates')
  await expect.poll(() => money(page.getByTestId('tile-Won value'))).toBe(sum)

  // 5. The site's history, and the place filters
  await page.goto(sitePath)
  const history = page.locator('tbody')
  for (const text of ['Building A', 'Building B', 'J-1001-1', 'J-1001-2']) await expect(history).toContainText(text)
  await expect(history).not.toContainText('Campus')
  await page.goto(`/jobs?site=${siteId}`)
  await expect(page.getByRole('link', { name: /^J-1001-\d$/ })).toHaveCount(2)
  await page.goto(`/tasks?site=${siteId}`)
  const tasks = page.getByRole('listitem').filter({ hasText: 'General' })
  await expect(tasks).toHaveCount(2)
  await expect(tasks.filter({ hasText: 'J-1001-1' })).toHaveCount(1)
  await expect(tasks.filter({ hasText: 'J-1001-2' })).toHaveCount(1)
  // An estimate for the same customer at no site
  await page.goto('/estimates')
  await newEstimate(page, 'Elsewhere')
  await page.getByRole('button', { name: /Alex Sample/ }).click()
  await dialog.getByLabel('Site').selectOption('')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('link', { name: 'Site', exact: true })).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  await page.goto(`/estimates?site=${siteId}`)
  for (const text of ['Campus', 'Building A', 'Building B']) await expect(page.getByRole('row').filter({ hasText: text })).toHaveCount(1)
  await expect(page.getByRole('row').filter({ hasText: 'Elsewhere' })).toHaveCount(0)
  await page.goto(`/estimates?customer=${customerId}`)
  await expect(page.getByRole('row').filter({ hasText: 'Elsewhere' })).toHaveCount(1)
  await expect(page.getByRole('row').filter({ hasText: 'Campus' })).toHaveCount(1)
  await page.goto(customerUrl)
  await page.getByRole('link', { name: 'Estimates for this customer' }).click()
  await expect(page).toHaveURL(new RegExp(`/estimates\\?customer=${customerId}$`))

  // 6. Dev Tech on the task of J-1001-2
  await page.goto(`${jobBUrl}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 7. The tech, on a phone. Everything the database and the file store answer is kept for the sweep in 9.
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const tech = await phone.newPage()
  const bodies: Promise<string>[] = []
  tech.on('response', (r) => {
    if (/\/rest\/v1\/|\/storage\/v1\/object\/list/.test(r.url())) bodies.push(r.text().catch(() => ''))
  })
  let screens = ''
  const keep = async () => { screens += await tech.locator('body').innerText() }
  await tech.goto('/login')
  await signInTech(tech)
  const jobCard = section(tech, 'Your other jobs').getByRole('link', { name: /J-1001-2/ })
  await expect(jobCard).toBeVisible()
  await expect(tech.getByText(/J-1001-1/)).toHaveCount(0)
  await keep()
  await jobCard.click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await jobView(tech, 'Site')
  const site = section(tech, 'Site notes')
  await expect(site.getByText('Gate code 4411')).toBeVisible()
  await site.getByLabel('Add a site note').fill('Panel moved to room 204')
  await site.getByRole('button', { name: 'Add note' }).click()
  await expect(site.getByText('Panel moved to room 204')).toBeVisible()
  // The other phase is another job at the same site: its number and title show, read only, even though the tech is not on it.
  await expect(section(tech, 'Other jobs at this site').locator('summary').filter({ hasText: 'J-1001-1' })).toBeVisible()
  await keep()
  await jobView(tech, 'Files')
  const siteFiles = section(tech, 'Site files')
  await expect(siteFiles.getByRole('link', { name: 'asbuilt.pdf' })).toBeVisible()
  await expect(tech.getByText('contract.pdf')).toHaveCount(0)
  await siteFiles.locator('input[type=file]').last().setInputFiles(png('panel.png'))
  await expect(siteFiles.getByRole('link', { name: 'panel.png' })).toBeVisible()
  await tech.waitForLoadState('networkidle')
  const [content, width] = await tech.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, 'the tech job page does not scroll sideways').toBeLessThanOrEqual(width)
  await keep()
  // The office reads what came in from the field
  await page.goto(`${sitePath}?tab=notes`)
  await expect(page.getByRole('textbox', { name: 'Note by Dev Tech' })).toHaveValue('Panel moved to room 204')
  await page.goto(`${sitePath}?tab=files`)
  const crewFiles = page.getByRole('region', { name: 'Crew files' })
  await expect(crewFiles.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'panel.png' }) })).toContainText('Dev Tech')

  // 8. The office's customer, site and project pages are closed to a tech
  for (const path of ['/customers', sitePath, `/estimates/${projectId}`]) {
    await tech.goto(path)
    await expect(tech, path).toHaveURL(/\/my$/)
  }
  await keep()

  // 9. Review Focus 1: no money key in anything the tech was sent, and no dollar sign on any screen they saw
  await tech.waitForLoadState('networkidle')
  expect(bodies.length, 'responses were collected').toBeGreaterThan(5)
  for (const body of await Promise.all(bodies)) expect(body).not.toMatch(MONEY_KEY)
  expect(screens).toContain('Gate code 4411')
  expect(screens).not.toContain('$')

  // 10. Cancelling phase 1's job leaves phase 2's alone
  await page.goto(jobAUrl)
  await page.getByLabel('Status').selectOption('cancelled')
  await dialog.getByRole('button', { name: 'Cancel the job' }).click()
  await expect(page.getByText('This job is cancelled. Nothing on it can be changed.')).toBeVisible()
  await page.goto('/jobs')
  await expect(page.getByRole('row').filter({ has: page.getByRole('link', { name: 'J-1001-2', exact: true }) })).toContainText(/active/i)
  await page.goto(`${projectUrl}?tab=jobs`)
  await expect.poll(() => money(jobsTotalSell)).toBe(sum - valueA)
  await tech.goto('/my')
  await expect(section(tech, 'Your other jobs').getByRole('link', { name: /J-1001-2/ })).toBeVisible()
  await phone.close()
})
