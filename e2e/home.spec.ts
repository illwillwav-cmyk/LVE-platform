import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'

// Slice 2: office home, flow bar, supervisor Start your day, and office sidebar / phone menu sheet.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const fits = async (p: Page, label: string) => {
  const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(over, `${label}: no sideways scroll`).toBeLessThanOrEqual(1)
}

function yesterdayIso(): string {
  const d = new Date(Date.now() - 86_400_000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

let jobUrl = ''

test('1. office signs in to home with all-clear text and desktop sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await signIn(page)
  await expect(page.getByText('Nothing needs you right now. Crews are working, bids are out.')).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Estimates', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'From the field' })).toBeVisible()
})

test('2 & 5. flow bar on draft/accepted/template estimates, plus material request Mark ordered and Undo', async ({ page, browser }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await signIn(page)

  // Draft estimate -> FlowBar shows Step 2 current and Send proposal, which opens the Proposal tab
  await newEstimate(page, 'Slice 2 job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ })).toBeVisible()

  const flowList = page.getByRole('list', { name: 'Where this is' })
  await expect(flowList.locator('[aria-current="step"]')).toContainText('E-1001')
  await page.getByRole('button', { name: 'Send proposal' }).click()
  await expect(page.getByRole('button', { name: 'Create link' })).toBeVisible()

  // Save a template from this estimate and verify templates have no flow bar
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: /Save as template/ }).click()
  const tplDialog = page.getByRole('dialog')
  await tplDialog.getByRole('textbox').fill('Slice 2 template')
  await tplDialog.getByRole('button', { name: 'Save template' }).click()
  await expect(page.getByText('Template saved')).toBeVisible()

  // Accept the estimate into J-1001 -> FlowBar shows Open job J-1001
  await page.getByRole('button', { name: 'Status' }).click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  const openJob = page.getByRole('link', { name: 'Open job J-1001' })
  await expect(openJob).toBeVisible()
  await openJob.click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  jobUrl = page.url()

  // Put Dev Tech on the General task, and leave a second task unassigned for the supervisor test
  await page.goto(`${jobUrl}?tab=tasks`)
  const general = page.locator('[data-task-row]').filter({ hasText: 'General' })
  await general.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('[data-quick-add]').first().fill('Label patch panel')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-task-row]').filter({ hasText: 'Label patch panel' })).toBeVisible()

  // Check template has no flow bar
  await page.goto('/estimates')
  await page.getByRole('tab', { name: 'Templates' }).click()
  await page.getByRole('link', { name: 'Slice 2 template' }).click()
  await expect(page.getByText('Template', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Where this is' })).toHaveCount(0)

  // Tech on a phone requests material on J-1001
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.getByRole('link', { name: /J-1001/ }).first().click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await tech.getByRole('button', { name: 'Need material' }).click()
  const matDialog = tech.getByRole('dialog')
  await matDialog.getByLabel('What do you need?').fill('Cat6 plenum cable')
  await matDialog.getByLabel('How many').fill('2')
  await matDialog.getByLabel('Unit').fill('box')
  await matDialog.getByRole('button', { name: 'Send request' }).click()
  await expect(matDialog).toHaveCount(0)
  await tech.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: 'Info', exact: true }).click()
  await expect(tech.getByRole('list', { name: 'My requests on this job' })).toContainText('Cat6 plenum cable')
  await phone.close()

  // Office home shows Material row; Mark ordered hides it; Undo brings it back as Requested
  await page.goto('/')
  const matSection = page.getByRole('region', { name: 'Needs you today' })
  await expect(matSection.getByText('Cat6 plenum cable')).toBeVisible()
  await matSection.getByRole('button', { name: 'Mark ordered' }).click()
  await expect(matSection.getByText('Cat6 plenum cable')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(matSection.getByText('Cat6 plenum cable')).toBeVisible()

  await page.goto('/roadblocks')
  await expect(page.getByText('Cat6 plenum cable')).toBeVisible()
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('requested')
})

test('3, 4 & 5. problem row + sidebar badge count, overdue bid due row, and job See problems (1)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })

  // Tech reports a problem on J-1001
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.getByRole('link', { name: /J-1001/ }).first().click()
  await expect(tech).toHaveURL(/\/my\/jobs\//)
  await tech.getByRole('button', { name: 'Report a problem' }).click()
  const probDialog = tech.getByRole('dialog')
  await probDialog.getByLabel(/What.s wrong\?/).fill('No power at head end')
  await probDialog.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(probDialog).toHaveCount(0)
  await tech.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: 'Info', exact: true }).click()
  await expect(tech.getByRole('list', { name: 'Problems on this job' })).toContainText('No power at head end')
  await phone.close()

  // Office creates a draft estimate with bid_due_date = yesterday
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Overdue bid test')
  await page.getByLabel('Bid due').fill(yesterdayIso())
  await page.getByLabel('Bid due').blur()
  await page.waitForTimeout(400)

  // Office home shows Problem row (Open lands on it), Bid due row, and From the field badge = 2 (1 problem + 1 requested)
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  // Exactly 2: one open problem plus one Requested material (an Ordered one would not count)
  await expect(nav.getByRole('link', { name: /From the field/ }).getByLabel('2 waiting', { exact: true })).toBeVisible()

  const needs = page.getByRole('region', { name: 'Needs you today' })
  await expect(needs.getByText('No power at head end')).toBeVisible()
  await expect(needs.getByText('Overdue bid test')).toBeVisible()
  await expect(needs.getByText(/^overdue \(due /)).toBeVisible()
  // the overdue bid is marked urgent (red "!", and "Urgent:" for screen readers)
  await expect(needs.locator('div').filter({ hasText: 'Overdue bid test' }).filter({ hasText: 'Urgent:' }).first()).toBeVisible()

  await needs.getByRole('link', { name: 'Open', exact: true }).first().click()
  await expect(page).toHaveURL(/\/roadblocks\?kind=problem/)
  await expect(page.getByText('No power at head end')).toBeVisible()

  // Job page FlowBar shows See problems (1)
  await page.goto(jobUrl)
  await expect(page.getByRole('link', { name: 'See problems (1)' })).toBeVisible()
})

test('6 & 7. supervisor Start your day at 375px and phone office Menu sheet at 375px', async ({ browser }) => {
  test.setTimeout(120_000)

  // 6. Supervisor at 375 px
  const supCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supCtx.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await expect(sup.getByText('Clear problems (1)')).toBeVisible()
  const unassignedLink = sup.getByRole('link', { name: /Assign tasks with no one on them \(\d+\)/ })
  await expect(unassignedLink).toBeVisible()
  const match = (await unassignedLink.innerText()).match(/\((\d+)\)/)
  const expectedUnassigned = Number(match![1])
  await fits(sup, 'supervisor home at 375px')
  await unassignedLink.click()
  await expect(sup).toHaveURL(/\/field\/tasks\?assignee=none&status=/)
  await expect(sup.locator('[data-task-row]')).toHaveCount(expectedUnassigned)
  await supCtx.close()

  // 7. Phone office at 375 px
  const offCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const off = await offCtx.newPage()
  await off.goto('/login')
  await signIn(off)
  await fits(off, 'office home at 375px')
  await off.getByRole('button', { name: 'Menu', exact: true }).click()
  await off.getByRole('dialog', { name: 'Navigation menu' }).getByRole('link', { name: 'Jobs', exact: true }).click()
  await expect(off).toHaveURL(/\/jobs$/)
  await offCtx.close()
})
