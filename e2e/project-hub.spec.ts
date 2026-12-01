import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn, signInSupervisor } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects to create estimate E-1001, so the estimates and jobs made here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const dayKey = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const fits = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test('the plan: milestones, percent complete and visits linked to tasks', async ({ page, browser }) => {
  test.setTimeout(240_000)

  // Setup: J-1001 with General (Dev Tech on it) and a second task, Walkthrough, at To do
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Hub job')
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
  const jobUrl = page.url()
  const jobId = new URL(jobUrl).pathname.split('/').pop()!
  await page.goto(`${jobUrl}?tab=tasks`)
  const general = page.locator('[data-task-row]').filter({ hasText: 'General' })
  await general.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(general.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Add a task to To do').fill('Walkthrough')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-task-row]').filter({ hasText: 'Walkthrough' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  const strip = page.getByRole('region', { name: 'Job progress' })
  await expect(strip).toContainText('0% complete · 0 of 2 tasks done')

  // 1. Rough-in, due yesterday, is Overdue; General moves into it and is done: it reads 100%, the job 50%
  await page.goto(`${jobUrl}?tab=plan`)
  await page.getByLabel('Milestone name').fill('Rough-in')
  await page.getByLabel('Due date').fill(dayKey(-1))
  await page.getByRole('button', { name: 'Add milestone' }).click()
  const rough = page.getByRole('region', { name: 'Milestone Rough-in' })
  await expect(rough).toContainText('Overdue')
  await expect(rough).toContainText('No tasks yet')
  await page.getByLabel('Milestone for General').selectOption({ label: 'Rough-in' })
  await expect(rough).toContainText('General')
  await expect(rough).toContainText('0%')
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.locator('[data-task-row]').filter({ hasText: 'General' }).getByLabel('Status').selectOption('done')
  await page.waitForLoadState('networkidle')
  await page.goto(`${jobUrl}?tab=plan`)
  await expect(rough).toContainText('100%')
  await expect(strip).toContainText('50% complete · 1 of 2 tasks done')
  await expect(strip).toContainText(/Next milestone: Rough-in, due \w{3} \w{3} \d+ · 100% · Overdue/)
  await expect(strip.getByRole('progressbar')).toHaveAttribute('value', '50')

  // 2. Schedule visit from Tasks with no visit: Walkthrough is ticked, then has a visit; the board counts it
  const loose = page.getByRole('region', { name: 'Tasks with no visit' })
  await expect(loose).toContainText('Walkthrough')
  await expect(strip.getByRole('link', { name: '1 task with no visit' })).toHaveAttribute('href', /\?tab=plan#unscheduled$/)
  await loose.getByRole('button', { name: 'Schedule visit' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox', { name: 'Walkthrough' })).toBeChecked()
  await dialog.getByLabel('Date').fill(dayKey(1))
  await dialog.getByRole('button', { name: 'Schedule visit' }).click()
  await expect(page.getByText('Visit scheduled')).toBeVisible()
  await expect(loose).toContainText('Every open task has a visit.')
  await expect(page.getByRole('listitem').filter({ hasText: 'Walkthrough' })).toContainText(/Visit \w{3} \w{3} \d+/)
  await expect(strip).toContainText(/Next visit: \w{3} \w{3} \d+/)
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'day', exact: true }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('1 task', { exact: true })).toBeVisible()

  // 3. Mark reached clears Overdue; Undo reached brings it back for the supervisor
  await page.goto(`${jobUrl}?tab=plan`)
  await rough.getByRole('button', { name: 'Mark reached' }).click()
  await expect(rough).toContainText(/Reached \w{3} \w{3} \d+/)
  await expect(rough).not.toContainText('Overdue')
  await rough.getByRole('button', { name: 'Undo reached' }).click()
  await expect(rough).toContainText('Overdue')

  // 4. The supervisor on a phone: the strip and the milestone, Mark reached, no sideways scroll and no money in either
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await phone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto(`/field/jobs/${jobId}`)
  const supStrip = sup.getByRole('region', { name: 'Job progress' })
  await expect(supStrip).toContainText('50% complete · 1 of 2 tasks done')
  const supRough = sup.getByRole('region', { name: 'Milestone Rough-in' })
  await expect(supRough).toContainText('Overdue')
  await fits(sup, 'supervisor job page')
  await supRough.getByRole('button', { name: 'Mark reached' }).click()
  await expect(supRough).not.toContainText('Overdue')
  await expect(supRough).toContainText(/Reached/)
  await expect(supStrip).not.toContainText('$')
  await expect(sup.locator('section#plan')).not.toContainText('$')
  await fits(sup, 'supervisor job page after Mark reached')
  await phone.close()
})
