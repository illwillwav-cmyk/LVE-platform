import { execSync } from 'node:child_process'
import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { newEstimate, signIn, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects to create estimate E-1001, so the estimate and the job made here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const column = (page: Page, status: string) => page.locator(`[data-column="${status}"]`)
const card = (page: Page, title: string) => page.locator('[data-task-card]').filter({ hasText: title })
const centre = async (el: Locator) => {
  const b = (await el.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const stableCentre = async (el: Locator) => {
  let prev: { x: number; y: number; width: number; height: number } | null = null
  let box = { x: 0, y: 0, width: 0, height: 0 }
  await expect.poll(async () => {
    const next = await el.boundingBox()
    if (!next || next.width <= 0 || next.height <= 0) { prev = null; return false }
    const settled = !!prev
      && Math.abs(next.x - prev.x) < 1
      && Math.abs(next.y - prev.y) < 1
      && Math.abs(next.width - prev.width) < 1
      && Math.abs(next.height - prev.height) < 1
    prev = next
    if (settled) box = next
    return settled
  }).toBe(true)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
let estimateId = '' // set by the first test, read by the second
const inside = (p: { x: number; y: number }, b: { x: number; y: number; width: number; height: number }) =>
  p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height
const fits = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}
const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
})
// Review Focus 1: a field named like money in anything the database answered a tech.
const MONEY_KEY = /"[a-z_]*(cents|cost|markup|margin|sell|price|budget|overhead|_bp)[a-z_]*"\s*:/i
const SCOPE = 'Install 14 dome cameras, levels 1 and 2'
// On an estimate: a line of dome cameras in that section.
const addDomes = async (page: Page, section: Locator, quantity: string, sell: string) => {
  await section.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const row = section.getByRole('row', { name: /Dome camera/ })
  // Focus moves to the new line's Qty cell once the row is drawn; typing sooner would go to the add-line box.
  await expect(row.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type(quantity)
  await page.keyboard.press('Enter')
  await expect(row).toContainText(sell)
}
const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
// The tech's job page shows one tab at a time: Tasks, Info, Files, Site; sheets open from buttons or ?sheet=.
const jobView = (p: Page, name: 'Tasks' | 'Info' | 'Files' | 'Site') =>
  p.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
// The sidebar keeps most pages under "Other pages", closed unless you are on one of them.
const openOtherPages = async (scope: Locator) => {
  const more = scope.getByRole('button', { name: 'Other pages' })
  if (await more.getAttribute('aria-expanded') === 'false') await more.click()
}
// Office navigation: sidebar at >=1024 px, Menu sheet on narrower screens.
const officeMenu = async (p: Page, _group: string, item: string) => {
  const menuBtn = p.getByRole('button', { name: 'Menu', exact: true })
  if (await menuBtn.isVisible().catch(() => false)) {
    await menuBtn.click()
    await openOtherPages(p.getByRole('dialog', { name: 'Navigation menu' }))
    await p.getByRole('dialog', { name: 'Navigation menu' }).getByRole('link', { name: new RegExp(`^${item}`) }).click()
    return
  }
  await openOtherPages(p.getByRole('navigation', { name: 'Main navigation' }))
  await p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: new RegExp(`^${item}`) }).click()
}

test('an accepted estimate becomes a job whose tasks move on the board', async ({ page, browser }) => {
  test.setTimeout(180_000)

  // 1. An estimate with a base section and an alternate
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'E2E job')
  await addDomes(page, page.getByRole('region').first(), '12', '$4,588.32')
  await page.getByRole('button', { name: 'Add section' }).click()
  const alternate = page.getByRole('region', { name: 'New section' })
  await alternate.getByLabel('Alternate').check()
  await addDomes(page, alternate, '2', '$764.72')
  const estimateUrl = page.url()
  estimateId = new URL(estimateUrl).pathname.split('/').pop()!

  // 2. Accepted with the alternate: job J-1001
  const dialog = page.getByRole('dialog')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await dialog.getByRole('checkbox').check()
  const acceptedValue = await dialog.locator('p', { hasText: 'Accepted value' }).locator('b').innerText()
  expect(acceptedValue).toMatch(/^\$[\d,]+\.\d\d$/)
  await expect(dialog.getByLabel('Job number')).toHaveValue('J-1001')
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  const jobLink = page.getByRole('main').getByRole('link', { name: 'J-1001', exact: true })
  await expect(jobLink).toBeVisible()
  await officeMenu(page, 'Operations', 'Jobs')
  // open tasks moved from a column to the preview
  await page.getByRole('row', { name: /J-1001/ }).getByRole('cell').nth(1).click()
  await expect(page.getByRole('complementary', { name: 'Job preview' })).toContainText('2 open tasks')

  // 3. It cannot leave Accepted while the job is live
  await page.goto(estimateUrl)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'draft' }).click()
  await expect(page.getByText('This estimate has a running job. Add a change order on the job instead.')).toBeVisible()
  await expect(page.getByLabel('Status')).toContainText(/accepted/i)

  // 4. The job: the frozen bid and the material list
  await jobLink.click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  // five groups of sections: Scope is under Work, Materials under Money
  const groups = page.getByRole('tablist', { name: 'Job' })
  await groups.getByRole('tab', { name: 'Work' }).click()
  await page.getByRole('tablist', { name: 'Work' }).getByRole('tab', { name: 'Scope' }).click()
  await expect(page.locator('tfoot td').nth(4)).toHaveText(acceptedValue)
  await groups.getByRole('tab', { name: 'Money' }).click()
  await page.getByRole('tablist', { name: 'Money' }).getByRole('tab', { name: 'Materials' }).click()
  // the office list opens with the Ordered column, so Qty is the fifth cell
  await expect(page.getByRole('row', { name: /Dome camera/ }).getByRole('cell').nth(4)).toHaveText('14')

  // 5. Tasks: quick-add from the keyboard, and the assignee filter in the URL
  await page.goto(`${jobUrl}?tab=tasks`)
  const toDo = page.getByRole('region', { name: 'To do' })
  await expect(toDo.getByRole('listitem')).toHaveCount(2) // one task per accepted section
  await page.keyboard.press('n')
  await page.keyboard.type('Walkthrough')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Label racks')
  await page.keyboard.press('Enter')
  const rows = toDo.getByRole('listitem')
  await expect(rows.filter({ hasText: 'Walkthrough' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Label racks' })).toBeVisible()
  await page.getByRole('combobox', { name: /^Assignee/ }).selectOption({ label: 'Me' })
  await expect(page).toHaveURL(/assignee=me/)
  await expect(page.locator('[data-task-row]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(rows).toHaveCount(4)
  expect(page.url()).not.toContain('assignee')

  // 6. Board. Mouse drag at desktop size, in real mouse steps (the drag starts only after 8 px of travel).
  await page.getByRole('tab', { name: 'Board' }).click()
  await expect(column(page, 'todo').locator('[data-task-card]')).toHaveCount(4)
  await expect(column(page, 'scheduled').locator('[data-task-card]')).toHaveCount(0)
  const mouseDrag = async (title: string, to: { x: number; y: number }) => {
    const from = await stableCentre(card(page, title))
    // The copy drawn under the pointer takes a moment to settle after a drop and covers the card until it has.
    await expect.poll(() => page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-task-card]'), from)).toBe(true)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 10 })
    await page.mouse.up()
  }
  // Into the empty column beside the full one, level with the first To do card.
  await mouseDrag('Walkthrough', {
    x: (await stableCentre(column(page, 'scheduled'))).x,
    y: (await stableCentre(column(page, 'todo').locator('[data-task-card]').first())).y,
  })
  await expect(column(page, 'scheduled').locator('[data-task-card]')).toHaveText(/Walkthrough/)
  // A drop into Blocked asks why first; the card waits where it was until the reason is saved.
  await mouseDrag('Walkthrough', await stableCentre(column(page, 'blocked')))
  await expect(dialog.getByRole('heading')).toHaveText('What’s blocking “Walkthrough”?')
  await expect(column(page, 'scheduled').locator('[data-task-card]')).toHaveText(/Walkthrough/)
  await dialog.getByLabel(/What.s blocking it\?/).fill('Waiting on the client')
  await dialog.getByRole('button', { name: 'Block task' }).click()
  await expect(column(page, 'blocked').locator('[data-task-card]')).toHaveText(/Walkthrough.*Waiting on the client/)
  await expect(dialog).toHaveCount(0) // the click that ends a drag does not open the task
  // Cancelled: the card is back in its column, and nothing is saved
  await mouseDrag('Label racks', await stableCentre(column(page, 'blocked')))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(column(page, 'todo').locator('[data-task-card]').filter({ hasText: 'Label racks' })).toBeVisible()
  await expect(column(page, 'blocked').locator('[data-task-card]')).toHaveCount(1)
  await page.waitForLoadState('networkidle') // both moves are saved before another window reads them

  // Touch at phone size, through the browser's own input path (Playwright's touchscreen can only tap).
  const phone = await browser.newContext({
    storageState: await page.context().storageState(), viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true,
  })
  const mobile = await phone.newPage()
  await mobile.goto(`${jobUrl}?tab=tasks&view=board`)
  const cdp = await phone.newCDPSession(mobile)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y) }] : [] })
  const slide = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    for (let i = 1; i <= 10; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y })
  }
  const board = mobile.locator('[data-task-board]')
  const racks = card(mobile, 'Label racks')
  await racks.scrollIntoViewIfNeeded()

  // A swipe that starts on a card scrolls the board and moves nothing.
  let from = await centre(racks)
  await touch('touchStart', from)
  await slide(from, { x: from.x - 200, y: from.y })
  await touch('touchEnd')
  await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await expect(column(mobile, 'todo').locator('[data-task-card]').filter({ hasText: 'Label racks' })).toBeVisible()

  // Press, hold, drag: both points stay out of the strips at the box's edges where the board would start scrolling itself.
  // The swipe leaves the board gliding; wait until it rests, so the drag starts from a known place.
  await board.evaluate(async (el) => {
    for (let last = -1; last !== el.scrollLeft;) { last = el.scrollLeft; await new Promise((r) => setTimeout(r, 150)) }
    el.scrollTo({ left: 120, behavior: 'instant' })
  })
  const box = (await board.boundingBox())!
  // Level with the title: the card's status select sits lower, and a press on a control never lifts the card.
  from = { x: box.x + box.width * 0.3, y: (await centre(racks.getByText('Label racks'))).y }
  const to = { x: box.x + box.width * 0.6, y: from.y }
  expect(inside(from, (await racks.boundingBox())!), 'the press starts on the Label racks card').toBe(true)
  expect(inside(to, (await column(mobile, 'scheduled').boundingBox())!), 'the drop is inside the Scheduled column').toBe(true)
  await touch('touchStart', from)
  await mobile.waitForTimeout(400) // longer than the 250 ms press
  await slide(from, to)
  await touch('touchEnd')
  await expect(column(mobile, 'scheduled').locator('[data-task-card]')).toHaveText(/Label racks/)
  expect(await board.evaluate((el) => el.scrollLeft), 'the board did not scroll during the drag').toBe(120)
  const [content, width] = await mobile.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, 'the board scrolls, the page does not').toBeLessThanOrEqual(width)
  await mobile.waitForLoadState('networkidle')
  await phone.close()

  // Keyboard, desktop: the touch move arrives with the reload.
  await page.reload()
  await expect(column(page, 'scheduled').locator('[data-task-card]')).toHaveText(/Label racks/)
  await card(page, 'Label racks').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(column(page, 'in_progress').locator('[data-task-card]')).toHaveText(/Label racks/)
  await expect(card(page, 'Label racks')).toBeFocused()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(column(page, 'blocked').locator('[data-task-card]')).toHaveText(/Walkthrough/)
  await expect(column(page, 'in_progress').locator('[data-task-card]')).toHaveText(/Label racks/)
  // The task dialog's status select asks why too; Cancel leaves the task as it was.
  await card(page, 'Label racks').click()
  const taskDialog = page.getByRole('dialog', { name: 'Task' })
  await taskDialog.getByLabel('Status').selectOption({ label: 'Blocked' })
  const why = page.getByRole('dialog', { name: /What.s blocking/ })
  await expect(why.getByRole('heading')).toHaveText('What’s blocking “Label racks”?')
  await why.getByRole('button', { name: 'Cancel' }).click()
  await expect(why).toHaveCount(0)
  await expect(taskDialog.getByLabel('Status')).toHaveValue('in_progress')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(column(page, 'in_progress').locator('[data-task-card]')).toHaveText(/Label racks/)

  // 7. The Tasks screen across all jobs
  await officeMenu(page, 'Operations', 'Tasks')
  await expect(page).toHaveURL(/\/tasks\?assignee=me$/)
  await page.getByRole('button', { name: 'Clear' }).click()
  const walkthrough = page.getByRole('listitem').filter({ hasText: 'Walkthrough' })
  await expect(walkthrough).toContainText('J-1001')
  await walkthrough.getByRole('link', { name: /J-1001/ }).click()
  await expect(page).toHaveURL(new RegExp(`${new URL(jobUrl).pathname}\\?tab=tasks$`))
})

// Continues from the first test: "E2E job" and J-1001 belong to Sample Dental at its one site.
test('estimates, jobs and tasks filter by customer and site, in the URL', async ({ page, browser }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto('/customers')
  await page.getByRole('link', { name: 'Alex Sample' }).click()
  await page.getByRole('link', { name: 'Estimates for this customer' }).click()
  await expect(page).toHaveURL(/\/estimates\?customer=[0-9a-f-]{36}$/)
  const estimate = page.getByRole('row', { name: /E2E job/ })
  await expect(estimate).toBeVisible()
  const customer = page.getByRole('combobox', { name: 'Customer filter' })
  const site = page.getByRole('combobox', { name: 'Site filter' })
  await site.selectOption({ label: '100 Example Street, Suite 2, Springfield' })
  await expect(page).toHaveURL(/\?customer=[0-9a-f-]{36}&site=[0-9a-f-]{36}$/)
  const filtered = page.url()
  await page.reload()
  await expect(site).toHaveValue(new URL(filtered).searchParams.get('site')!)
  await expect(estimate).toBeVisible()
  await customer.selectOption({ label: 'Demo Property Group' })
  await expect(page).toHaveURL(/\?customer=[0-9a-f-]{36}$/)
  await expect(estimate).toHaveCount(0)

  const alex = new URL(filtered).searchParams.get('customer')!
  await page.goto(`/jobs?customer=${alex}`)
  await expect(page.getByRole('link', { name: 'J-1001', exact: true })).toBeVisible()
  await customer.selectOption({ label: 'Demo Property Group' })
  await expect(page.getByRole('link', { name: 'J-1001', exact: true })).toHaveCount(0)

  // a link can carry a site alone; Clear still takes it off
  const siteOnly = new URL(filtered).searchParams.get('site')!
  for (const path of ['/jobs', '/estimates']) {
    await page.goto(`${path}?site=${siteOnly}`)
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
  }
  // the customer list does not load: an error, not Loading… forever
  await page.route('**/rest/v1/customers?*', (r) => r.fulfill({ status: 400, json: { code: 'XX000', message: 'test failure' } }))
  await page.goto(`/jobs?customer=${alex}`)
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load customers' })).toBeVisible({ timeout: 30_000 })
  await expect(customer.locator('option:checked')).toHaveText('Unknown customer')
  await page.unroute('**/rest/v1/customers?*')

  await page.goto(`/tasks?assignee=me&customer=${alex}`)
  await page.getByRole('combobox', { name: /^Assignee/ }).selectOption({ label: 'Everyone' })
  await expect(page).toHaveURL(new RegExp(`/tasks\\?customer=${alex}$`))
  await expect(page.getByRole('listitem').filter({ hasText: 'Walkthrough' })).toBeVisible()
  await page.getByRole('combobox', { name: /^Assignee/ }).selectOption({ label: 'Me' })
  await expect(page).toHaveURL(new RegExp(`assignee=me&customer=${alex}$`))
  await customer.selectOption({ label: 'Demo Property Group' })
  await expect(page).toHaveURL(/assignee=me&customer=[0-9a-f-]{36}$/)
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page).toHaveURL(/\/tasks$/)

  // At a phone's width, with a customer and a site chosen, none of the three pages scrolls sideways.
  const phone = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 360, height: 740 }, hasTouch: true })
  const mobile = await phone.newPage()
  for (const path of ['/estimates', '/jobs', '/tasks']) {
    await mobile.goto(`${path}${new URL(filtered).search}`)
    await expect(mobile.getByRole('combobox', { name: 'Site filter' })).toHaveValue(new URL(filtered).searchParams.get('site')!)
    await fits(mobile, path)
  }
  await phone.close()
})

// Continues from the job the first test made: J-1001 with "General", the alternate's task, "Walkthrough" (Blocked) and "Label racks" (In progress).
test('a tech works from the job without seeing a price', async ({ page, browser }) => {
  test.setTimeout(180_000)
  // 1. The office puts Dev Tech on one task
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  await page.getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  const jobId = new URL(jobUrl).pathname.split('/').pop()!
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 2. A print for the crew, and a priced file for the office only
  await page.goto(`${jobUrl}?tab=files`)
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
  await page.getByLabel('Upload to Prints and crew files').setInputFiles(pdf('plan.pdf'))
  await expect(page.getByRole('link', { name: 'plan.pdf' })).toBeVisible()
  await page.getByLabel('Upload to Office files').setInputFiles(pdf('signed-proposal.pdf'))
  await expect(page.getByRole('link', { name: 'signed-proposal.pdf' })).toBeVisible()

  // 3. The tech, on a phone. Everything the database and the file store answer is kept for the sweep in 7.
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const tech = await phone.newPage()
  const bodies: Promise<string>[] = []
  tech.on('response', (r) => {
    if (/\/rest\/v1\/|\/storage\/v1\/object\/list/.test(r.url())) bodies.push(r.text().catch(() => ''))
  })
  let screens = '' // the words on every tech screen visited
  const keep = async () => { screens += await tech.locator('body').innerText() }
  await tech.goto('/login')
  await signInTech(tech)
  const jobCard = section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ })
  await expect(jobCard).toBeVisible()
  await fits(tech, 'my jobs')
  await keep()
  await jobCard.click()

  // 4. Their task, the print, the quantities; a status, a note and a daily report with a photo
  const prints = section(tech, 'Prints')
  await expect(tech.getByText('General', { exact: true })).toBeVisible()
  await expect(tech.getByText('Walkthrough')).toHaveCount(0)
  await tech.getByRole('button', { name: 'Start' }).click()
  await expect(tech.getByRole('button', { name: 'Start' })).toHaveAttribute('aria-pressed', 'true')
  await jobView(tech, 'Files')
  await expect(prints.getByRole('link', { name: 'plan.pdf' })).toBeVisible()
  await expect(tech.getByText('signed-proposal.pdf')).toHaveCount(0)
  await jobView(tech, 'Info')
  await expect(tech.getByRole('row', { name: /Dome camera/ })).toContainText('14')
  await tech.getByLabel('Add a note').fill('Gate code 4411')
  await tech.getByRole('button', { name: 'Post' }).click()
  await expect(tech.getByRole('listitem').filter({ hasText: 'Gate code 4411' })).toBeVisible()
  await keep()
  await tech.goto(`${new URL(tech.url()).pathname}?sheet=report`)
  const report = tech.getByRole('dialog').locator('form').filter({ has: tech.getByLabel('Hours') })
  await report.getByLabel('Hours').fill('6.5')
  await report.getByLabel('What was done').fill('Pulled 12 drops')
  await report.locator('input[type=file]').last().setInputFiles(png('site.png'))
  await report.getByRole('button', { name: 'Submit' }).click()
  await expect(tech.getByText('Report filed.', { exact: true })).toBeVisible()
  await expect(tech.getByRole('img', { name: 'Photo site.png' })).toBeVisible()
  await tech.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await jobView(tech, 'Files')
  await expect(prints.getByRole('listitem'), 'the photo did not land among the prints').toHaveCount(1)

  // 5. No sideways scroll on the phone
  await fits(tech, 'my job')
  await keep()

  // 6. The office app is closed to a tech
  for (const path of ['/estimates', `/jobs/${jobId}`, '/tasks']) {
    await tech.goto(path)
    await expect(tech, path).toHaveURL(/\/my$/)
  }
  await keep()
  expect((await phone.request.get(`/estimates/${estimateId}/export`)).status()).not.toBe(200)
  // … and the tech's home is closed to the office
  await page.goto('/my')
  await expect(page).toHaveURL(/\/$/)

  // 7. Review Focus 1: no money key in anything the tech was sent, and no dollar sign on any screen they saw
  await tech.waitForLoadState('networkidle')
  expect(bodies.length, 'responses were collected').toBeGreaterThan(5)
  for (const body of await Promise.all(bodies)) {
    expect(body).not.toMatch(MONEY_KEY)
  }
  expect(screens).toContain('Gate code 4411')
  expect(screens).not.toContain('$')

  // 8. The office reads what came in from the field
  await page.goto(`${jobUrl}?tab=field-log`)
  await expect(page.getByText('Gate code 4411')).toBeVisible()
  await expect(page.getByText('Pulled 12 drops')).toBeVisible()
  await expect(page.getByText('6.5 h reported')).toBeVisible()
  await expect(page.getByRole('img', { name: /^Photo / })).toHaveCount(1)
  await page.goto(`${jobUrl}?tab=tasks&view=board`)
  await expect(column(page, 'in_progress').locator('[data-task-card]').filter({ hasText: 'General' })).toBeVisible()

  // 9. The office's job screens on a phone: the board scrolls inside its own box, not the page
  await page.setViewportSize({ width: 360, height: 740 })
  await fits(page, 'job, board')
  for (const tab of ['overview', 'tasks', 'scope', 'materials', 'files', 'field-log']) {
    await page.goto(`${jobUrl}?tab=${tab}`)
    await expect(page.getByLabel('Section of the job')).toBeVisible()   // on a phone the groups are a select
    await fits(page, `job, ${tab}`)
  }
  for (const path of ['/jobs', '/tasks']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await fits(page, path)
  }
  await page.setViewportSize({ width: 2400, height: 1000 })
  await phone.close()
})

// Continues from the second test: J-1001 is active and Dev Tech is on "General" (In progress), with one note and one report.
test("a tech's day on site: check in, material, photos, check out into the report", async ({ page, browser }) => {
  test.setTimeout(300_000)
  const dialog = page.getByRole('dialog')

  // 1. The office enters a visit for yesterday, so the report has a known 4.5 hours without waiting for a clock
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  await page.getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  // The job's own scope of work, typed on Overview (saved when the field is left); the tech reads it first, in 3.
  const scopeBox = page.getByRole('textbox', { name: 'Scope of work' })
  await scopeBox.fill(SCOPE)
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/jobs'))
  await scopeBox.blur()
  await saved
  await page.reload()
  await expect(scopeBox).toHaveValue(SCOPE)
  await page.goto('/jobs')
  await page.getByRole('button', { name: 'Time', exact: true }).click() // a link drawn as a button
  await expect(page).toHaveURL(/\/time$/)
  // Yesterday and tomorrow on the browser's own calendar, and yesterday as the Time on site table names it.
  const [yesterday, tomorrow, yesterdayName] = await page.evaluate(() => {
    const day = (offset: number) => {
      const d = new Date()
      d.setDate(d.getDate() + offset)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const name = new Date(`${day(-1)}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
    return [day(-1), day(1), name]
  })
  await page.getByRole('button', { name: 'Add time' }).click()
  await dialog.getByLabel('Tech').selectOption({ label: 'Dev Tech' })
  await dialog.getByLabel('Job').selectOption({ label: 'J-1001 E2E job' })
  await dialog.getByLabel('In', { exact: true }).fill(`${yesterday}T07:00`)
  await dialog.getByLabel('Out', { exact: true }).fill(`${yesterday}T11:30`)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous day' }).click()
  const devTechDay = page.locator('section').filter({ hasText: 'Dev Tech' }) // the Time screen: one box per tech
  await expect(devTechDay).toContainText('4.5 h on site')

  // 2. The tech, on a phone. Everything the database and the file store answer is kept for the sweep in 12.
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const tech = await phone.newPage()
  const answers: { url: string; body: Promise<string> }[] = []
  tech.on('response', (r) => {
    if (/\/rest\/v1\/|\/storage\/v1\/object\/list/.test(r.url())) answers.push({ url: r.url(), body: r.text().catch(() => '') })
  })
  let lostCheckIns = 0 // check-ins that never reached the database
  tech.on('requestfailed', (r) => { if (r.method() === 'POST' && r.url().includes('/rest/v1/time_entries')) lostCheckIns++ })
  let screens = ''
  const keep = async () => { screens += await tech.locator('body').innerText() }
  await tech.goto('/login')
  await signInTech(tech)
  // Home (Review Focus 8): Today screen with other jobs and problems, and no way into the office app
  const myJobs = section(tech, 'Your other jobs')
  const myRequests = section(tech, 'My problems')
  const homeCheckIn = myJobs.getByRole('button', { name: 'Check in', exact: true })
  await expect(tech.locator('main section > h2')).toHaveText(['Your other jobs', 'My problems'])
  const header = tech.getByRole('navigation', { name: 'Tech navigation' })
  await expect(header.getByRole('link', { name: 'Home', exact: true })).toBeVisible()
  for (const name of ['Estimates', 'Jobs', 'Tasks', 'Customers', 'Settings']) {
    // The phone tab bar's own Jobs (the tech's schedule) stays inside /my.
    await expect(tech.getByRole('link', { name, exact: true }).and(tech.locator(':not([href^="/my/"])')), `a link to ${name}`).toHaveCount(0)
  }
  await expect(homeCheckIn).toBeVisible() // not tapped: the check-in of step 4 is made on the job page
  expect((await homeCheckIn.boundingBox())!.height, 'Check in on the job card is finger-sized').toBeGreaterThanOrEqual(44)
  await myJobs.getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  const techJobUrl = tech.url()
  const status = tech.getByRole('navigation', { name: 'Tech navigation' }).getByRole('status')
  const checkIn = tech.getByRole('button', { name: 'Check in', exact: true })
  const retry = tech.getByRole('button', { name: 'Retry' })
  const onSite = tech.locator('span.rounded-full', { hasText: /On site \d/ })
  await expect(checkIn).toBeVisible()

  // 3. The job opens on Tasks; Devices, Info, Files and Site are one tap away.
  await expect(tech.getByRole('navigation', { name: 'This job' }).getByRole('button')).toHaveText(['Tasks', 'Plans', 'Devices', 'Info', 'Files', 'Site'])
  await expect(section(tech, 'My tasks')).toBeVisible()
  await jobView(tech, 'Info')
  // the desktop side list of jobs is hidden on the phone
  await expect(tech.locator('main section h2:visible')).toHaveText(['Scope of work', 'Materials', 'Notes and photos', 'Problems and requests'])
  await expect(section(tech, 'Scope of work')).toContainText(SCOPE)
  await jobView(tech, 'Tasks')

  // 4. A save that fails is seen and can be retried
  const dropCheckIn = (r: Route) => (r.request().method() === 'POST' ? r.abort() : r.continue())
  await tech.route('**/rest/v1/time_entries*', dropCheckIn)
  await checkIn.click()
  await expect(retry).toBeVisible()
  await expect(tech.getByRole('main').getByRole('alert')).toContainText('Not checked in')
  await expect(onSite).toHaveCount(0)
  expect(lostCheckIns).toBe(1)
  await tech.unroute('**/rest/v1/time_entries*', dropCheckIn)

  // 4b. No signal is a failure now, not a save for later (Review Focus 6)
  await phone.setOffline(true)
  await retry.click()
  await expect.poll(() => lostCheckIns, { timeout: 2000 }).toBe(2)
  await expect(retry).toBeVisible({ timeout: 2000 })
  await expect(tech.getByRole('main').getByRole('alert')).toContainText('Not checked in')
  await expect(onSite).toHaveCount(0)
  await expect(status, 'nothing is waiting to be sent').toContainText('Saved')
  // An ordinary save in the same offline window does wait, so the browser really was offline.
  const blocked = section(tech, 'My tasks').getByRole('button', { name: 'Blocked' })
  await blocked.click()
  await section(tech, 'My tasks').getByLabel(/What.s blocking it\?/).fill('Waiting on the ceiling crew')
  await section(tech, 'My tasks').getByRole('button', { name: 'Block task' }).click()
  await expect(status).toContainText('Offline')
  await phone.setOffline(false)
  await expect(status).toContainText('Saved')
  await retry.click()
  await expect(onSite).toBeVisible()
  await tech.waitForLoadState('networkidle')
  // Review Focus 4: three taps, one entry
  await page.goto('/time')
  await expect(devTechDay.getByRole('listitem')).toHaveCount(1)

  // 5. Home says where they are; the controls used below are finger-sized
  await tech.goto('/my')
  await expect(section(tech, 'On site now')).toContainText(/On site .* · J-1001/)   // the Studio visit card, not the banner
  await expect(section(tech, 'On site now').getByRole('link', { name: /Open job/ })).toBeVisible()
  await expect(homeCheckIn).toHaveCount(0)
  await fits(tech, 'my jobs')
  await keep()
  await tech.goto(techJobUrl)
  const techDialog = tech.getByRole('dialog')
  const noteForm = tech.locator('form').filter({ has: tech.getByLabel('Add a note') })
  const report = techDialog.locator('form').filter({ has: tech.getByLabel('Hours') })
  const endMyDay = tech.getByRole('button', { name: 'End my day', exact: true })
  await expect(endMyDay).toBeVisible()
  const fingerSized = async (controls: Locator[]) => {
    for (const control of controls) {
      expect((await control.boundingBox())!.height, `${await control.innerText()} is finger-sized`).toBeGreaterThanOrEqual(44)
    }
  }
  await fingerSized([
    endMyDay,
    tech.getByRole('button', { name: 'Report a problem' }),
    tech.getByRole('button', { name: 'Need material' }),
    ...await tech.getByRole('navigation', { name: 'This job' }).getByRole('button').all(),
  ])
  await jobView(tech, 'Info')
  await fingerSized([noteForm.getByRole('button', { name: 'Post' }), ...await tech.locator('label').filter({ hasText: 'Take photo' }).all()])

  // 6. Material needed: one from the job's list, one typed with a photo
  await tech.getByRole('button', { name: 'Need material' }).click()
  const mine = techDialog.getByRole('list', { name: 'My requests on this job' }).locator(':scope > li')
  const fromList = techDialog.getByLabel('From the material list')
  await fromList.selectOption(await fromList.locator('option', { hasText: 'Dome camera' }).first().getAttribute('value'))
  await expect(techDialog.getByLabel('What do you need?')).toHaveValue(/Dome camera/)
  await techDialog.getByLabel('How many').fill('2')
  await techDialog.getByLabel('Needed by').fill(tomorrow)
  await techDialog.getByLabel('Note', { exact: true }).fill('for the lobby')
  await techDialog.getByRole('button', { name: 'Send request' }).click()
  await expect(tech.getByText('Requested.', { exact: true })).toBeVisible()
  await tech.getByRole('button', { name: 'Need material' }).click()
  await expect(mine).toHaveCount(1)
  await expect(fromList).toHaveValue('') // "Something else"
  await techDialog.getByLabel('What do you need?').fill("Blue painter's tape")
  await techDialog.getByLabel('How many').fill('1')
  await techDialog.locator('input[type=file]').last().setInputFiles(png('tape.png'))
  await techDialog.getByRole('button', { name: 'Send request' }).click()
  await expect(tech.getByText('Requested.', { exact: true })).toBeVisible()
  await tech.getByRole('button', { name: 'Need material' }).click()
  await expect(mine).toHaveCount(2)
  await expect(mine.filter({ hasText: 'Dome camera' })).toContainText('Requested')
  await expect(mine.filter({ hasText: "Blue painter's tape" })).toContainText('Requested')
  await expect(techDialog.getByRole('img', { name: 'Photo tape.png' })).toBeVisible()
  await keep()
  await techDialog.getByRole('button', { name: 'Close' }).click()

  // 7. Notes and photos: a note that is only a photo
  await jobView(tech, 'Info')
  await noteForm.locator('input[type=file]').last().setInputFiles(png('note.png'))
  await noteForm.getByRole('button', { name: 'Post' }).click()
  const notes = section(tech, 'Notes and photos')
  await expect(notes.getByRole('img', { name: 'Photo note.png' })).toBeVisible()
  await expect(notes.getByText('Photo', { exact: true })).toBeVisible()

  // 8. Standalone daily report for yesterday (filled in from time on site) and check out
  await jobView(tech, 'Tasks')
  await tech.goto(`${new URL(tech.url()).pathname}?sheet=report`)
  await expect(tech).toHaveURL(/\?sheet=report$/)
  await fingerSized([report.getByRole('button', { name: 'Submit' })])
  await report.getByLabel('Date').fill(yesterday)
  await expect(report.getByLabel('Hours')).toHaveValue('4.5')
  await expect(report.getByText('Time on site that day: 4.5 h')).toBeVisible()
  await report.getByLabel('Hours').fill('6')
  await expect(report.getByText(/different from your time on site \(4\.5 h\)/)).toBeVisible()
  await report.getByLabel('What was done').fill('Terminated the IDF')
  await report.getByRole('button', { name: 'Submit' }).click()
  await expect(techDialog.getByText('Report filed.', { exact: true })).toBeVisible()
  await techDialog.getByRole('button', { name: 'Check out', exact: true }).click()
  await expect(techDialog).toHaveCount(0)

  // 9. No sideways scroll on the phone, on the job and on Home with all three sections filled
  await fits(tech, 'my job')
  await keep()
  await tech.goto('/my')
  await expect(myJobs.getByRole('link', { name: /J-1001/ })).toContainText('1 open task')
  // the two requests and the Blocked tap's problem report
  await expect(myRequests.getByRole('listitem')).toHaveCount(3)
  await expect(myRequests.getByRole('listitem').filter({ hasText: 'Waiting on the ceiling crew' })).toContainText('Open')
  await fits(tech, 'home')
  await keep()
  await tech.goto(techJobUrl)

  // 10. The office: hours on site beside hours reported, and the requests
  await page.goto(`${jobUrl}?tab=field-log`)
  const dayRow = page.getByRole('row').filter({ hasText: yesterdayName }).filter({ hasText: 'Dev Tech' })
  await expect(dayRow.getByRole('cell').nth(2)).toHaveText('4.5 h')
  await expect(dayRow.getByRole('cell').nth(3)).toHaveText('6 h')
  await expect(dayRow).toContainText('differs from time on site')
  await page.goto('/jobs')
  const roadblocksButton = page.getByRole('button', { name: /From the field/ }) // a link drawn as a button
  const open = page.getByLabel(/^\d+ open$/)
  await expect(open).toHaveText('4') // the two requests, the Blocked tap's problem report and the board's Walkthrough
  await roadblocksButton.click()
  const rows = page.getByRole('list', { name: 'Roadblocks' }).locator(':scope > li')
  await expect(rows).toHaveCount(4)
  await expect(rows.filter({ hasText: 'Waiting on the ceiling crew' })).toContainText('Problem')
  await expect(rows.filter({ hasText: 'Waiting on the client' })).toContainText('Blocks: Walkthrough')
  await page.getByLabel('Show').selectOption('material')
  await expect(page).toHaveURL(/\/roadblocks\?kind=material$/)
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText("Blue painter's tape")
  await expect(rows.nth(1)).toContainText('Dome camera')
  const dome = rows.filter({ hasText: 'Dome camera' })
  await dome.getByLabel('Status').selectOption('ordered')
  await expect(dome.getByLabel('Status')).toHaveValue('ordered')
  await expect(dome).toContainText('Ordered by Office Admin') // saved: who set it is stamped by the database
  const tape = rows.filter({ hasText: "Blue painter's tape" })
  await tape.getByLabel('Status').selectOption('declined')
  await tape.getByLabel('Reason for declining').fill('Use what is in the van')
  await tape.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(rows).toHaveCount(1) // declined is closed; ordered is still open
  await expect(rows).toContainText('Dome camera')
  await page.waitForLoadState('networkidle')
  await page.goto('/jobs')
  await expect(page.getByRole('link', { name: 'J-1001', exact: true })).toBeVisible()
  await expect(open).toHaveText('3')

  // 11. The tech reads the office's answers; the save that waited for the connection did go out
  await tech.reload()
  await jobView(tech, 'Info')
  const infoMine = section(tech, 'Problems and requests').getByRole('list', { name: 'My requests on this job' }).locator(':scope > li')
  await expect(infoMine.filter({ hasText: 'Dome camera' })).toContainText('Ordered')
  await expect(infoMine.filter({ hasText: "Blue painter's tape" })).toContainText('Declined: Use what is in the van')
  await jobView(tech, 'Tasks')
  await expect(blocked).toHaveAttribute('aria-pressed', 'true')
  await keep()
  await tech.goto('/my')
  await expect(myRequests.getByRole('listitem').filter({ hasText: 'Dome camera' })).toContainText('Ordered')
  await expect(myRequests.getByRole('listitem').filter({ hasText: "Blue painter's tape" })).toContainText('Declined: Use what is in the van')
  await keep()

  // 11b. Home with two active jobs (the checks Task 18 left to be done by hand). The office makes J-1002 and puts the tech on it.
  await page.goto('/estimates')
  await newEstimate(page, 'E2E second job')
  await addDomes(page, page.getByRole('region').first(), '1', '$382.37')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(dialog.getByLabel('Job number')).toHaveValue('J-1002')
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1002 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1002', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const secondJobUrl = page.url()
  const putOnGeneral = async (url: string, on: boolean) => {
    await page.goto(`${url}?tab=tasks`)
    const general = page.getByRole('listitem').filter({ hasText: 'General' })
    await general.getByRole('button', { name: /^Assignees/ }).click()
    await page.getByRole('checkbox', { name: /Dev Tech/ }).setChecked(on)
    await expect(general.getByRole('button', { name: `Assignees: ${on ? 'Dev Tech' : 'nobody'}` })).toBeVisible()
    await page.waitForLoadState('networkidle')
  }
  await putOnGeneral(secondJobUrl, true)
  // Both assigned jobs show in Your other jobs, with a Check in on each card (the tech checked out in 8)
  await tech.reload()
  await expect(myJobs.getByRole('listitem')).toHaveCount(2)
  await expect(myJobs.getByRole('link', { name: /J-1002/ })).toContainText('1 open task')
  await expect(homeCheckIn).toHaveCount(2)
  // With no signal a card's Check in fails at once with Retry (Review Focus 6), and checks nobody in
  const secondCard = myJobs.getByRole('listitem').filter({ hasText: 'J-1002' })
  await phone.setOffline(true)
  await secondCard.getByRole('button', { name: 'Check in', exact: true }).click()
  await expect(secondCard.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 2000 })
  await expect(secondCard.getByRole('alert')).toContainText('Not checked in.')
  await expect(tech.getByText(/On site at/)).toHaveCount(0)
  await phone.setOffline(false)
  // The second card's Check in names the second job, and both buttons go
  await secondCard.getByRole('button', { name: 'Retry' }).click()
  await expect(section(tech, 'On site now')).toContainText(/On site .* · J-1002/)   // the checked-in job is the visit card now
  await expect(homeCheckIn).toHaveCount(0)
  // The office's answer reaches Home on its own: no reload, inside the 15 s re-read
  await page.goto('/roadblocks?kind=material')   // /requests is customer requests now (AGENTS.md 4u)
  await page.getByRole('list', { name: 'Roadblocks' }).locator(':scope > li').filter({ hasText: 'Dome camera' }).getByLabel('Status').selectOption('delivered')
  await expect(page.getByText('No open roadblocks.')).toBeVisible()
  await expect(myRequests.getByRole('listitem').filter({ hasText: 'Dome camera' })).toContainText('Delivered', { timeout: 20_000 })
  // Home's visit card offers End my day, not a bare Check out: check out from the job's report sheet instead
  await tech.goto(`${await section(tech, 'On site now').getByRole('link', { name: /J-1002/ }).first().getAttribute('href')}?sheet=report`)
  await techDialog.getByRole('button', { name: 'Check out', exact: true }).click()
  await expect(techDialog).toHaveCount(0)
  await tech.goto('/my')
  await expect(homeCheckIn).toHaveCount(2)
  // Taken off J-1001: the job goes, the tech's own requests on it stay and come back with no job (PostgREST answers job: null);
  // the problem report goes with the job, like its notes
  await putOnGeneral(jobUrl, false)
  await tech.reload()
  await expect(myJobs.getByRole('link', { name: /J-1002/ })).toBeVisible()
  await expect(myJobs.getByRole('link', { name: /J-1001/ })).toHaveCount(0)
  await expect(myRequests.getByRole('listitem')).toHaveCount(2)
  await expect(myRequests.getByText('a job you are no longer on')).toHaveCount(2)
  await expect(myRequests.getByRole('link')).toHaveCount(0)
  await fits(tech, 'home, two jobs')
  await keep()
  // Back as it was for the rest of the day: on J-1001 only
  await putOnGeneral(jobUrl, true)
  await putOnGeneral(secondJobUrl, false)

  // 12. Review Focus 1, with the new tables: no money key in anything the tech was sent, no dollar sign on any screen
  await tech.waitForLoadState('networkidle')
  for (const table of ['time_entries', 'material_requests']) {
    expect(answers.some((a) => a.url.includes(`/rest/v1/${table}`)), `the sweep covered ${table}`).toBe(true)
  }
  expect(answers.some((a) => a.url.includes('/rest/v1/material_requests') && new URL(a.url).searchParams.get('select')?.includes('jobs')),
    "the sweep covered Home's requests with their job").toBe(true)
  for (const body of await Promise.all(answers.map((a) => a.body))) expect(body).not.toMatch(MONEY_KEY)
  expect(screens).toContain('for the lobby')
  expect(screens).not.toContain('$')

  // 13. The office's new screens on a phone
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['/time', '/roadblocks', `${jobUrl}?tab=roadblocks`, `${jobUrl}?tab=field-log`, `${jobUrl}?tab=materials`]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await fits(page, path)
  }
  await page.setViewportSize({ width: 2400, height: 1000 })

  // 14. Cancelled: the job leaves the tech's phone at once
  await page.goto(jobUrl)
  await page.getByLabel('Status').selectOption('cancelled')
  await dialog.getByRole('button', { name: 'Cancel the job' }).click()
  await expect(page.getByText('This job is cancelled. Nothing on it can be changed.')).toBeVisible()
  await tech.goto('/my')
  await expect(tech.getByText('No jobs are assigned to you yet.')).toBeVisible()
  await expect(tech.getByText(/On site/)).toHaveCount(0)
  await tech.goto(techJobUrl)
  await expect(tech.getByText('This job is not assigned to you.')).toBeVisible()
  await phone.close()

  // The office can still read the cancelled job, and nothing on it can be changed
  for (const label of ['Title', 'Customer name', 'Site address', 'Site contact', 'Details']) {
    await expect(page.getByLabel(label, { exact: true }), label).not.toBeEditable()
  }
  await expect(page.getByLabel('PM')).toBeDisabled()
  await page.goto(`${jobUrl}?tab=tasks`)
  await expect(page.getByRole('listitem').filter({ hasText: 'Walkthrough' })).toBeVisible()
  await page.locator('[data-quick-add]').first().fill('Too late')
  await page.keyboard.press('Enter')
  await expect(page.getByText('This job is cancelled. Its tasks cannot be changed.')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Too late' })).toHaveCount(0)
})

test('crew text warns on a price and still saves', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Crew text')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  const jobHref = await page.locator('a[href^="/jobs/"]', { hasText: /^J-/ }).getAttribute('href')
  await page.goto(`${jobHref}?tab=tasks`)
  const quickAdd = page.locator('[data-quick-add]').first()
  const quickWarning = page.getByRole('status').filter({ hasText: 'Looks like a price or a proposal link. The crew will see this.' })
  // The quick-add box warns as a price is typed, and Enter still saves
  await quickAdd.fill('Pull cable – $0.45/ft from Graybar')
  await expect(quickWarning).toBeVisible()
  await quickAdd.press('Enter')
  await expect(page.getByRole('listitem').filter({ hasText: 'Pull cable – $0.45/ft from Graybar' })).toBeVisible()
  await expect(quickWarning).toHaveCount(0)
  await quickAdd.fill('Drill holes')
  await quickAdd.press('Enter')
  const row = page.getByRole('listitem').filter({ hasText: 'Drill holes' })
  const dialog = page.getByRole('dialog', { name: 'Task' })
  const warning = dialog.getByRole('status').filter({ hasText: 'Looks like a price or a proposal link. The crew will see this.' })

  await row.getByRole('button', { name: 'Open' }).click()
  await expect(warning).toHaveCount(0)
  await dialog.getByLabel('Description').fill('Use the $40 drill')
  await expect(warning).toBeVisible()       // as it is typed
  await dialog.getByLabel('Title').click()  // leaving the box saves it
  await expect(warning).toBeVisible()       // and stays at save
  await page.keyboard.press('Escape')
  await page.waitForLoadState('networkidle')
  await page.reload()
  await row.getByRole('button', { name: 'Open' }).click()
  await expect(dialog.getByLabel('Description')).toHaveValue('Use the $40 drill')
  await expect(warning).toBeVisible()
})

test('accepting an estimate with a Jobber job picked: the job takes its number and link, and the job leaves the picker', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/login')
  await signIn(page)
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: authError } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (authError) throw authError
  const dialog = page.getByRole('dialog')
  const importJobs = async () => {
    const { data: customer } = await db.from('customers').select('jobber_id').ilike('name', '%Alex Sample%').single()
    const job = (n: number, title: string) => ({ jobber_id: `jj-e2e-accept-${n}`, job_number: n, client_jobber_id: customer!.jobber_id, property_jobber_id: null,
      title, status: 'unscheduled', start_at: null, end_at: null, completed_at: null, total_cents: 0, instructions: '', jobber_url: '', jobber_updated_at: '2026-02-01T00:00:00Z' })
    expect((await db.rpc('import_jobber_jobs', { p_jobs: [job(2298, 'Low Light Issue'), job(2299, 'Badge Reader')], p_notes: [] })).error).toBeNull()
  }

  // Jobber #2298 picked: the box shows the Jobber number read-only
  await newEstimate(page, 'Pick Jobber one')
  await importJobs()
  await page.reload()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await dialog.getByLabel('Jobber job', { exact: true }).selectOption({ label: '#2298 Low Light Issue (unscheduled)' })
  await expect(dialog).toContainText('This job will be J-2298')
  await expect(dialog.getByLabel('Job number')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-2298 created.')).toBeVisible()
  expect((await db.from('jobs').select('jobber_job_id').eq('job_number', 2298)).data).toEqual([{ jobber_job_id: 'jj-e2e-accept-2298' }])

  // The next estimate: #2298 is gone from the picker; typing #2299's number warns, and the database refuses it under the box
  await newEstimate(page, 'Pick Jobber two')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(dialog.getByLabel('Jobber job', { exact: true }).locator('option')).toHaveText(['None', '#2299 Badge Reader (unscheduled)'])
  await dialog.getByLabel('Job number').fill('J-2299')
  await expect(dialog).toContainText('J-2299 is Jobber job #2299. Pick it above to link it.')
  // a hard stop: the database always refuses it, so no question is asked and Mark accepted is off
  page.on('dialog', () => { throw new Error('no confirm should appear') })
  await expect(dialog.getByRole('button', { name: 'Mark accepted' })).toBeDisabled()
  await dialog.getByLabel('Job number').fill('J-1500')
  await expect(dialog.getByRole('button', { name: 'Mark accepted' })).toBeEnabled()
  await dialog.getByLabel('Job number').fill('J-2299')
  await expect(dialog.getByRole('button', { name: 'Mark accepted' })).toBeDisabled()
  await dialog.getByLabel('Jobber job', { exact: true }).selectOption({ label: '#2299 Badge Reader (unscheduled)' })
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-2299 created.')).toBeVisible()
})
