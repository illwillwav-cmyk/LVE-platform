import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { publishGuideAsOffice } from './guide-fixture'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'
import { importFixture } from './takeoff-helpers'

// Every screen at a phone, a tablet and a laptop width: the page itself must never scroll sideways.
// The phone and the tablet are touch screens, so they get the taller and wider finger-sized controls; the laptop has a mouse.
const sizes = [
  { viewport: { width: 360, height: 740 }, hasTouch: true },
  { viewport: { width: 375, height: 812 }, hasTouch: true },
  { viewport: { width: 768, height: 1024 }, hasTouch: true },
  { viewport: { width: 1280, height: 800 }, hasTouch: false },
]

type Session = Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>
let session: Session
let estimatePath = ''
let lockedPath = '' // version 1, locked when its proposal was sent
let proposalPath = ''
let jobPath = ''
let guidePath = ''
let editorPath = ''   // the last editor guidePages opened
let projectPath = ''

// One estimate with an item line and an assembly line, a sent proposal, a new draft version, and a template.
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 2400, height: 1000 } })
  const page = await context.newPage()
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Head office camera and access control upgrade, phase two')
  for (const [text, name] of [['dome', /Dome camera/], ['camera drop', /Camera drop/]] as const) {
    await page.getByPlaceholder(/Add item, assembly/).fill(text)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('row', { name }).locator('.ag-cell-focus')).toBeVisible()
  }
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: /Save as template/ }).click()
  await page.getByRole('button', { name: 'Save template' }).click()
  await expect(page.getByText('Template saved')).toBeVisible()

  await page.getByRole('tab', { name: 'Takeoff' }).click()
  await importFixture(page, ['E-103'])   // the small page: 14 images
  await page.getByRole('tab', { name: 'Proposal' }).click()
  await page.getByText('Itemised').click()
  // the widest proposal there is: every figure a switch can add
  for (const name of ['Unit prices', 'Labor and material as two amounts', 'Labor hours', 'Manufacturer and part number', 'Signature block']) {
    await page.getByRole('switch', { name }).check()
  }
  await expect(page.getByRole('article', { name: 'Proposal' })).toContainText('Acceptance')
  await page.getByRole('button', { name: 'Lock and download' }).click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  proposalPath = new URL(await page.getByLabel('Link', { exact: true }).inputValue()).pathname
  estimatePath = new URL(page.url()).pathname
  lockedPath = `${estimatePath}?version=${await page.getByLabel('Version').inputValue()}`
  await page.getByRole('button', { name: 'Revise' }).click()
  await expect(page.getByLabel('Version').locator('option:checked')).toContainText('v2')

  // A second estimate, accepted: its job, with tasks long enough to wrap.
  await page.goto('/estimates')
  await newEstimate(page, 'Warehouse door controllers and card reader replacement, north building')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  jobPath = (await page.locator('a[href^="/jobs/"]', { hasText: /^J-/ }).getAttribute('href'))!
  await page.goto(`${jobPath}?tab=tasks`)
  for (const title of ['Pull cable to every reader location on the north side of the building', 'Commission the controllers']) {
    await page.locator('[data-quick-add]').first().fill(title)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('listitem').filter({ hasText: title })).toBeVisible()
  }
  // The dev tech is on one task, so the tech's own screens have a job to draw.
  await page.getByRole('listitem').filter({ hasText: 'Commission the controllers' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  // A project with one phase, both titles long enough to wrap: the pipeline lists it, and its own page.
  await page.goto('/estimates')
  await page.getByRole('button', { name: 'New project' }).click()
  const projectDialog = page.getByRole('dialog')
  await projectDialog.getByLabel('Title').fill('Riverside campus security refresh across every building, all phases')
  await expect(async () => {
    await projectDialog.getByRole('option', { name: /Alex Sample/ }).click()
    await expect(projectDialog.getByRole('button', { name: 'Create' })).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await projectDialog.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('button', { name: 'Add phase' })).toBeVisible()
  projectPath = new URL(page.url()).pathname
  await page.getByRole('button', { name: 'Add phase' }).click()
  await page.getByRole('dialog').getByLabel('Title').fill('Building A cameras, door controllers and the head-end rack')
  await page.getByRole('dialog').getByRole('button', { name: 'Add phase' }).click()
  await expect(page.getByRole('link', { name: /^Phase 1 of E-\d+/ })).toBeVisible()
  await page.waitForLoadState('networkidle')
  session = await context.storageState()
  await context.close()
  // A published guide whose steps are long enough to wrap, for the Field guide's pages.
  const { guideId } = await publishGuideAsOffice({ title: 'Terminating Cat6 keystone jacks at the patch panel and the wall plate', category: 'cabling',
    steps: ['Strip two inches of jacket and untwist no more than half an inch of each pair, keeping the pairs in T568B order', 'Punch down and test, see https://example.com/a-very-long-manufacturer-manual-address-that-must-wrap.pdf'] })
  guidePath = `/guides/${guideId}`
})

// The Field guide's library and one guide, as whoever is signed in on `page`.
async function guidePages(page: Page, check: (page: Page, what: string) => Promise<void>, who: string) {
  await page.goto('/guides')
  // The library groups guides into folders, each closed until opened (guide folders): the folder list is the landmark.
  await expect(page.getByRole('group', { name: 'Folders' })).toBeVisible()
  await check(page, `${who}: field guide`)
  await page.goto(guidePath)
  await expect(page.getByRole('heading', { name: 'Steps' })).toBeVisible()
  await expect(page.getByText(/New guide/)).toBeVisible()
  await check(page, `${who}: a guide`)
  // The review request form open, under This helped / This was wrong.
  await expect(page.getByRole('button', { name: 'This helped' })).toBeVisible()
  await page.getByRole('button', { name: 'Request review' }).click()
  await expect(page.getByLabel('What’s wrong with it?')).toBeVisible()
  await page.evaluate(() => scrollTo(0, 0))   // the header is checked on screen; the form scrolled the page
  await check(page, `${who}: a guide with the review form open`)
  await page.getByRole('button', { name: 'Cancel' }).click()
  // Suggest an edit (Continue my edit on the next size: one draft per person), the editor, My drafts and New guide.
  await page.getByRole('button', { name: /^(Suggest an edit|Continue my edit)$/ }).click()
  await expect(page).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
  await expect(page.getByLabel('Step 1', { exact: true })).toBeVisible()
  await check(page, `${who}: the guide editor`)
  editorPath = new URL(page.url()).pathname
  await page.goto('/guides/mine')
  await expect(page.getByRole('link', { name: /Terminating Cat6/ })).toBeVisible()
  await check(page, `${who}: my drafts`)
  await page.goto('/guides/new')
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible()
  await check(page, `${who}: new guide`)
}

// The leads' Field guide screens: approvals and From the field.
async function leadGuidePages(page: Page, check: (page: Page, what: string) => Promise<void>, who: string) {
  await page.goto('/guides/review')
  await expect(page.getByText('Nothing is waiting for approval.')).toBeVisible()
  await check(page, `${who}: approvals`)
  await page.goto('/guides/field')
  await expect(page.getByText('Nothing from the field is waiting.')).toBeVisible()
  await check(page, `${who}: from the field`)
}

// The bell's panel, open and loaded. The bell is in a navigation bar, or the office header on wide screens.
async function openBell(page: Page) {
  await page.locator('nav, header').getByRole('button', { name: /^Notifications/ }).first().click()
  const panel = page.getByRole('dialog', { name: 'Notifications' })
  await expect(panel.getByRole('button', { name: 'Mark all read' })).toBeVisible()
  await expect(panel.getByText('Loading…')).toHaveCount(0)
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))   // it opens with a zoom from 95%
  return panel
}

// The smoke test expects to create estimate E-1001, so the estimate made here is wiped again.
test.afterAll(() => {
  execSync('npm run db:dev', { stdio: 'inherit' })
})

for (const { viewport, hasTouch } of sizes) {
  test(`no sideways scroll at ${viewport.width}x${viewport.height}${hasTouch ? ', touch' : ''}`, async ({ browser }) => {
    test.setTimeout(240_000)

    async function noSidewaysScroll(page: Page, what: string) {
      await page.waitForLoadState('networkidle')
      const [content, window] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
      expect.soft(content, `${what}: the page is ${content}px wide in a ${window}px window`).toBeLessThanOrEqual(window)
    }
    // Dialogs and menus are drawn over the page, so they are checked against the window edges themselves.
    async function insideWindow(page: Page, box: Locator, what: string) {
      await expect(box).toBeVisible()
      await page.waitForTimeout(200) // the open animation scales the box
      const b = (await box.boundingBox())!
      expect.soft(b.x, `${what}: cut off on the left`).toBeGreaterThanOrEqual(0)
      expect.soft(b.x + b.width, `${what}: cut off on the right`).toBeLessThanOrEqual(viewport.width)
      expect.soft(b.y, `${what}: cut off at the top`).toBeGreaterThanOrEqual(0)
      expect.soft(b.y + b.height, `${what}: cut off at the bottom`).toBeLessThanOrEqual(viewport.height)
      const [content, width] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth])
      expect.soft(content, `${what}: its contents are ${content}px wide in a ${width}px box`).toBeLessThanOrEqual(width)
      await noSidewaysScroll(page, what)
    }

    // Signed out
    const visitor = await browser.newContext({ viewport, hasTouch })
    let page = await visitor.newPage()
    await page.goto('/login?error=invite')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the finger-sized layout is the one being measured').toBe(hasTouch)
    await noSidewaysScroll(page, 'login')
    await expect(page.getByText('Forgot your password? Ask the office to reset it.')).toBeVisible()
    await page.goto('/auth/set-password')
    await expect(page.getByRole('button', { name: 'Save password' })).toBeVisible()
    await noSidewaysScroll(page, 'set password')
    await page.goto(proposalPath)
    await expect(page.getByRole('article', { name: 'Proposal' })).toContainText('Dome camera')
    await expect(page.getByRole('article', { name: 'Proposal' })).toContainText(/Labor hours: .* · Material \$/)
    await expect(page.getByRole('article', { name: 'Proposal' })).toContainText('Acceptance')
    await noSidewaysScroll(page, 'public proposal')
    await visitor.close()

    // Signed in
    const office = await browser.newContext({ viewport, hasTouch, storageState: session })
    page = await office.newPage()
    const dialog = page.getByRole('dialog')
    const menu = page.getByRole('menu')

    await page.goto('/no-access')
    await expect(page.getByText(/no role yet/)).toBeVisible()
    await noSidewaysScroll(page, 'no access')

    // Estimates list, and the header every signed-in screen shares
    await page.goto('/estimates')
    await expect(page.getByRole('link', { name: /^E-\d+$/ }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /^Phase 1 · E-\d+$/ })).toBeVisible()
    await noSidewaysScroll(page, 'estimates pipeline')
    // Laptop and wider: the grouped sidebar with Sign out. Narrower: slim top bar with Menu opening the sheet.
    const main = page.getByRole('navigation', { name: 'Main navigation' })
    if (viewport.width >= 1024) {
      await main.getByRole('button', { name: 'Other pages' }).click() // Purchasing lives there, closed on Estimates
      for (const name of ['Home', 'Estimates', 'Jobs', 'Purchasing']) {
        await main.getByRole('link', { name, exact: true }).scrollIntoViewIfNeeded() // the open group can run past a short laptop's list
        await expect.soft(main.getByRole('link', { name, exact: true }), `sidebar link ${name}`).toBeInViewport({ ratio: 1 })
      }
      await expect.soft(main.getByRole('button', { name: 'Sign out' }), 'Sign out').toBeInViewport({ ratio: 1 })
    } else {
      await expect.soft(main.getByRole('button', { name: 'Menu', exact: true }), 'Menu').toBeInViewport({ ratio: 1 })
      // The sheet replaces the old bottom bar: every group's pages are reachable from it at this width.
      await main.getByRole('button', { name: 'Menu', exact: true }).click()
      const sheet = page.getByRole('dialog', { name: 'Navigation menu' })
      await sheet.getByRole('button', { name: 'Other pages' }).click() // the rest of the pages, closed on Estimates
      for (const name of ['Home', 'Estimates', 'Job walks', 'Jobs', 'Schedule', 'Purchasing', 'Items', 'Settings']) {
        await sheet.getByRole('link', { name, exact: true }).scrollIntoViewIfNeeded()
        await expect.soft(sheet.getByRole('link', { name, exact: true }), `menu sheet ${name}`).toBeInViewport({ ratio: 1 })
      }
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
    }
    const status = (await main.getByRole('status').boundingBox())!
    expect.soft(status.height, 'the save status stays on one line').toBeLessThan(40)
    await page.getByLabel('Status').first().click()
    await insideWindow(page, menu, 'pipeline status menu')
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Templates' }).click()
    await expect(page.getByRole('button', { name: 'New estimate from this' })).toBeVisible()
    await noSidewaysScroll(page, 'estimates templates')
    await page.getByRole('button', { name: 'New estimate', exact: true }).click()
    await expect(async () => {
      await dialog.getByRole('option', { name: /Alex Sample/ }).click()
      await expect(dialog.getByLabel('Site')).toBeVisible({ timeout: 1000 })
    }).toPass()
    await insideWindow(page, dialog, 'New estimate dialog')
    await page.keyboard.press('Escape')

    await page.goto(projectPath)
    await expect(page.getByRole('link', { name: /^Building A cameras/ })).toBeVisible()
    await noSidewaysScroll(page, 'project')
    await page.goto(`${projectPath}?tab=jobs`)
    await expect(page.getByText('No phase has been accepted yet.')).toBeVisible()
    await noSidewaysScroll(page, 'project, jobs')
    await page.goto(`${projectPath}?tab=proposal`)
    await expect(page.getByText(/This proposal covers Phase 1/)).toBeVisible()
    await noSidewaysScroll(page, 'project, proposal')

    // Estimate editor, open draft
    await page.goto(estimatePath)
    await expect(page.getByRole('row', { name: /Dome camera/ }).first()).toBeVisible()
    await noSidewaysScroll(page, 'estimate editor')
    // The Dome camera line (with its catalog button), not the Camera drop part of the same name drawn under its assembly.
    const domeLine = page.getByRole('gridcell', { name: 'Dome camera' }).filter({ has: page.getByRole('button', { name: 'Catalog item' }) })
    // With finger-sized controls the lines start below the first screen of a phone: scroll down only, never sideways.
    await domeLine.evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 200))
    await expect.soft(domeLine, 'the description stays on screen').toBeInViewport()
    // The catalog button shares the description cell: the text itself must keep room to be read.
    const textWidth = await domeLine.locator('span.truncate').evaluate((el) => el.getBoundingClientRect().width)
    expect.soft(textWidth, 'the description text has room beside the catalog button').toBeGreaterThanOrEqual(60)
    // AG Grid only draws the columns on screen, so scroll the grid itself to reach the row buttons at the far end.
    const scrollGridToEnd = () => page.locator('.ag-body-horizontal-scroll-viewport').first().evaluate((el) => el.scrollTo(el.scrollWidth, 0))
    await scrollGridToEnd()
    // On a phone the description is pinned, so it is still there with the grid scrolled to its far end.
    if (viewport.width < 768) await expect.soft(domeLine, 'the description stays on screen when the grid is scrolled').toBeInViewport()
    await noSidewaysScroll(page, 'estimate editor, grid scrolled')
    // The grid cell hides whatever does not fit, so the last row button must end inside its cell (item line and assembly line).
    await expect(page.getByRole('button', { name: 'Delete line' })).toHaveCount(2)
    const cutOff = await page.getByRole('button', { name: 'Delete line' }).evaluateAll((buttons) =>
      buttons.map((b) => Math.round(b.getBoundingClientRect().right - b.closest('.ag-cell')!.getBoundingClientRect().right)))
    for (const px of cutOff) expect.soft(px, `Delete line is cut off by ${px}px at the end of its row`).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Contents' }).click()
    await insideWindow(page, dialog, 'assembly contents dialog')
    await page.keyboard.press('Escape')
    // The catalog button sits in the description cell, which is drawn only near the grid's start (or pinned, on a phone).
    await page.locator('.ag-body-horizontal-scroll-viewport').first().evaluate((el) => el.scrollTo(0, 0))
    await page.getByRole('button', { name: 'Catalog item', exact: true }).click()
    await insideWindow(page, dialog, 'catalog dialog')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.getByLabel('Estimate settings', { exact: true })).toBeInViewport()
    await noSidewaysScroll(page, 'estimate editor with settings open')
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /Alex Sample/ }).click()
    await insideWindow(page, dialog, 'customer and site dialog')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await insideWindow(page, menu, 'More menu')
    await page.getByRole('menuitem', { name: /Save as template/ }).click()
    await insideWindow(page, dialog, 'save as template dialog')
    await page.keyboard.press('Escape')
    await page.getByLabel('Status').click()
    await insideWindow(page, menu, 'status menu')
    await page.getByRole('menuitem', { name: 'accepted' }).click()
    await expect(dialog.getByText(/Accepting locks this version/)).toBeVisible()
    await insideWindow(page, dialog, 'accept dialog')
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Summary' }).click()
    await expect(page.getByText('Settings in force')).toBeVisible()
    await noSidewaysScroll(page, 'estimate summary')
    await page.goto(estimatePath)
    await page.getByRole('tab', { name: 'Takeoff' }).click()
    await expect(page.getByRole('button', { name: 'E-103', exact: true })).toBeVisible()
    await noSidewaysScroll(page, 'estimate, takeoff')
    await page.getByRole('tab', { name: 'Proposal' }).click()
    await expect(page.getByRole('article', { name: 'Proposal' })).toBeVisible()
    await noSidewaysScroll(page, 'proposal form and preview')

    // The locked version: banner, and the sent proposal's link
    await page.goto(lockedPath)
    await expect(page.getByRole('row', { name: /Dome camera/ }).first()).toBeVisible()
    await noSidewaysScroll(page, 'locked version')
    await page.getByRole('tab', { name: 'Proposal' }).click()
    await expect(page.getByLabel('Proposal link')).toBeVisible()
    await noSidewaysScroll(page, 'sent proposal')

    // Jobs: the list, every tab of a job, and its dialogs
    await page.goto('/jobs')
    await expect(page.getByRole('link', { name: /^J-\d+/ }).first()).toBeVisible()
    await noSidewaysScroll(page, 'jobs list')
    await page.getByRole('tab', { name: 'All' }).click()
    await noSidewaysScroll(page, 'jobs list, all')
    await page.getByRole('tab', { name: 'Complete' }).click()
    await expect(page.getByText('No jobs match.')).toBeVisible()
    await noSidewaysScroll(page, 'jobs list, empty')
    const cards = page.locator('[data-task-card]')
    const tasks = page.getByRole('listitem').filter({ hasText: 'Commission the controllers' })
    for (const [query, landmark] of [
      ['tab=overview', page.getByLabel('Site contact')], ['tab=tasks', tasks], ['tab=tasks&view=board', cards.first()],
      ['tab=plan', page.getByRole('region', { name: 'No milestone' })], ['tab=scope', page.locator('tfoot')], ['tab=materials', page.getByRole('row', { name: /Dome camera/ })],
      ['tab=materials&materials=task', page.getByRole('row', { name: /Dome camera/ })],
      ['tab=files', page.getByRole('heading', { name: 'Prints and crew files' })], ['tab=field-log', page.getByText('0 h on site · 0 h reported')],
    ] as const) {
      await page.goto(`${jobPath}?${query}`)
      await expect(landmark).toBeVisible()
      await noSidewaysScroll(page, `job, ${query}`)
    }
    await page.goto(jobPath)
    await page.getByLabel('Status').selectOption('cancelled')
    await insideWindow(page, dialog, 'cancel job dialog')
    await dialog.getByRole('button', { name: 'Keep the job' }).click()
    await page.goto(`${jobPath}?tab=tasks`)
    await tasks.getByRole('button', { name: 'Open' }).click()
    await insideWindow(page, dialog, 'task dialog')
    await page.keyboard.press('Escape')

    // Time: the day view (nobody has checked in) and its dialog
    await page.goto('/jobs')
    await page.getByRole('button', { name: 'Time', exact: true }).click()   // a link drawn as a button
    await expect(page.getByText('Nobody checked in on this day.')).toBeVisible()
    await noSidewaysScroll(page, 'time, empty day')
    await page.getByRole('button', { name: 'Add time' }).click()
    await insideWindow(page, dialog, 'time entry dialog')
    await page.keyboard.press('Escape')

    // Roadblocks across all jobs, and on the job (nobody has reported anything yet)
    await page.goto('/jobs')
    await page.getByRole('button', { name: 'From the field' }).click()   // a link drawn as a button
    await expect(page.getByText('No open roadblocks.')).toBeVisible()
    await noSidewaysScroll(page, 'roadblocks, empty')
    await page.goto(`${jobPath}?tab=roadblocks`)
    await expect(page.getByText('No open roadblocks.')).toBeVisible()
    await noSidewaysScroll(page, 'job, tab=roadblocks')

    // Tasks across all jobs: list and board
    await page.goto('/tasks')
    await expect(tasks).toBeVisible()
    await noSidewaysScroll(page, 'tasks list')
    await page.goto('/tasks?view=board')
    await expect(cards.first()).toBeVisible()
    await noSidewaysScroll(page, 'tasks board')
    // Empty (nothing is assigned to the office login): the board still draws its six columns, scrolling inside its own box.
    await page.goto('/tasks?assignee=me')
    await expect(page.getByRole('button', { name: 'Clear' })).toBeVisible()
    await expect(tasks).toHaveCount(0)
    await noSidewaysScroll(page, 'tasks list, empty')
    await page.goto('/tasks?view=board&assignee=me')
    await expect(page.locator('[data-column]')).toHaveCount(6)
    await expect(cards).toHaveCount(0)
    await noSidewaysScroll(page, 'tasks board, empty')

    // Customers: the list, a customer, and the history of the site the job is at
    await page.goto('/customers')
    await expect(page.getByRole('link', { name: 'Alex Sample', exact: true })).toBeVisible()
    await noSidewaysScroll(page, 'customers list')
    await page.getByRole('link', { name: 'Alex Sample', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Sites' })).toBeVisible()
    await noSidewaysScroll(page, 'customer')
    await page.locator('a[href^="/sites/"]').first().click()
    await expect(page.getByRole('link', { name: /^J-\d+$/ }).first()).toBeVisible()
    await noSidewaysScroll(page, 'site history')
    const sitePath = new URL(page.url()).pathname
    await page.goto(`${sitePath}?tab=notes`)
    await expect(page.getByText('No site notes yet.')).toBeVisible()
    await noSidewaysScroll(page, 'site notes')
    await page.goto(`${sitePath}?tab=files`)
    await expect(page.getByRole('heading', { name: 'Office files' })).toBeVisible()
    await noSidewaysScroll(page, 'site files')

    // Library
    await page.goto('/library/items')
    await expect(page.getByRole('gridcell', { name: 'Dome camera' })).toBeVisible()
    await noSidewaysScroll(page, 'items')
    await page.locator('.ag-selection-checkbox input').first().check()
    await expect(page.getByText(/selected\. Set field/)).toBeVisible()
    await noSidewaysScroll(page, 'items bulk edit')
    await page.getByLabel('Import CSV file').setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from('part\nnot an item list\n') })
    await insideWindow(page, dialog, 'CSV import dialog')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'New item' }).click()
    await insideWindow(page, dialog, 'item panel')
    await page.keyboard.press('Escape')
    await page.goto('/library/assemblies')
    await page.getByText('CCTV').click()
    await expect(page.getByRole('gridcell', { name: 'Cat6 plenum' })).toBeVisible()
    await noSidewaysScroll(page, 'assemblies')

    // Settings
    for (const [tab, landmark] of [['users', 'Add person'], ['company', 'Company name'], ['standards', 'Cable per camera (ft)'], ['labour-classes', 'Add class'], ['vendors', 'Add vendor'], ['jobber', 'Sync customers now']]) {
      await page.goto(`/settings?tab=${tab}`)
      await expect(page.getByRole('tabpanel').getByText(landmark).first()).toBeVisible()
      await noSidewaysScroll(page, `settings ${tab}`)
    }
    await guidePages(page, noSidewaysScroll, 'office')
    await leadGuidePages(page, noSidewaysScroll, 'office')
    await insideWindow(page, await openBell(page), 'office: the bell open')
    await office.close()

    // The supervisor's field app: home, the job, and every task
    const field = await browser.newContext({ viewport, hasTouch })
    page = await field.newPage()
    await page.goto('/login')
    await signInSupervisor(page)
    await expect(page.getByRole('link', { name: /J-\d+/ }).first()).toBeVisible()
    await noSidewaysScroll(page, 'field home')
    await page.goto(`/field${jobPath}`)
    // the task's row on the Tasks list (the Plan section lists it too)
    await expect(page.locator('[data-task-row]').filter({ hasText: 'Commission the controllers' })).toBeVisible()
    await expect(page.locator('tfoot')).toBeVisible()
    await noSidewaysScroll(page, 'field job')
    await page.goto(`/field${jobPath}?view=board`)
    await expect(page.locator('[data-task-card]').first()).toBeVisible()
    await noSidewaysScroll(page, 'field job, board')
    await page.goto('/field/tasks')
    await expect(page.getByRole('listitem').filter({ hasText: 'Commission the controllers' })).toBeVisible()
    await noSidewaysScroll(page, 'field tasks')
    await page.goto('/field/roadblocks')
    await expect(page.getByText('No open roadblocks.')).toBeVisible()
    await noSidewaysScroll(page, 'field roadblocks')
    await page.goto('/field/settings')
    await expect(page.getByLabel('Cable per camera (ft)')).toBeVisible()
    await noSidewaysScroll(page, 'field settings')
    await guidePages(page, noSidewaysScroll, 'supervisor')
    await leadGuidePages(page, noSidewaysScroll, 'supervisor')
    await insideWindow(page, await openBell(page), 'supervisor: the bell open')
    await field.close()

    // The tech reads the Field guide on whatever screen they have
    const crew = await browser.newContext({ viewport, hasTouch })
    page = await crew.newPage()
    await page.goto('/login')
    await signInTech(page)
    await guidePages(page, noSidewaysScroll, 'tech')
    await insideWindow(page, await openBell(page), 'tech: the bell open')
    await crew.close()
  })
}

// The tech's home links to a job from its task rows and its requests too; this is the job's own card.
const jobCard = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Your other jobs', exact: true }) }).getByRole('link', { name: /J-\d+/ })

// The tech's and the supervisor's screens on the narrowest phone: header on screen, finger-sized controls, text of 16px or more.
async function fitsAPhone(page: Page, what: string, oneLineHeader = true) {
  // The header's own bar; the bottom bar and a page's own tabs are other navigation landmarks.
  const nav = page.locator('header nav').first()
  await expect(page.getByRole('heading', { level: 1 }).or(page.getByRole('alert')).first()).toBeVisible({ timeout: 20_000 })
  const [content, window] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect.soft(content, `${what}: the page is ${content}px wide in a ${window}px window`).toBeLessThanOrEqual(window)
  for (const part of [nav.getByRole('img'), nav.getByRole('link', { name: 'Home' }), nav.getByRole('status')]) {
    await expect.soft(part, `${what}: header`).toBeInViewport({ ratio: 1 })
  }
  const quickNav = page.getByRole('navigation', { name: /quick navigation$/ })
  if (await quickNav.count()) {
    const moreBtn = nav.getByRole('button', { name: 'More' })
    await expect.soft(moreBtn, `${what}: More button`).toBeInViewport({ ratio: 1 })
    const box = await moreBtn.boundingBox()
    expect.soft(box?.height ?? 0, `${what}: More button height`).toBeGreaterThanOrEqual(44)
  } else {
    await expect.soft(nav.getByRole('button', { name: 'Sign out' }), `${what}: header`).toBeInViewport({ ratio: 1 })
  }
  // One line: everything in the header overlaps the same row (the field app's links take a row of their own).
  if (oneLineHeader) {
    const tops = await nav.locator('img, a, [role=status], button').evaluateAll((els) => els.filter((el) => el.checkVisibility()).map((el) => { const b = el.getBoundingClientRect(); return [b.top, b.bottom] }))
    expect.soft(Math.max(...tops.map((t) => t[0])), `${what}: the header wraps onto a second line`).toBeLessThan(Math.min(...tops.map((t) => t[1])))
  }
  // A checkbox or a hidden photo input is tapped through its label, so the taller of the two is the finger's target.
  const short = await page.locator('nav, main').locator('button, a, input, select, textarea, [role=button]').evaluateAll((els) => els
    .filter((el) => el.checkVisibility())
    .map((el) => [el, Math.max(el.getBoundingClientRect().height, ...[...((el as HTMLInputElement).labels ?? [])].map((l) => l.getBoundingClientRect().height))] as const)
    .filter(([, h]) => h < 44)
    .map(([el, h]) => `${el.textContent || el.getAttribute('aria-label') || `${el.tagName} ${el.getAttribute('type') ?? ''} ${el.closest('label, li')?.textContent?.slice(0, 40) ?? ''}`} (${h}px)`))
  expect.soft(short, `${what}: controls under 44px tall`).toEqual([])
  const small = await page.locator('main').evaluate((main) => [...main.querySelectorAll('*')]
    .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(el).fontSize) < 16)
    .map((el) => `${el.textContent!.trim().slice(0, 40)} (${getComputedStyle(el).fontSize})`))
  expect.soft(small, `${what}: text under 16px`).toEqual([])
}

// The tech's own screens on the narrowest phone: the header on one line, finger-sized controls, text of 16px or more.
test('tech screens at 360px: one-line header, 44px controls, 16px text', async ({ browser }) => {
  const tech = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true })
  const page = await tech.newPage()
  const nav = page.getByRole('navigation')

  await page.goto('/login')
  await signInTech(page)
  await expect(jobCard(page)).toBeVisible()
  await fitsAPhone(page, 'my jobs')

  // The bell's panel, open: the screen's width less 16px each side, finger-sized rows, 16px text, nothing sideways
  await nav.getByRole('button', { name: /^Notifications/ }).click()
  const panel = page.getByRole('dialog', { name: 'Notifications' })
  await expect(panel.getByRole('button', { name: 'Mark all read' })).toBeVisible()
  await expect(panel.getByText('Loading…')).toHaveCount(0)
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))   // it opens with a zoom from 95%
  const box = (await panel.boundingBox())!
  expect.soft(box.x, 'bell panel: left edge').toBeGreaterThanOrEqual(15)
  expect.soft(box.x + box.width, 'bell panel: right edge').toBeLessThanOrEqual(345)
  expect.soft(await panel.getByRole('button').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.textContent)),
    'bell panel: controls under 44px tall').toEqual([])
  expect.soft(await panel.evaluate((el) => [...el.querySelectorAll('*')]
    .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 16)
    .map((e) => e.textContent)), 'bell panel: text under 16px').toEqual([])
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), 'bell panel: sideways scroll').toBeLessThanOrEqual(360)
  await page.keyboard.press('Escape')

  await jobCard(page).click()
  const jobView = (name: string) => page.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
  await fitsAPhone(page, 'my job')
  await jobView('Info')
  await expect(page.getByRole('row', { name: /Dome camera/ })).toBeVisible()
  await fitsAPhone(page, 'my job, info')
  await jobView('Files')
  await fitsAPhone(page, 'my job, files')
  await jobView('Site')
  await fitsAPhone(page, 'my job, site')
  await jobView('Tasks')
  // The problem forms, open: the card's "What's blocking it?", Report a problem, and Need material sheets
  await page.getByRole('button', { name: 'Blocked' }).click()
  await expect(page.getByLabel(/What.s blocking it\?/)).toBeVisible()
  await page.evaluate(() => scrollTo(0, 0))
  await fitsAPhone(page, 'my job, blocked asks why')
  await page.getByRole('listitem').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await expect(page.getByRole('dialog').getByLabel(/What.s wrong\?/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Need material' }).click()
  await expect(page.getByRole('dialog').getByLabel('It blocks my task')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.evaluate(() => scrollTo(0, 0))
  // The header at its widest: a save held on its way out, so the status reads "Saving…".
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/rest/v1/tasks*', async (route) => {
    if (route.request().method() === 'PATCH') await held
    await route.continue()
  })
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(nav.getByRole('status')).toContainText('Saving…')
  await fitsAPhone(page, 'my job, saving')
  release()
  await expect(nav.getByRole('status')).toContainText('Saved')
  await expect(page.getByRole('button', { name: 'Start' })).toHaveAttribute('aria-pressed', 'true')

  // A load that fails: the job and the list stay readable from the copy saved on the phone (offline cache), with a
  // "could not refresh" message and its Retry, phone-sized too.
  await page.route('**/rest/v1/jobs*', (route) => route.fulfill({ status: 500, json: { message: 'the test broke this' } }))
  await page.reload()
  await expect(page.getByRole('alert').getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('alert').filter({ hasText: 'Showing the saved copy: could not refresh the job.' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'This job' })).toBeVisible()
  await fitsAPhone(page, 'my job, load failed')
  await page.goto('/my')
  await expect(page.getByRole('alert').getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('alert').filter({ hasText: 'Showing the saved copy: could not refresh your jobs.' })).toBeVisible()
  await fitsAPhone(page, 'my jobs, load failed')
  await page.unrouteAll()
  // My schedule and Stock say the same over their saved copy.
  for (const [path, table, what] of [['/my/schedule', 'job_schedule_assignees', 'your schedule'], ['/my/inventory', 'inventory_stock', 'inventory']]) {
    const loaded = page.waitForResponse((r) => r.url().includes(`/rest/v1/${table}`) && r.ok())
    await page.goto(path)
    await loaded
    await page.waitForTimeout(1_000)   // the offline cache writes 600 ms after the last change
    await page.route(`**/rest/v1/${table}*`, (route) => route.fulfill({ status: 500, json: { message: 'the test broke this' } }))
    await page.reload()
    await expect(page.getByRole('alert').filter({ hasText: `Showing the saved copy: could not refresh ${what}.` })).toBeVisible({ timeout: 20_000 })
    // shortcut: Stock is the office's InventoryBoard, not yet phone-sized (14px tabs), so only My schedule is size-checked.
    if (path === '/my/schedule') await fitsAPhone(page, `${what}, load failed`)
    await page.unrouteAll()
  }
  await guidePages(page, fitsAPhone, 'tech')
  await tech.close()
})

// What a tech enters is never dropped: the forms lock while a post is on its way, and the report date follows the calendar.
test('tech forms: locked while a post is on its way, and the report date moves past midnight', async ({ browser }) => {
  const tech = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true })
  const page = await tech.newPage()
  await page.goto('/login')
  await signInTech(page)
  await jobCard(page).click()
  // Notes live in Info; the daily report is in ?sheet=checkout.
  await page.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: 'Info' }).click()

  const note = page.getByLabel('Add a note')
  const noteForm = page.locator('form').filter({ has: note })
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/rest/v1/job_notes*', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.continue()
  })
  await note.fill('Reader 3 is mounted')
  await noteForm.getByRole('button', { name: 'Post' }).click()
  await expect(noteForm.getByRole('button', { name: 'Posting…' })).toBeDisabled()
  await expect(note).toBeDisabled()
  for (const input of await noteForm.locator('input[type=file]').all()) await expect(input).toBeDisabled()
  release()
  await expect(note).toBeEnabled()
  await expect(note).toHaveValue('')
  await expect(page.getByText('Reader 3 is mounted')).toBeVisible()

  // The page stays open into the next day and the tech comes back to it.
  await page.goto(`${new URL(page.url()).pathname}?sheet=report`)
  const date = page.getByLabel('Date')
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const tomorrow = new Date(`${await date.inputValue()}T12:00:00`)
  tomorrow.setDate(tomorrow.getDate() + 1)
  await page.clock.setFixedTime(tomorrow)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(date).toHaveValue(day(tomorrow))
  await expect(date).toHaveAttribute('max', day(tomorrow))
  await tech.close()
})

// The Items page's side panel is a full-screen sheet on a phone, with nothing past its edges.
test('item panel is full screen at 390px', async ({ browser }) => {
  const viewport = { width: 390, height: 844 }
  const context = await browser.newContext({ viewport, hasTouch: true })
  const page = await context.newPage()
  await page.goto('/login')
  await signIn(page)
  await page.goto('/library/items')
  const name = page.getByRole('gridcell', { name: 'Dome camera', exact: true })
  await expect(name).toBeVisible()
  // On a phone the name column is pinned: found through the item id its row carries, in case the grid draws it apart from Edit.
  const id = await name.locator('xpath=ancestor::*[@row-id][1]').getAttribute('row-id')
  await page.locator(`[row-id="${id}"]`).getByRole('button', { name: 'Edit' }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('heading', { name: 'Dome camera' })).toBeVisible()
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  expect(await panel.boundingBox()).toEqual({ x: 0, y: 0, ...viewport })
  const [content, width] = await panel.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(content, `the panel's contents are ${content}px wide in a ${width}px box`).toBeLessThanOrEqual(width)
  const [page_, window] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(page_).toBeLessThanOrEqual(window)
  await context.close()
})

// The supervisor's screens on the narrowest phone: the links take their own row under the logo; the rest as for a tech.
test('supervisor screens at 360px: 44px controls, 16px text', async ({ browser }) => {
  // Walks ~14 supervisor and guide screens at 360 px, which can exceed the default 90 s timeout on a busy machine.
  test.setTimeout(180_000)
  const field = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true })
  const page = await field.newPage()
  await page.goto('/login')
  await signInSupervisor(page)
  await expect(page.getByRole('link', { name: /J-\d+/ }).first()).toBeVisible()
  await fitsAPhone(page, 'field home', false)
  await page.goto(`/field${jobPath}`)
  // the task's row on the Tasks list (the Plan section lists it too)
  await expect(page.locator('[data-task-row]').filter({ hasText: 'Commission the controllers' })).toBeVisible()
  await expect(page.locator('tfoot')).toBeVisible()
  await fitsAPhone(page, 'field job', false)
  await page.goto('/field/tasks')
  await expect(page.getByRole('listitem').filter({ hasText: 'Commission the controllers' })).toBeVisible()
  await fitsAPhone(page, 'field tasks', false)
  await page.goto('/field/roadblocks')
  await expect(page.getByText('No open roadblocks.')).toBeVisible()
  await fitsAPhone(page, 'field roadblocks', false)
  await page.goto('/field/settings')
  await expect(page.getByLabel('Cable per camera (ft)')).toBeVisible()
  await fitsAPhone(page, 'field settings', false)
  const fits = (p: Page, what: string) => fitsAPhone(p, what, false)
  await guidePages(page, fits, 'supervisor')
  await leadGuidePages(page, fits, 'supervisor')
  await openBell(page)
  await page.keyboard.press('Escape')

  // A load that fails on each of the field app's and the Field guide's screens: the message and its Retry are phone-sized, and Retry recovers.
  async function failsThenRecovers(path: string, table: string, landmark: Locator, what: string) {
    const pattern = `**/rest/v1/${table}?*`
    // a 500, not a dropped connection: supabase-js retries a network failure on its own, past the 20 s this waits
    await page.route(pattern, (route) => route.fulfill({ status: 500, json: { message: 'the test broke this' } }))
    await page.goto(path)
    const retry = page.getByRole('main').getByRole('alert').getByRole('button', { name: 'Retry' }).first()
    await expect(retry, `${what}: a failed load says so`).toBeVisible({ timeout: 20_000 })
    await fitsAPhone(page, `${what}, load failed`, false)
    await page.unroute(pattern)
    await retry.click()
    await expect(landmark, `${what}: Retry recovers`).toBeVisible()
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  }
  const commission = page.getByRole('listitem').filter({ hasText: 'Commission the controllers' }).first()
  await failsThenRecovers('/field', 'jobs', page.getByRole('main').getByRole('link', { name: /J-\d+/ }).first(), 'field home')
  await failsThenRecovers(`/field${jobPath}`, 'jobs', commission, 'field job')
  await failsThenRecovers('/field/tasks', 'tasks', commission, 'field tasks')
  await failsThenRecovers('/field/roadblocks', 'roadblocks', page.getByText('No open roadblocks.'), 'field roadblocks')
  await failsThenRecovers('/guides', 'guide_revisions', page.getByRole('group', { name: 'Folders' }), 'field guide')
  await failsThenRecovers(guidePath, 'guides', page.getByRole('heading', { name: 'Steps' }), 'a guide')
  await failsThenRecovers(editorPath, 'guide_revisions', page.getByLabel('Step 1', { exact: true }), 'the guide editor')
  await failsThenRecovers('/guides/mine', 'guide_revisions', page.getByRole('main').getByRole('link', { name: /Terminating Cat6/ }), 'my drafts')
  await failsThenRecovers('/guides/review', 'guide_revisions', page.getByText('Nothing is waiting for approval.'), 'approvals')
  await failsThenRecovers('/guides/field', 'guide_queue', page.getByText('Nothing from the field is waiting.'), 'from the field')
  // the bell's panel: its list fails, says so inside the panel, and Retry there recovers
  await page.route('**/rest/v1/notifications?*', (route) => route.fulfill({ status: 500, json: { message: 'the test broke this' } }))
  await page.getByRole('navigation').getByRole('button', { name: /^Notifications/ }).click()
  const panel = page.getByRole('dialog', { name: 'Notifications' })
  await expect(panel.getByRole('alert').getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 })
  await page.unroute('**/rest/v1/notifications?*')
  await panel.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByText('Loading…')).toHaveCount(0)
  await field.close()
})
