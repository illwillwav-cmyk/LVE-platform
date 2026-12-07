import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, openGuideFolder, signIn, signInSupervisor, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects to create estimate E-1001, so the estimates and jobs made here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
// The tech's job page shows one tab at a time: Tasks, Info, Files, Site.
const jobView = (p: Page, name: 'Tasks' | 'Info' | 'Files' | 'Site') =>
  p.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
})
const fits = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test('a supervisor runs the jobs from a phone', async ({ page, browser }) => {
  test.setTimeout(180_000)

  // 1. The office accepts an estimate into J-1001 and puts Dev Tech on its section task
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Field team job')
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
  await page.goto(`${page.url()}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 2. The supervisor, on a phone: the job is on the home screen
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await phone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await expect(section(sup, 'Jobs').getByRole('link', { name: /J-1001/ })).toContainText('1 open task')
  await fits(sup, 'field home')
  await section(sup, 'Jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(sup).toHaveURL(/\/field\/jobs\/[0-9a-f-]+$/)
  await expect(sup.getByRole('heading', { level: 1, name: 'Field team job' })).toBeVisible()

  // 3. The budget: hours and material only (Q17), the BOM file, and no estimate Excel
  const budget = section(sup, 'Budget')
  await expect(budget.locator('tfoot')).toContainText('Total (material only)')
  await expect(budget.locator('tfoot')).toContainText(/\$[\d,]+\.\d\d/)
  await expect(budget.locator('thead')).toHaveText(/Section\s*Hours\s*Hours used\s*Material cost/)
  await expect(budget.locator('thead')).not.toContainText(/Labor|Sell|Margin/)
  const bomHref = (await budget.getByRole('link', { name: 'BOM (Excel)' }).getAttribute('href'))!
  const bom = await sup.request.get(bomHref)
  expect(bom.status()).toBe(200)
  expect(bom.headers()['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  await expect(sup.getByRole('link', { name: 'Estimate (Excel)' })).toHaveCount(0)
  expect((await sup.request.get(bomHref.replace(/\/bom$/, '/export'))).status()).toBe(403)
  // the section task keeps its budget hours, read through job_budget
  await expect(section(sup, 'Tasks').getByRole('listitem').filter({ hasText: 'General' }).getByTitle('Budget hours')).toHaveText(/^[\d.,]+ h$/)

  // 4. A new task, Dev Tech and the supervisor on it, set Ready for review
  const tasks = section(sup, 'Tasks')
  await tasks.getByLabel('Add a task to To do').fill('Label racks')
  await sup.keyboard.press('Enter')
  const racks = tasks.getByRole('listitem').filter({ hasText: 'Label racks' })
  await expect(racks).toBeVisible()
  await racks.getByRole('button', { name: /^Assignees/ }).click()
  await sup.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await sup.getByRole('checkbox', { name: /Dev Supervisor/ }).check()
  await expect(racks.getByRole('button', { name: 'Assignees: Dev Tech, Dev Supervisor' })).toBeVisible()
  await sup.keyboard.press('Escape')
  // a supervisor changes and adds tasks but never deletes one (tasks_delete is office-only)
  await racks.getByRole('button', { name: 'Open' }).click()
  await expect(sup.getByRole('dialog').getByLabel('Title')).toHaveValue('Label racks')
  await expect(sup.getByRole('dialog').getByRole('button', { name: 'Delete' })).toHaveCount(0)
  await sup.keyboard.press('Escape')

  // 5. On a task, the supervisor checks in like a tech
  await section(sup, 'Check in').getByRole('button', { name: 'Check in' }).click()
  await expect(section(sup, 'Check in')).toContainText('On site since')
  await expect(section(sup, 'Material requests').getByRole('button', { name: 'Request material' })).toBeVisible()

  await racks.getByLabel('Status').selectOption('review')
  await expect(tasks.getByRole('region', { name: 'Ready for review' }).getByText('Label racks')).toBeVisible()
  await sup.waitForLoadState('networkidle')
  await fits(sup, 'field job')

  // Off the task while checked in: the card stays, and Home still says where they are and checks them out
  await racks.getByRole('button', { name: /^Assignees/ }).click()
  await sup.getByRole('checkbox', { name: /Dev Supervisor/ }).uncheck()
  await expect(racks.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await sup.keyboard.press('Escape')
  await expect(section(sup, 'Check in')).toContainText('On site since')

  // 6. Home: Ready for review lists it, and Done closes it
  await sup.getByRole('navigation', { name: 'Field quick navigation' }).getByRole('link', { name: 'Today' }).click()
  const onSite = sup.getByRole('link', { name: /On site at J-1001 since/ })
  await expect(onSite).toHaveAttribute('href', /^\/field\/jobs\//)
  await sup.getByRole('button', { name: 'Check out' }).click()
  await expect(onSite).toHaveCount(0)
  const review = section(sup, 'Ready for review')
  await expect(review.getByRole('listitem').filter({ hasText: 'Label racks' })).toBeVisible()
  await review.getByRole('listitem').filter({ hasText: 'Label racks' }).getByRole('button', { name: 'Done' }).click()
  await expect(review.getByText('Nothing is waiting to be closed.')).toBeVisible()
  await sup.reload()
  await expect(section(sup, 'Ready for review').getByText('Nothing is waiting to be closed.')).toBeVisible()
  await fits(sup, 'field home after Done')

  // 7. Every active job's tasks, each linking to the field app's job page
  await sup.getByRole('button', { name: 'More' }).click()
  await sup.getByRole('dialog', { name: 'Supervisor menu' }).getByRole('link', { name: 'Tasks' }).click()
  await expect(sup.getByRole('link', { name: /J-1001 · Field team job/ }).first()).toHaveAttribute('href', /^\/field\/jobs\//)
  // every active job's hours come from job_budget(null)
  await expect(sup.getByRole('listitem').filter({ hasText: 'General' }).filter({ hasText: 'J-1001' }).getByTitle('Budget hours')).toHaveText(/^[\d.,]+ h$/)
  await fits(sup, 'field tasks')
  await phone.close()
})

// Continues on J-1001: Dev Tech is on "General" (Label racks is Done).
test('a tech reports a roadblock', async ({ browser }) => {
  test.setTimeout(120_000)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await expect(tech).toHaveURL(/\/my\/jobs\//)

  // 1. Blocked asks why, and nothing is blocked without an answer
  const general = section(tech, 'My tasks').getByRole('listitem').filter({ has: tech.getByText('General', { exact: true }) })
  await general.getByRole('button', { name: 'Blocked', exact: true }).click()
  await general.getByRole('button', { name: 'Block task' }).click()
  await expect(general.getByRole('alert')).toHaveText('Say what is wrong.')
  await expect(general.getByRole('button', { name: 'Blocked', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await general.getByLabel(/What.s blocking it\?/).fill('No power at the head end')
  await general.locator('input[capture]').setInputFiles(png('breaker.png'))
  await general.getByRole('button', { name: 'Block task' }).click()
  await expect(general.getByRole('button', { name: 'Blocked', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(general.getByRole('list', { name: 'What is blocking it' })).toContainText('No power at the head end')
  // the office or a supervisor moves it on once the problem is resolved
  await expect(general.getByRole('button', { name: 'Start' })).toBeDisabled()
  await expect(general.getByRole('button', { name: 'Finished' })).toHaveCount(0)   // a blocked card offers its problem line, not Finished

  // 2. A problem on site that blocks no task: reported in the Problem sheet, with its photo
  await tech.getByRole('button', { name: 'Report a problem' }).click()
  const dialog = tech.getByRole('dialog')
  await dialog.getByLabel(/What.s wrong\?/).fill('Ceiling tiles missing in the lobby')
  await expect(dialog.getByLabel('Which of my tasks does it block?')).toHaveValue('')
  await dialog.locator('input[capture]').setInputFiles(png('tiles.png'))
  await dialog.getByRole('button', { name: 'Send', exact: true }).click()
  await jobView(tech, 'Info')
  const problems = section(tech, 'Problems and requests').getByRole('list', { name: 'Problems on this job' }).locator(':scope > li')
  await expect(problems.filter({ hasText: 'Ceiling tiles missing' })).toContainText('Open')
  await expect(problems.filter({ hasText: 'Ceiling tiles missing' }).getByRole('img', { name: 'Photo tiles.png' })).toBeVisible()
  await expect(problems.filter({ hasText: 'No power at the head end' })).toContainText('Blocks: General')
  await expect(problems.filter({ hasText: 'No power at the head end' }).getByRole('img', { name: 'Photo breaker.png' })).toBeVisible()

  // 3. Material needed that blocks my task: the request is listed and the task says what it waits for
  await tech.getByRole('button', { name: 'Need material' }).click()
  await dialog.getByLabel('What do you need?').fill('Blue tape')
  await dialog.getByLabel('How many').fill('2')
  await dialog.getByLabel('Unit').fill('roll')
  await dialog.getByLabel('It blocks my task').selectOption({ label: 'General' })
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(tech.getByRole('main').getByRole('list', { name: 'My requests on this job' })).toContainText('Blue tape')
  await jobView(tech, 'Tasks')
  await expect(general.getByRole('list', { name: 'What is blocking it' })).toContainText('Waiting for material: 2 roll Blue tape')
  await expect(general.getByRole('button', { name: 'Blocked', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await fits(tech, 'my job with roadblocks')

  // 4. Home: My roadblocks lists the problems with the requests
  await tech.getByRole('navigation').getByRole('link', { name: 'Home' }).click()
  const mine = section(tech, 'My problems')
  await expect(mine.getByRole('listitem').filter({ hasText: 'Ceiling tiles missing' })).toContainText('J-1001')
  await expect(mine.getByRole('listitem').filter({ hasText: 'Blue tape' })).toContainText('Requested')
  await fits(tech, 'home with roadblocks')
  await phone.close()
})

// Continues on J-1001: General (Dev Tech) is Blocked by "No power at the head end" and by the Blue tape request.
test('a supervisor resolves a roadblock', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await phone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)

  // 1. Home: Needs a look lists the open roadblocks, oldest first; the header counts them
  const look = section(sup, 'Needs a look').getByRole('listitem')
  await expect(look.first()).toContainText('No power at the head end')
  await expect(look.first()).toContainText('J-1001 · General')
  // On a phone the count sits on More's Problems link (problems only, not material requests)
  await sup.getByRole('button', { name: 'More' }).click()
  await expect(sup.getByRole('dialog', { name: 'Supervisor menu' }).getByRole('link', { name: /Problems/ })).toContainText('2')
  await sup.getByRole('button', { name: 'Close menu' }).click()
  await fits(sup, 'field home with roadblocks')

  // 2. Open it: the job's Roadblocks, where the supervisor resolves the problem with a note
  await look.first().getByRole('link').click()
  await expect(sup).toHaveURL(/\/field\/jobs\//)
  const list = section(sup, 'Roadblocks').getByRole('list', { name: 'Roadblocks' }).locator(':scope > li')
  const power = list.filter({ hasText: 'No power at the head end' })
  await expect(power.getByRole('img', { name: 'Photo breaker.png' })).toBeVisible()
  await expect(list.filter({ hasText: 'Blue tape' })).toContainText('Blocks: General')
  await expect(list.filter({ hasText: 'Blue tape' }).getByRole('button', { name: 'Resolve' })).toHaveCount(0) // material closes with its request
  await power.getByRole('button', { name: 'Resolve' }).click()
  const dialog = sup.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Resolve' })).toBeDisabled() // a note is required
  await dialog.getByLabel('What was done?').fill('Breaker reset')
  await dialog.getByRole('button', { name: 'Resolve' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(power).toHaveCount(0) // the list shows open ones
  // General still waits for its material
  const tasks = section(sup, 'Tasks')
  await expect(tasks.getByRole('region', { name: 'Blocked' }).getByText('General', { exact: true })).toBeVisible()
  await expect(tasks.getByRole('region', { name: 'Blocked' })).toContainText('Waiting for material: 2 roll Blue tape')
  await fits(sup, 'field job with roadblocks')

  // 3. The office: Roadblocks (N) on Jobs, the request under /roadblocks?kind=material; delivered, General goes back
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  await expect(page.getByRole('button', { name: /From the field/ }).getByLabel(/^\d+ open$/)).toHaveText('2')
  await page.goto('/roadblocks?kind=material')
  const tape = page.getByRole('list', { name: 'Roadblocks' }).locator(':scope > li').filter({ hasText: 'Blue tape' })
  await expect(tape).toContainText('Blocks: General')
  await tape.getByLabel('Status').selectOption('delivered')
  await expect(page.getByText('No open roadblocks.')).toBeVisible()
  await sup.reload()
  await expect(tasks.getByRole('region', { name: 'To do' }).getByText('General', { exact: true })).toBeVisible()

  // 4. The tech reads who resolved it and how
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await jobView(tech, 'Info')
  await expect(section(tech, 'Problems and requests').getByRole('list', { name: 'Problems on this job' }).locator(':scope > li')
    .filter({ hasText: 'No power at the head end' })).toContainText('Resolved by Dev Supervisor: Breaker reset')
  await techPhone.close()
  await phone.close()
})

// Continues on J-1001: General (Dev Tech) is To do again.
test('a photo task waits for its photo', async ({ page, browser }) => {
  test.setTimeout(120_000)
  // 1. The office ticks Photo required to finish
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  await page.getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  await page.goto(`${jobUrl}?tab=tasks`)
  const dialog = page.getByRole('dialog')
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: 'Open' }).click()
  await dialog.getByLabel('Photo required to finish').check()
  await expect(dialog).toContainText('0 photos on this task')
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Escape')

  // 2. The tech, on a phone: Ready for review waits for a photo on that task
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  const general = section(tech, 'My tasks').getByRole('listitem').filter({ has: tech.getByText('General', { exact: true }) })
  const ready = general.getByRole('button', { name: 'Finished' })
  await expect(general).toContainText('Photo required')
  await expect(ready).toBeDisabled()
  await expect(general.getByText('Add a photo first')).toBeVisible()
  await general.getByRole('group', { name: 'Add photo' }).locator('input[capture]').setInputFiles(png('done.png'))
  await expect(general).toContainText('1 photo on this task')
  await expect(ready).toBeEnabled()
  await ready.click()
  await expect(ready).toHaveAttribute('aria-pressed', 'true')
  await tech.waitForLoadState('networkidle')
  await phone.close()

  // 3. The office board: under Ready for review, with the photo in its dialog
  await page.goto(`${jobUrl}?tab=tasks&view=board`)
  const card = page.locator('[data-column="review"] [data-task-card]').filter({ hasText: 'General' })
  await expect(card).toBeVisible()
  await card.click()
  await expect(dialog).toContainText('1 photo on this task')
  await expect(dialog.getByRole('img', { name: 'Photo done.png' })).toBeVisible()

  // 4. The office marks the task's photos useful: they wait in From the field under the task
  await dialog.getByRole('button', { name: 'Useful for the guide' }).click()
  await expect(dialog.getByText('In From the field')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/guides/field')
  await expect(section(page, 'From the crew').getByRole('listitem').filter({ hasText: 'Task photos' })).toContainText('General')
})

// Continues on J-1001: General (Dev Tech) is Ready for review. Each person first clears the notices of the tests before.
test('a blocked task rings the office\'s bell', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const bell = (p: Page) => p.locator('header, nav').getByRole('button', { name: /^Notifications/ })
  const panel = (p: Page) => p.getByRole('dialog', { name: 'Notifications' })
  const clearBell = async (p: Page) => {
    await bell(p).click()
    await expect(panel(p).getByText('Loading…')).toHaveCount(0)
    await panel(p).getByRole('button', { name: 'Mark all read' }).click()
    await expect(bell(p)).toHaveAccessibleName(/^Notifications(, Inbox)?$/) // the phone tab bar's bell is named Inbox too
    await p.keyboard.press('Escape')
  }

  await page.goto('/login')
  await signIn(page)
  await clearBell(page)
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await clearBell(sup)
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await clearBell(tech)

  // 1. The tech blocks a task with a reason
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  const general = section(tech, 'My tasks').getByRole('listitem').filter({ has: tech.getByText('General', { exact: true }) })
  await general.getByRole('button', { name: 'Blocked', exact: true }).click()
  await general.getByLabel(/What.s blocking it\?/).fill('Wrong cable delivered')
  await general.getByRole('button', { name: 'Block task' }).click()
  await expect(general.getByRole('button', { name: 'Blocked', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // 2. The office's bell rings; the notice names the tech, the job and the reason, and opens the job's Roadblocks tab
  await page.reload()
  await expect(bell(page)).toHaveAccessibleName('Notifications, 1 unread')
  await bell(page).click()
  const line = panel(page).getByRole('listitem').first()
  await expect(line).toContainText('Dev Tech reported a roadblock on J-1001: Wrong cable delivered — blocks "General"')
  await line.getByRole('button').click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\?tab=roadblocks$/)
  await expect(bell(page)).toHaveAccessibleName('Notifications')
  await expect(page.getByRole('main').getByText('Wrong cable delivered').first()).toBeVisible()

  // 3. The supervisor hears the same, and resolves it from the job
  await sup.reload()
  await expect(bell(sup)).toHaveAccessibleName('Notifications, 1 unread, Inbox')
  await bell(sup).click()
  await panel(sup).getByRole('listitem').first().getByRole('button').filter({ hasText: 'Wrong cable delivered' }).click()
  await expect(sup).toHaveURL(/\/field\/jobs\/[0-9a-f-]+#roadblocks$/)
  const cable = section(sup, 'Roadblocks').getByRole('list', { name: 'Roadblocks' }).locator(':scope > li').filter({ hasText: 'Wrong cable delivered' })
  await cable.getByRole('button', { name: 'Resolve' }).click()
  await sup.getByRole('dialog').getByLabel('What was done?').fill('Right cable swapped in')
  await sup.getByRole('dialog').getByRole('button', { name: 'Resolve' }).click()
  await expect(cable).toHaveCount(0)

  // 4. The tech hears it was resolved
  await tech.reload()
  await expect(bell(tech)).toHaveAccessibleName('Notifications, 1 unread, Inbox')
  await bell(tech).click()
  await expect(panel(tech).getByRole('listitem').first()).toContainText('Dev Supervisor resolved your roadblock on J-1001: Wrong cable delivered')
  await techPhone.close()
  await supPhone.close()
})

test('a tech writes a guide on a phone', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)

  // 1. Guide → New guide: a title and a category start a draft
  await tech.getByRole('button', { name: 'More' }).click()
  await tech.getByRole('dialog', { name: 'Tech menu' }).getByRole('link', { name: 'Guide', exact: true }).click()
  await tech.getByRole('link', { name: 'New guide' }).click()
  await tech.getByLabel('Title').fill('Terminating Cat6')
  await tech.getByLabel('Category').selectOption({ label: 'Cabling' })
  await tech.getByRole('button', { name: 'Start' }).click()
  await expect(tech).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
  await expect(tech.getByRole('main').getByRole('status')).toHaveText('Draft: only you can see it')
  await fits(tech, 'the guide editor')

  // 2. Tags, a summary and two steps, each saved when the box is left
  await tech.getByLabel('Tags').fill('cat6, keystone')
  await tech.getByLabel('Summary').fill('A **clean** termination that tests first time.')
  await tech.getByLabel('Summary').blur()
  await tech.getByRole('button', { name: 'Add a step' }).click()
  await tech.getByLabel('Step 1', { exact: true }).fill('Strip the jacket')
  await tech.getByLabel('Step 1', { exact: true }).blur()
  await tech.getByRole('button', { name: 'Add a step' }).click()
  await tech.getByLabel('Step 2', { exact: true }).fill('Punch down the pairs')
  await tech.getByLabel('Step 2', { exact: true }).blur()
  const step = (n: number) => tech.getByRole('listitem').filter({ has: tech.getByLabel(`Step ${n}`, { exact: true }) })

  // 3. A photo on step 1, then step 1 moves down and its photo goes with it
  await step(1).locator('input[capture]').setInputFiles(png('jack.png'))
  await expect(step(1).getByRole('img', { name: 'Photo jack.png' })).toBeVisible()
  await step(1).getByRole('button', { name: 'Down' }).click()
  await expect(tech.getByLabel('Step 1', { exact: true })).toHaveValue('Punch down the pairs')
  await expect(tech.getByLabel('Step 2', { exact: true })).toHaveValue('Strip the jacket')
  await expect(step(2).getByRole('img', { name: 'Photo jack.png' })).toBeVisible()
  await fits(tech, 'the guide editor with steps')

  // 4. A price is refused on screen and never saved
  await tech.getByLabel('Step 1', { exact: true }).fill('$40 jack')
  await tech.getByLabel('Step 1', { exact: true }).blur()
  await expect(step(1).getByRole('alert')).toHaveText('No prices in the field guide: every tech reads it.')
  await tech.waitForLoadState('networkidle')
  await tech.reload()
  await expect(tech.getByLabel('Step 1', { exact: true })).toHaveValue('Punch down the pairs')
  await expect(tech.getByLabel('Tags')).toHaveValue('cat6, keystone')
  await expect(tech.getByLabel('Category')).toHaveValue('cabling')

  // 5. Submitted for approval: the editor is read-only and the library does not list it
  await tech.getByRole('button', { name: 'Submit for approval' }).click()
  await expect(tech.getByRole('main').getByRole('status')).toHaveText('Waiting for approval')
  await expect(tech.getByLabel('Step 1', { exact: true })).toBeDisabled()
  await expect(tech.getByRole('button', { name: 'Withdraw' })).toBeVisible()
  await fits(tech, 'a submitted guide')
  await tech.getByRole('button', { name: 'More' }).click()
  await tech.getByRole('dialog', { name: 'Tech menu' }).getByRole('link', { name: 'Guide', exact: true }).click()
  await expect(tech.getByText('No guides match. Try fewer words.')).toBeVisible()
  await tech.getByRole('link', { name: 'My drafts' }).click()
  await expect(tech.getByRole('link', { name: /Terminating Cat6/ })).toContainText('Waiting for approval')
  await fits(tech, 'my drafts')

  // 6. Nobody else reads it as a guide yet (another tech's view of a draft is proven in 22_guides.test.sql)
  await page.goto('/login')
  await signIn(page)
  await page.goto('/guides')
  await expect(page.getByText('No guides match. Try fewer words.')).toBeVisible()
  await phone.close()
})

test('a supervisor approves the tech\'s guide', async ({ browser }) => {
  test.setTimeout(120_000)
  const bell = (p: Page) => p.locator('header, nav').getByRole('button', { name: /^Notifications/ })
  const panel = (p: Page) => p.getByRole('dialog', { name: 'Notifications' })
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)

  // 1. The supervisor's bell has the tech's submission (from the test before); it opens the approvals
  await bell(sup).click()
  await panel(sup).getByRole('button').filter({ hasText: 'Dev Tech sent a guide for approval: Terminating Cat6' }).first().click()
  await expect(sup).toHaveURL(/\/guides\/review$/)
  await sup.getByRole('button', { name: /Terminating Cat6/ }).click()
  await expect(sup.getByText('A new guide')).toBeVisible()
  await expect(sup.getByRole('heading', { level: 1, name: 'Terminating Cat6' })).toBeVisible()
  await fits(sup, 'a guide waiting for approval')

  // 2. Sent back: a note is needed, then the tech's bell and banner say why
  await sup.getByRole('button', { name: 'Send back' }).click()
  await expect(sup.getByRole('main').getByRole('alert')).toContainText('Say what to change.')
  await sup.getByLabel('Note for Dev Tech').fill('Add a photo of the finished jack')
  await sup.getByRole('button', { name: 'Send back' }).click()
  await expect(sup.getByText('Nothing is waiting for approval.')).toBeVisible()

  await tech.reload()
  await bell(tech).click()
  await panel(tech).getByRole('button')
    .filter({ hasText: 'Your guide Terminating Cat6 was sent back: Add a photo of the finished jack' }).click()
  await expect(tech).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
  await expect(tech.getByRole('main').getByRole('status')).toHaveText('Sent back by Dev Supervisor: Add a photo of the finished jack')

  // 3. The tech edits and resubmits
  await tech.getByLabel('Summary').fill('A clean termination, with a photo of the finished jack.')
  await tech.getByLabel('Summary').blur()
  await tech.waitForLoadState('networkidle')
  await tech.getByRole('button', { name: 'Submit for approval' }).click()
  await expect(tech.getByRole('main').getByRole('status')).toHaveText('Waiting for approval')

  // 4. The supervisor approves and publishes it; the tech hears so, and the library credits both
  await sup.reload()
  await sup.getByRole('button', { name: /Terminating Cat6/ }).click()
  await expect(sup.getByText('A clean termination, with a photo of the finished jack.')).toBeVisible()
  await sup.getByRole('button', { name: 'Approve and publish' }).click()
  await expect(sup.getByText('Nothing is waiting for approval.')).toBeVisible()

  await tech.reload()
  await bell(tech).click()
  await expect(panel(tech).getByRole('button').filter({ hasText: 'Your guide Terminating Cat6 was published' })).toBeVisible()
  await tech.keyboard.press('Escape')
  await tech.goto('/guides')
  await openGuideFolder(tech)
  await expect(tech.getByRole('listitem').filter({ hasText: 'Terminating Cat6' })).toContainText('Written by Dev Tech · approved by Dev Supervisor')
  await techPhone.close()
  await supPhone.close()
})

// Continues: Terminating Cat6 is published (the test before); the next job is J-1002.
test('the guide shows up on the task', async ({ page, browser }) => {
  test.setTimeout(180_000)

  // 1. The office links the guide to the fixture's dome camera
  await page.goto('/login')
  await signIn(page)
  await page.goto('/guides')
  await openGuideFolder(page)
  await page.getByRole('link', { name: 'Terminating Cat6', exact: true }).click()
  const linked = section(page, 'Linked to')
  await linked.getByLabel('Link an item or assembly').fill('dome')
  await linked.getByRole('button', { name: /^Dome camera/ }).click()
  await expect(linked.getByRole('button', { name: /^Remove the link to Dome camera/ })).toBeVisible()

  // 2. A new estimate with that item is accepted; Dev Tech goes on its section task
  await page.goto('/estimates')
  await newEstimate(page, 'Guide job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue('J-1002')
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1002 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1002', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  await page.goto(`${page.url()}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // 3. The tech's card shows How to do this
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1002/ }).click()
  const card = section(tech, 'My tasks').getByRole('listitem').filter({ has: tech.getByText('General', { exact: true }) }).first()
  const howTo = card.getByRole('group', { name: 'How to do this' })
  await expect(howTo.getByRole('link', { name: 'Terminating Cat6' })).toHaveAttribute('href', /^\/guides\/[0-9a-f-]+\?task=/)
  await expect(howTo).not.toContainText('Must read')

  // 4. The supervisor marks it Must read in the task
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await section(sup, 'Jobs').getByRole('link', { name: /J-1002/ }).click()
  await section(sup, 'Tasks').getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: 'Open' }).click()
  const dialog = sup.getByRole('dialog')
  await expect(dialog.getByText('Dev Tech: not read')).toBeVisible()
  await dialog.getByRole('checkbox', { name: 'Must read' }).check()
  await sup.waitForLoadState('networkidle')
  await expect(dialog.getByRole('checkbox', { name: 'Must read' })).toBeChecked()

  // 5. The tech sees the badge and taps I've read it; the supervisor's dialog says so
  await tech.reload()
  await expect(howTo).toContainText('Must read')
  await howTo.getByRole('button', { name: 'I\'ve read it' }).click()
  await expect(howTo).toContainText('Read ✓')
  await fits(tech, 'a task with a guide')
  await expect(dialog.getByText(/^Dev Tech read it /)).toBeVisible({ timeout: 20_000 })
  await techPhone.close()
  await supPhone.close()
})

// Continues: Terminating Cat6 is published, its steps 1. Punch down the pairs, 2. Strip the jacket.
test('tips between techs', async ({ browser }) => {
  test.setTimeout(120_000)
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.clock.install()   // so the 15 minutes can pass
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto('/guides')
  await openGuideFolder(tech)
  await tech.getByRole('link', { name: 'Terminating Cat6', exact: true }).click()
  const tips = section(tech, 'Tips from the crew')
  await expect(tips.getByText('No tips yet.')).toBeVisible()

  // 1. The tech leaves a tip with a photo, pinned to step 2; step 2 says so
  await tips.getByLabel('Your tip').fill('Use the blue punch tool, it seats better')
  await tips.getByLabel('Pin to a step').selectOption({ label: 'Step 2' })
  await tips.locator('input[capture]').setInputFiles(png('tool.png'))
  await tips.getByRole('button', { name: 'Post tip' }).click()
  const tip = tips.getByRole('listitem').filter({ hasText: 'Use the blue punch tool' }).first()
  await expect(tip.getByRole('img', { name: 'Photo tool.png' })).toBeVisible()
  await expect(tip).toContainText('On step 2')
  const step2 = tech.getByRole('listitem').filter({ hasText: 'Strip the jacket' })
  await expect(step2.getByRole('link', { name: '1 tip on this step' })).toBeVisible()
  await expect(tips.getByLabel('Your tip')).toHaveValue('')
  await fits(tech, 'a guide with a tip')

  // 2. The supervisor replies
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto('/guides')
  await openGuideFolder(sup)
  await sup.getByRole('link', { name: 'Terminating Cat6', exact: true }).click()
  const supTips = section(sup, 'Tips from the crew')
  const supTip = supTips.getByRole('listitem').filter({ hasText: 'Use the blue punch tool' }).first()
  await supTip.getByRole('button', { name: 'Reply' }).click()
  await supTip.getByLabel('Your reply').fill('Agreed: the red one dulls fast')
  await supTip.getByRole('button', { name: 'Post reply' }).click()
  const replies = (p: Page) => section(p, 'Tips from the crew').getByRole('list', { name: 'Replies' })
  await expect(replies(sup)).toContainText('Agreed: the red one dulls fast')

  // 3. The tech edits the tip within the 15 minutes; once they pass, Edit is gone
  await tech.reload()
  await expect(replies(tech)).toContainText('Agreed: the red one dulls fast')
  await tip.getByRole('button', { name: 'Edit' }).click()
  await tip.getByLabel('Edit your tip').fill('Use the blue punch tool')
  await tip.getByRole('button', { name: 'Save' }).click()
  await expect(tip).toContainText('edited')
  await expect(tip.getByRole('button', { name: 'Edit' })).toBeVisible()
  await tech.clock.fastForward('16:00')
  await expect(tips.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await expect(tips.getByRole('button', { name: 'Delete' })).toHaveCount(0)

  // 4. The supervisor hides their own reply: the tech no longer sees it, the supervisor sees it greyed
  await replies(sup).getByRole('button', { name: 'Hide' }).click()
  await expect(replies(sup)).toContainText('Hidden by Dev Supervisor')
  await expect(replies(sup).getByRole('button', { name: 'Show' })).toBeVisible()
  await tech.reload()
  await expect(tips.getByText('Use the blue punch tool')).toBeVisible()
  await expect(tips.getByText('Agreed: the red one dulls fast')).toHaveCount(0)
  await techPhone.close()
  await supPhone.close()
})

test('the field teaches the guide', async ({ browser }) => {
  test.setTimeout(180_000)
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)

  // 1. The tech files a report with something the team should know, and a problem with a price in it and a photo
  await tech.goto(`${new URL(tech.url()).pathname}?sheet=report`)
  const dialog = tech.getByRole('dialog')
  await dialog.getByLabel('Hours').fill('6')
  await dialog.getByLabel('What was done', { exact: true }).fill('Pulled the gate drops')
  await dialog.getByLabel(/Anything the team should know\?/).fill('Gate code changed to 7788')
  await dialog.getByRole('button', { name: 'Submit' }).click()
  await expect(dialog.getByText('Report filed.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await tech.getByRole('button', { name: 'Report a problem' }).click()
  await dialog.getByLabel(/What.s wrong\?/).fill('Gate reader dead, a new one is $45')
  await dialog.locator('input[capture]').setInputFiles(png('reader.png'))
  await dialog.getByRole('button', { name: 'Send', exact: true }).click()
  await jobView(tech, 'Info')
  await expect(section(tech, 'Problems and requests').getByRole('list', { name: 'Problems on this job' })).toContainText('Gate reader dead')
  await techPhone.close()

  // 2. The supervisor's From the field lists the team note
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto('/guides')
  await sup.getByRole('link', { name: /From the field/ }).click()
  await expect(sup).toHaveURL(/\/guides\/field$/)
  const crew = section(sup, 'From the crew')
  await expect(crew.getByRole('listitem').filter({ hasText: 'Gate code changed to 7788' })).toContainText('Team note')
  await fits(sup, 'From the field')

  // 3. The supervisor resolves the problem under a category and marks it useful
  await sup.goto('/field/roadblocks')
  const reader = sup.getByRole('list', { name: 'Roadblocks' }).locator(':scope > li').filter({ hasText: 'Gate reader dead' })
  await reader.getByRole('button', { name: 'Resolve' }).click()
  await sup.getByRole('dialog').getByLabel('What was done?').fill('Reset the reader power supply')
  await sup.getByRole('dialog').getByLabel('Category (optional)').selectOption({ label: 'Access control' })
  await sup.getByRole('dialog').getByRole('button', { name: 'Resolve' }).click()
  await expect(sup.getByRole('dialog')).toHaveCount(0)
  await sup.getByRole('combobox', { name: 'Status', exact: true }).first().selectOption('all')
  await reader.getByRole('button', { name: 'Useful for the guide' }).click()
  await expect(reader.getByRole('status')).toHaveText('In From the field')

  // 4. From the field: Start a guide from this; the price is left out with a notice, the photo offered
  await sup.goto('/guides/field')
  const item = crew.getByRole('listitem').filter({ hasText: 'Gate reader dead' })
  await expect(item).toContainText('Fix: Reset the reader power supply')
  await item.getByRole('link', { name: 'Start a guide from this' }).click()
  await expect(sup).toHaveURL(/\/guides\/new\?from=roadblock:/)
  await expect(sup.getByRole('main').getByRole('status')).toHaveText('A price was left out.')
  await expect(sup.getByRole('main')).not.toContainText('$45')
  await expect(sup.getByLabel('Category of a new guide')).toHaveValue('access_control')
  await expect(sup.getByRole('checkbox', { name: 'Use reader.png' })).toBeChecked()
  await fits(sup, 'start a guide from the field')
  const fromUrl = sup.url()
  // the last write (marking it used) is lost once: Retry resumes the same guide, it does not start a second
  let lose = true
  await sup.route('**/rest/v1/guide_queue*', (route) => (lose && route.request().method() === 'POST' ? (lose = false, route.abort()) : route.continue()))
  await sup.getByRole('button', { name: 'Start a new guide' }).click()
  await expect(sup.getByRole('main').getByRole('alert')).toContainText('Not started:')
  await sup.getByRole('main').getByRole('alert').getByRole('button', { name: 'Retry' }).click()

  // 5. The editor opens prefilled, the photo on step 1; published, the item has left the queue
  await expect(sup).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
  await expect(sup.getByLabel('Title')).toHaveValue('Gate reader dead, a new one is')
  await expect(sup.getByLabel('Summary')).toHaveValue('Problem: Gate reader dead, a new one is\nFix: Reset the reader power supply')
  await expect(sup.getByLabel('Step 1', { exact: true })).toHaveValue('Reset the reader power supply')
  await expect(sup.getByRole('listitem').filter({ has: sup.getByLabel('Step 1', { exact: true }) }).getByRole('img', { name: 'Photo reader.png' })).toBeVisible()
  await sup.getByRole('button', { name: 'Publish' }).click()
  await expect(sup).toHaveURL(/\/guides\/[0-9a-f-]+$/)
  await sup.goto('/guides/field')
  await expect(crew.getByRole('listitem').filter({ hasText: 'Gate code changed to 7788' })).toBeVisible()
  await expect(crew.getByRole('listitem').filter({ hasText: 'Gate reader dead' })).toHaveCount(0)
  await sup.goto('/guides/mine')   // the published guide has left My drafts; a second one left by the Retry would be here
  await expect(sup.getByRole('main').getByRole('link', { name: 'New guide' })).toBeVisible()
  await expect(sup.getByRole('main').getByText('Loading…')).toHaveCount(0)
  await expect(sup.getByRole('main').getByText('Gate reader dead, a new one is')).toHaveCount(0)
  await supPhone.close()

  // 6. A tech who opens the link is sent to a blank guide before anything is saved
  const techAgain = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech2 = await techAgain.newPage()
  await tech2.goto('/login')
  await signInTech(tech2)
  await tech2.goto(fromUrl)
  await expect(tech2).toHaveURL(/\/guides\/new$/)
  await expect(tech2.getByRole('heading', { name: 'New guide' })).toBeVisible()
  await techAgain.close()
})

// Review Focus 1, end to end: what a tech's and a supervisor's browser receives from the database while they work.
// Continues: J-1001 has roadblocks, a problem's photo and a task photo; J-1002's task has How to do this; Terminating Cat6 has tips and history.
test('nothing a tech loads names money', async ({ browser }) => {
  test.setTimeout(180_000)
  const api = new URL('/rest/v1/', process.env.NEXT_PUBLIC_SUPABASE_URL!).href
  const moneyKey = /(^|_)(cost|price|cents|markup|margin|sell|rate|budget|total)(_|$)|^labour_hours$/
  const priced = /^(estimate\w*|job_baseline|items|assemblies|guide_links|guide_queue|proposals)$/
  // Q17: a supervisor reads none of the tables that carry labour money
  const labourMoney = /^(estimates|estimate_versions|estimate_lines|estimate_line_components|estimate_labour_rates|job_baseline|labour_classes|proposals|company_settings)$/
  // labour hours and material are a supervisor's (spec section 8): this exact key list is the guard on job_budget
  const budgetKeys = ['estimate_number', 'is_alternate', 'job_id', 'labour_hours', 'material_cost_cents', 'project_title',
    'section_id', 'section_name', 'sort_order', 'version_no']
  // the one dollar figure a tech typed into a roadblock in "the field teaches the guide": roadblock text is not price-checked (stage 3's rule for job text)
  const ownWords = 'a new one is $45'
  const keysOf = (v: unknown): string[] => Array.isArray(v) ? v.flatMap(keysOf)
    : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []
  const record = (p: Page) => {
    const seen: { table: string; body: string }[] = []
    p.on('response', async (res) => {
      if (!res.url().startsWith(api) || res.request().method() === 'OPTIONS') return
      const table = new URL(res.url()).pathname.slice('/rest/v1/'.length)
      seen.push({ table, body: await res.text().catch(() => '') })
    })
    return seen
  }
  // a supervisor is a lead: they read guide_links and guide_queue, but nothing on the guide pages may carry money
  const sweep = (seen: { table: string; body: string }[], who: 'tech' | 'supervisor') => {
    expect(seen.length, `${who}: the sweep saw the database's answers`).toBeGreaterThan(10)
    for (const { table, body } of seen) {
      if (who === 'tech') expect.soft(table, `${who}: a request went to ${table}`).not.toMatch(priced)
      else expect.soft(table, `${who}: a request went to ${table}`).not.toMatch(labourMoney)
      expect.soft(body.replaceAll(ownWords, ''), `${who}: a dollar figure from ${table}`).not.toMatch(/\$\s*[0-9]/)
      let json: unknown = null
      try { json = JSON.parse(body) } catch { /* an empty or non-JSON answer names no key */ }
      if (who === 'supervisor' && table === 'rpc/job_budget') {
        expect.soft([...new Set(keysOf(json))].sort(), `${who}: job_budget returns hours and material only`).toEqual(budgetKeys)
        continue
      }
      expect.soft(keysOf(json).filter((k) => moneyKey.test(k) && !(table === 'tasks' && k === 'progress_total')), `${who}: money keys from ${table}`).toEqual([])
      if (table === 'rpc/search_guides') {
        expect.soft([...new Set(keysOf(json))].sort(), `${who}: search_guides returns guide ids and ranks only`).toEqual(['guide_id', 'rank'])
      }
    }
  }
  // the guide pages every role shares: the library and a search, a guide with tips and history, the editor, My drafts
  const guidePages = async (p: Page) => {
    await p.goto('/guides?q=cat6')
    await p.getByRole('link', { name: 'Terminating Cat6', exact: true }).click()
    await expect(section(p, 'Tips from the crew').getByText('Use the blue punch tool')).toBeVisible()
    await expect(section(p, 'History').getByRole('listitem').first()).toBeVisible()
    await p.waitForLoadState('networkidle')
    await p.getByRole('button', { name: /^(Suggest an edit|Continue my edit)$/ }).click()
    await expect(p).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
    await expect(p.getByLabel('Step 1', { exact: true })).toHaveValue('Punch down the pairs')
    await p.goto('/guides/mine')
    await expect(p.getByRole('main').getByRole('link', { name: /Terminating Cat6/ })).toBeVisible()
    await p.waitForLoadState('networkidle')
  }

  // 1. The tech: home, both jobs, the bell's panel, then the guide pages
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  const techSeen = record(tech)
  await tech.goto('/login')
  await signInTech(tech)
  await expect(section(tech, 'My problems').getByRole('listitem').first()).toBeVisible()
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await jobView(tech, 'Info')
  await expect(section(tech, 'Problems and requests').getByRole('list', { name: 'Problems on this job' })).toContainText('Gate reader dead')
  await jobView(tech, 'Tasks')
  await expect(section(tech, 'My tasks').getByText(/\d photos? on this task/).first()).toBeVisible()
  await tech.waitForLoadState('networkidle')
  await tech.getByRole('navigation').getByRole('link', { name: 'Home' }).click()
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1002/ }).click()
  await expect(section(tech, 'My tasks').getByRole('group', { name: 'How to do this' })).toContainText('Terminating Cat6')
  await tech.waitForLoadState('networkidle')
  await tech.getByRole('navigation').getByRole('button', { name: /^Notifications/ }).click()
  const panel = tech.getByRole('dialog', { name: 'Notifications' })
  await expect(panel.getByRole('listitem').first()).toBeVisible()
  await tech.keyboard.press('Escape')
  await guidePages(tech)
  sweep(techSeen, 'tech')
  await techPhone.close()

  // 2. A supervisor on the same guide pages (shared with the crew): no money there either; on their own field job page and
  // field Tasks, no labour money (Q17)
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  const jobId = (await section(sup, 'Jobs').getByRole('link', { name: /J-1001/ }).getAttribute('href'))!.split('/').pop()
  await sup.waitForLoadState('networkidle')
  const supSeen = record(sup)
  await guidePages(sup)
  await sup.goto(`/field/jobs/${jobId}`)
  await expect(section(sup, 'Budget').locator('tfoot')).toContainText('Total (material only)')
  await sup.waitForLoadState('networkidle')
  await sup.goto('/field/tasks')
  await expect(sup.getByTitle('Budget hours').first()).toBeVisible()
  await sup.waitForLoadState('networkidle')
  expect(supSeen.some((x) => x.table === 'rpc/job_budget'), 'the sweep saw job_budget').toBe(true)
  sweep(supSeen, 'supervisor')

  // 3. Every office address, and the tech's, sends a supervisor to the field app
  for (const path of ['/settings', '/estimates', '/library/items', `/jobs/${jobId}`, '/my']) {
    await sup.goto(path)
    await expect(sup, `${path} lands on /field`).toHaveURL(/\/field$/)
  }
  await supPhone.close()
})
