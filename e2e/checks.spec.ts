import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn } from './helpers'

// One estimate shared by the tests, in order.
test.describe.configure({ mode: 'serial' })

// Later specs expect job J-1001 next, so the jobs accepted here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))
let estimateUrl = ''

const panel = (page: Page) => page.getByRole('complementary', { name: 'Checks' })
const checkRow = (page: Page, text: string | RegExp) => panel(page).getByRole('listitem').filter({ hasText: text })

async function openEstimate(page: Page) {
  await page.goto('/login')
  await signIn(page)
  await page.goto(estimateUrl)
  await expect(page.getByLabel('Estimate totals')).toBeVisible()
}

async function openChecks(page: Page) {
  const button = page.getByRole('button', { name: /^Checks \(\d+\)$/ })
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await expect(panel(page)).toBeVisible()
}

async function typeQuantity(page: Page, row: ReturnType<Page['getByRole']>, value: string) {
  await row.locator('[col-id="quantity"]').dblclick()
  await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
}

test('a camera with no cable is checked, fixed, ignored and comes back', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Checks')
  estimateUrl = page.url()

  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const camera = page.getByRole('row', { name: /Dome camera/ })
  await expect(camera.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')

  await expect(camera.locator('[col-id="warning"] [title]')).toHaveAttribute('title', /Camera: 12 of 12 without a cable run/)
  await expect(page.getByLabel('Estimate totals').getByRole('button', { name: /^Checks \(\d+\)$/ })).toBeVisible()

  // Fix opens the section's add-line box on the cable items, with the standard's feet.
  await openChecks(page)
  await checkRow(page, 'Camera: 12 of 12 without a cable run').getByRole('button', { name: 'Fix' }).click()
  await expect(page.getByRole('option', { name: /Cat6 plenum/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /Dome camera/ })).toHaveCount(0)
  await expect(page.getByLabel('Quantity of the new line')).toHaveValue('1800')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option', { name: /Cat6 plenum/ })).toHaveCount(0)
  await expect(page.getByRole('row', { name: /Cat6 plenum/ })).toHaveCount(0)

  // Ignored here: gone from the list until it gets worse.
  await checkRow(page, 'Camera: 12 of 12 without a cable run').getByRole('button', { name: 'Ignore here' }).click()
  await expect(checkRow(page, 'Camera: 12 of 12')).toHaveCount(0)
  await expect(panel(page).getByText('Ignored (1)')).toBeVisible()

  await typeQuantity(page, camera, '20')
  await expect(checkRow(page, 'Camera: 20 of 20 without a cable run')).toBeVisible()
  await expect(page.getByText(/Couldn.t/)).toHaveCount(0)

  // Ignored again at the worse number: the saved row is updated, not refused, and stays ignored after a reload.
  await checkRow(page, 'Camera: 20 of 20 without a cable run').getByRole('button', { name: 'Ignore here' }).click()
  await expect(checkRow(page, 'Camera: 20 of 20')).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  await expect(page.getByText(/Couldn.t/)).toHaveCount(0)
  await page.reload()
  await openChecks(page)
  await expect(checkRow(page, 'Camera: 20 of 20')).toHaveCount(0)
  await panel(page).getByText('Ignored (1)').click()
  await panel(page).getByRole('button', { name: 'Show again' }).click()
  await expect(checkRow(page, 'Camera: 20 of 20 without a cable run')).toBeVisible()
})

test('the panel never says "No open checks" when the checks could not load', async ({ page }) => {
  // A 400, which the client does not retry itself (it does a network error), so only the query's 3 retries run.
  await page.route('**/rest/v1/check_rules*', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"test"}' }))
  await openEstimate(page)
  const button = page.getByLabel('Estimate totals').getByRole('button', { name: 'Checks', exact: true })
  await button.click()
  await expect(panel(page).getByRole('alert')).toContainText('Could not load the checks.', { timeout: 20_000 }) // after the query's retries
  await expect(panel(page).getByText('No open checks.')).toHaveCount(0)
  await page.unroute('**/rest/v1/check_rules*')
  await panel(page).getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('button', { name: /^Checks \(\d+\)$/ })).toBeVisible()
  await expect(checkRow(page, 'Camera: 20 of 20 without a cable run')).toBeVisible()
})

test('the Qty hint shows the house standard', async ({ page }) => {
  await openEstimate(page)
  await page.getByPlaceholder(/Add item, assembly/).fill('Cat6')
  await page.keyboard.press('Enter')
  const cable = page.getByRole('row', { name: /Cat6 plenum/ })
  await expect(cable.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type('0')
  await page.keyboard.press('Enter')

  await openChecks(page)
  await expect(checkRow(page, 'Camera: 20 of 20 without a cable run')).toBeVisible()
  const hint = cable.locator('[col-id="quantity"]').getByRole('button', { name: 'Standard: 150 ft per camera = 3,000 ft' })
  await expect(hint).toHaveAttribute('title', 'Use this quantity')
  await hint.click()
  await expect(cable.locator('[col-id="quantity"]')).toHaveText('3000')
  await expect(checkRow(page, 'Camera: 20 of 20')).toHaveCount(0)

  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('row', { name: /Cat6 plenum/ }).locator('[col-id="quantity"]')).toHaveText('3000')
})

test('uses existing cabling silences cable runs', async ({ page }) => {
  await openEstimate(page)
  await page.getByRole('button', { name: 'Add section' }).click()
  const section = page.getByRole('region', { name: 'New section' })
  await section.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const camera = section.getByRole('row', { name: /Dome camera/ })
  await expect(camera.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')

  await openChecks(page)
  const existing = section.getByLabel('Uses existing cabling')
  await expect(existing).not.toBeChecked()
  await expect(checkRow(page, 'Camera: 2 of 2 without a cable run')).toBeVisible()
  await existing.check()
  await expect(checkRow(page, 'Camera: 2 of 2')).toHaveCount(0)

  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('region', { name: 'New section' }).getByLabel('Uses existing cabling')).toBeChecked()
})

async function addLine(page: Page, search: string, row: RegExp, quantity: string) {
  await page.getByPlaceholder(/Add item, assembly/).fill(search)
  await page.keyboard.press('Enter')
  const line = page.getByRole('row', { name: row })
  await expect(line.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type(quantity)
  await page.keyboard.press('Enter')
  await expect(line.locator('[col-id="quantity"]')).toHaveText(quantity)
}

let boxesUrl = ''
const openChecksBox = (page: Page) => page.getByRole('dialog').getByRole('region', { name: 'Open checks' })

test('the send box lists open checks and still sends', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Boxes')
  boxesUrl = page.url()
  await addLine(page, 'dome', /Dome camera/, '4')
  await addLine(page, 'Misc', /Misc/, '1')    // a free-text line at $0.00, so the send box opens

  await page.getByRole('tab', { name: 'Proposal' }).click()
  await page.getByRole('button', { name: 'Lock and download' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Send with $0.00 lines?' })).toBeVisible()
  // Only money checks (rules 23-26) go in the send box; the open cable-run check stays in the Checks panel.
  await expect(openChecksBox(page)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Send anyway' }).click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
})

test('the send box stops for a money check and Fix goes to the line', async ({ page }) => {   // audit #5
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Money box')
  await addLine(page, 'Cat6', /Cat6 plenum/, '10')    // under 50 ft of cable: per box or per foot? (rule 26)

  await page.getByRole('tab', { name: 'Proposal' }).click()
  await page.getByRole('button', { name: 'Lock and download' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Check the money before sending' })).toBeVisible()
  const check = openChecksBox(page).getByRole('listitem').filter({ hasText: 'Cable quantity under 50 ft: per box or per foot?' })
  await expect(check).toBeVisible()
  await check.getByRole('button', { name: 'Fix' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('row', { name: /Cat6 plenum/ }).locator('[col-id="quantity"].ag-cell-focus')).toBeVisible()
  await expect(page.getByLabel('Status')).not.toContainText(/sent/i)
})

test('the accept box lists open checks and still accepts', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(boxesUrl)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(openChecksBox(page).getByRole('listitem').filter({ hasText: 'Camera: 4 of 4 without a cable run' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(/Accepted\. Job J-\d+ created\./)).toBeVisible()
})

test('a failing check load never blocks accepting', async ({ page }) => {   // Review Focus 7
  await page.route('**/rest/v1/check_rules*', (r) => r.abort())
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Boxes, no checks')
  await addLine(page, 'dome', /Dome camera/, '4')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('p', { hasText: 'Accepted value' })).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(openChecksBox(page)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(/Accepted\. Job J-\d+ created\./)).toBeVisible()
})

test('Fix on an assembly component\'s price opens the assembly\'s contents', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Assembly fix')
  await addLine(page, 'Camera drop', /Camera drop/, '1')
  await page.getByRole('row', { name: /Camera drop/ }).getByRole('button', { name: 'Contents' }).click()
  const contents = page.getByRole('dialog', { name: 'Camera drop contents' })
  const dome = contents.getByRole('row', { name: /Dome camera/ })
  await dome.locator('[col-id="unit_cost_cents"]').dblclick()
  await expect(contents.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('1000')
  await page.keyboard.press('Enter')
  await expect(dome.locator('[col-id="unit_cost_cents"]')).toHaveText('$1,000.00')
  await page.keyboard.press('Escape')
  await expect(contents).toHaveCount(0)

  await openChecks(page)
  await checkRow(page, /Unit cost \$1,000\.00 is over 3×/).getByRole('button', { name: 'Fix' }).click()
  await expect(page.getByRole('dialog', { name: 'Camera drop contents' })).toBeVisible()
  await page.keyboard.press('Escape')

  // A Fix for a type no catalogue item has yet says so, rather than opening an empty list.
  await checkRow(page, /^NVR channels/).getByRole('button', { name: 'Fix' }).click()
  await expect(page.getByText(/No catalogue items are typed as .+ yet\. Type and confirm them in Items/)).toBeVisible()
})

// Last in the file: it ends by turning rule 1 back on through Settings → Checks, as later tests need it on.
test('turn off for all estimates', async ({ page }) => {
  await openEstimate(page)
  const section = page.getByRole('region', { name: 'New section' })
  await section.getByLabel('Uses existing cabling').uncheck()
  await openChecks(page)
  const row = checkRow(page, 'Camera: 2 of 2 without a cable run')
  await expect(row).toBeVisible()
  // Undo puts it straight back; turned off again, it stays off.
  await row.getByRole('button', { name: 'Turn off for all estimates' }).click()
  await expect(checkRow(page, /Camera: \d+ of \d+ without a cable run/)).toHaveCount(0)
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Rule 1 turned off for all estimates.' }).getByRole('button', { name: 'Undo' }).click()
  await expect(row).toBeVisible()
  await page.waitForLoadState('networkidle')
  await row.getByRole('button', { name: 'Turn off for all estimates' }).click()
  await expect(checkRow(page, /Camera: \d+ of \d+ without a cable run/)).toHaveCount(0)

  await page.waitForLoadState('networkidle')
  await page.reload()
  await openChecks(page)
  await expect(checkRow(page, /without a cable run/)).toHaveCount(0)
  await expect(page.getByText(/Couldn.t/)).toHaveCount(0)

  // Back on through Settings → Checks, for later specs.
  await page.goto('/settings?tab=checks')
  const on = page.getByRole('listitem', { name: 'Rule 1', exact: true }).getByLabel('On')
  await expect(on).not.toBeChecked()
  await on.check()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('listitem', { name: 'Rule 1', exact: true }).getByLabel('On')).toBeChecked()
})
