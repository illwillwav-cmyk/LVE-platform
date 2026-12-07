import { execSync } from 'node:child_process'
import { expect, test, type Page, type Route } from '@playwright/test'
import { newEstimate, signIn, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) =>
  p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })

const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
})

const fits375 = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

let job1Url = ''
let job2Url = ''

test('tech app remake: Today, Prints, 2-tech progress conflict, 6-slide check-out, retry, desktop 3-col, and 375px fit', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000)

  // 0. Office sets up J-1001 (with print, General = 15 cables, Mount lobby domes = requires_photo, visit today) + J-1002 (for retry test)
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Tech app job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  const job1Toast = page.getByText(/Accepted\. Job J-\d+ created\./).first() // the newest toast is first
  await expect(job1Toast).toBeVisible()
  const job1Number = (await job1Toast.innerText()).match(/J-\d+/)![0]
  await page.getByRole('main').getByRole('link', { name: job1Number, exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  job1Url = page.url()

  // Upload a print on J-1001
  await page.goto(`${job1Url}?tab=files`)
  await page.getByLabel('Upload to Prints and crew files').setInputFiles({
    name: 'floorplan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF'),
  })
  await expect(page.getByRole('link', { name: 'floorplan.pdf' })).toBeVisible()

  // Configure tasks on J-1001: General (15 cables, In progress) + Mount lobby domes (requires_photo, In progress)
  await page.goto(`${job1Url}?tab=tasks`)
  const generalRow = page.locator('[data-task-row]').filter({ hasText: 'General' })
  await generalRow.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(generalRow.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await generalRow.getByRole('button', { name: 'Open' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Status').selectOption('in_progress')
  await dlg.getByLabel('Total', { exact: true }).fill('15')
  await dlg.getByLabel('Total', { exact: true }).blur()
  await dlg.getByLabel('Unit', { exact: true }).fill('cables')
  await dlg.getByLabel('Unit', { exact: true }).blur()
  await expect(dlg).toContainText('0 of 15 cables')
  await page.keyboard.press('Escape')

  await page.locator('[data-quick-add]').first().fill('Mount lobby domes')
  await page.keyboard.press('Enter')
  const domeRow = page.locator('[data-task-row]').filter({ hasText: 'Mount lobby domes' })
  await expect(domeRow).toBeVisible()
  await domeRow.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(domeRow.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await domeRow.getByRole('button', { name: 'Open' }).click()
  await dlg.getByLabel('Status').selectOption('in_progress')
  await dlg.getByLabel('Photo required to finish').check()
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('Escape')

  // Schedule an all-day visit today for Dev Tech on J-1001 so it is the Now card regardless of clock time
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Schedule visit' }).click()
  const sDlg = page.getByRole('dialog')
  const jobSelect = sDlg.getByLabel('Job', { exact: true })
  await jobSelect.selectOption((await jobSelect.locator('option', { hasText: job1Number }).getAttribute('value'))!)
  await sDlg.getByLabel('All-day visit').check()   // all day, so it is the Now card at any clock time
  await sDlg.getByRole('button', { name: 'Dev Tech' }).click()
  await sDlg.getByRole('button', { name: 'Schedule visit' }).click()
  await expect(sDlg).toHaveCount(0)

  // Second job J-1002 for the retry test (fresh daily_reports row)
  await page.goto('/estimates')
  await newEstimate(page, 'Retry test job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  const job2Toast = page.getByText(/Accepted\. Job J-\d+ created\./).first() // the newest toast is first
  await expect(job2Toast).toBeVisible()
  const job2Number = (await job2Toast.innerText()).match(/J-\d+/)![0]
  await page.getByRole('main').getByRole('link', { name: job2Number, exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  job2Url = page.url()
  await page.goto(`${job2Url}?tab=tasks`)
  const j2General = page.locator('[data-task-row]').filter({ hasText: 'General' })
  await j2General.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(j2General.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // Phone context (375x812 with geolocation granted)
  const phone = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    geolocation: { latitude: 33.45, longitude: -112.07 },
    permissions: ['geolocation'],
  })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)

  // 1. Today: Now card shows job 1 and Check in. Check in; card says "On site".
  const nowSection = section(tech, 'Now')
  await expect(nowSection).toContainText(job1Number)
  await fits375(tech, 'Today before check-in')
  await nowSection.getByRole('button', { name: 'Check in', exact: true }).click()
  await expect(section(tech, 'On site now')).toContainText('On site')
  await fits375(tech, 'Today after check-in')
  await section(tech, 'On site now').getByRole('link', { name: 'Open job' }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  const techJob1Url = tech.url()
  await fits375(tech, 'Job screen')

  // 2. Prints: Prints button at top of job opens sheet listing floorplan.pdf
  await tech.getByRole('button', { name: 'Prints', exact: true }).click()
  await expect(tech).toHaveURL(/\?sheet=prints$/)
  const sheet = tech.getByRole('dialog')
  await expect(sheet.getByRole('link', { name: 'floorplan.pdf' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()

  // 3. Progress: set 6 of 15 with + presses, reload, then simulate 2-tech race -> "Updated to 8 by someone else"
  const generalCard = section(tech, 'My tasks').getByRole('listitem').filter({ hasText: 'General' })
  await expect(generalCard).toContainText('0 of 15 cables')
  const plusBtn = generalCard.getByRole('button', { name: 'Increase progress' })
  for (let i = 1; i <= 6; i++) {
    await plusBtn.click()
    await expect(generalCard).toContainText(`${i} of 15 cables`)
  }
  await tech.reload()
  await expect(generalCard).toContainText('6 of 15 cables')

  // Second tech context updates progress_done to 8 first
  const phone2 = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech2 = await phone2.newPage()
  await tech2.goto('/login')
  await signInTech(tech2)
  await tech2.goto(techJob1Url)
  const generalCard2 = section(tech2, 'My tasks').getByRole('listitem').filter({ hasText: 'General' })
  await expect(generalCard2).toContainText('6 of 15 cables')
  await generalCard2.getByRole('button', { name: 'Increase progress' }).click()
  await expect(generalCard2).toContainText('7 of 15 cables')
  await generalCard2.getByRole('button', { name: 'Increase progress' }).click()
  await expect(generalCard2).toContainText('8 of 15 cables')
  await phone2.close()

  // First tech (still seeing 6) presses + -> optimistic race caught -> "Updated to 8 by someone else"
  await plusBtn.click()
  await expect(generalCard).toContainText('Updated to 8 by someone else')
  await expect(generalCard).toContainText('8 of 15 cables')

  // 4. Seven-slide Check-out
  await tech.getByRole('button', { name: 'End my day', exact: true }).click()
  await expect(tech).toHaveURL(/\?sheet=checkout$/)
  await expect(sheet).toContainText('Step 1 of 7')
  await fits375(tech, 'Checkout slide 1')

  // Slide 1: mark Mount lobby domes Finished, General Started at 9 of 15
  const domeSlideRow = sheet.getByRole('listitem').filter({ hasText: 'Mount lobby domes' })
  await domeSlideRow.getByRole('button', { name: 'Finished', exact: true }).click()
  const cableSlideRow = sheet.getByRole('listitem').filter({ hasText: 'General' })
  await cableSlideRow.getByRole('button', { name: 'Started, not finished', exact: true }).click()
  await cableSlideRow.getByRole('button', { name: 'Increase progress' }).click()
  await expect(cableSlideRow).toContainText('9 of 15 cables')

  // Slide 2: Next is blocked until photo is added (Review focus 2)
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 2 of 7')
  await fits375(tech, 'Checkout slide 2')
  await expect(sheet.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
  await expect(sheet).toContainText("Add a photo for 'Mount lobby domes'")

  // Close sheet, reload, reopen: answers kept (Review focus 5)
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toHaveCount(0)
  await tech.reload()
  await tech.getByRole('button', { name: 'End my day', exact: true }).click()
  await expect(sheet).toContainText('Step 2 of 7')
  await expect(sheet.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()

  // Add the required task photo -> Next unlocks
  await sheet.locator('[data-photo-slot] input[type=file]').first().setInputFiles(png('dome-done.png'))
  await expect(sheet.getByRole('button', { name: 'Next', exact: true })).toBeEnabled()

  // Slide 3: No, all good
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 3 of 7')
  await fits375(tech, 'Checkout slide 3')
  await sheet.getByRole('button', { name: 'No, all good', exact: true }).click()

  // Slide 4: pre-filled with "9 of 15 cables"
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 4 of 7')
  await fits375(tech, 'Checkout slide 4')
  await expect(sheet.getByLabel('What got done')).toHaveValue(/9 of 15 cables/)

  // Slide 5: Leaving now
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 5 of 7')
  await fits375(tech, 'Checkout slide 5')
  await sheet.getByRole('button', { name: 'Leaving now', exact: true }).click()

  // Slide 6: Devices today (nothing recorded; check-out still goes on)
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 6 of 7')
  await expect(sheet).toContainText('No devices recorded on this job today.')
  await fits375(tech, 'Checkout slide 6')

  // Slide 7: Send and check out
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 7 of 7')
  await fits375(tech, 'Checkout slide 7')
  await sheet.getByRole('button', { name: 'Send and check out', exact: true }).click()
  await expect(sheet).toContainText('Checked out · report sent', { timeout: 20_000 })
  await expect(sheet).toContainText('Photos ✓')
  await expect(sheet).toContainText('Progress ✓')
  await expect(sheet).toContainText('Tasks ✓')
  await expect(sheet).toContainText('Report ✓')
  await expect(sheet).toContainText('Checked out ✓')

  // Verify on office job page: daily report, Mount lobby domes in Ready for review, General at 9 of 15 cables
  await page.goto(`${job1Url}?tab=field-log`)
  await expect(page.getByText(/9 of 15 cables/)).toBeVisible()
  await page.goto(`${job1Url}?tab=tasks`)
  await expect(page.locator('[data-task-row]').filter({ hasText: 'General' })).toContainText('9 of 15 cables')
  await expect(page.locator('[data-task-row]').filter({ hasText: 'Mount lobby domes' }).getByLabel('Status')).toHaveValue('review')

  // 5. Retry: abort first daily_reports POST on job 2 -> Report failed -> Try again -> exactly ONE report
  await tech.goto('/my')
  const j2Card = section(tech, 'Your other jobs').getByRole('listitem').filter({ hasText: job2Number })
  await j2Card.getByRole('button', { name: 'Check in', exact: true }).click()
  await expect(section(tech, 'On site now')).toContainText(job2Number)
  await section(tech, 'On site now').getByRole('link', { name: 'Open job' }).click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await tech.getByRole('button', { name: 'End my day', exact: true }).click()

  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 2
  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 3
  await sheet.getByRole('button', { name: 'No, all good', exact: true }).click()
  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 4
  await sheet.getByLabel('What got done').fill(`Checked ${job2Number} wiring`)
  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 5
  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 6
  await sheet.getByRole('button', { name: 'Next', exact: true }).click() // -> 7

  let abortedOnce = false
  const abortReportOnce = (r: Route) => {
    if (!abortedOnce && r.request().method() === 'POST') {
      abortedOnce = true
      return r.abort()
    }
    return r.continue()
  }
  await tech.route('**/rest/v1/daily_reports*', abortReportOnce)
  await sheet.getByRole('button', { name: 'Send and check out', exact: true }).click()
  await expect(sheet.locator('[data-send-step="report"]')).toHaveAttribute('data-step-state', 'error', { timeout: 15_000 })
  await expect(sheet).toContainText('Report failed')
  await tech.unroute('**/rest/v1/daily_reports*', abortReportOnce)

  await sheet.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(sheet).toContainText('Checked out · report sent', { timeout: 20_000 })
  await phone.close()

  // Verify office sees exactly ONE report on job 2
  await page.goto(`${job2Url}?tab=field-log`)
  await expect(page.getByText(`Checked ${job2Number} wiring`)).toHaveCount(1)

  // 6. Desktop (1280x800): three columns visible on job screen, and check-out opens as a centred panel (<= 560 px wide)
  const desktop = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    geolocation: { latitude: 33.45, longitude: -112.07 },
    permissions: ['geolocation'],
  })
  const dTech = await desktop.newPage()
  await dTech.goto('/login')
  await signInTech(dTech)
  await dTech.goto(techJob1Url)
  await expect(dTech.locator('main aside')).toHaveCount(2)
  await expect(dTech.locator('main aside').first()).toBeVisible()
  await expect(dTech.locator('main aside').last()).toBeVisible()
  await dTech.goto(`${new URL(dTech.url()).pathname}?sheet=checkout`)
  const dSheet = dTech.getByRole('dialog')
  await expect(dSheet).toBeVisible()
  const box = (await dSheet.boundingBox())!
  expect(box.width).toBeLessThanOrEqual(565)
  expect(box.x).toBeGreaterThan(200)
  await desktop.close()
})
