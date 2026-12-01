import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

// The smoke test expects to create estimate E-1001, so the estimates and jobs made here are wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const cents = (s: string) => Math.round(Number(s.replace(/[$,]/g, '')) * 100)
const usd = (c: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(c / 100)

async function addDome(page: Page) {
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
}

test('a change order is approved into its running job', async ({ page, browser }) => {
  test.setTimeout(240_000)

  // Setup: an estimate accepted into J-1001, Dev Tech on General
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'CO base job')
  await addDome(page)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue('J-1001')
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  const jobId = new URL(jobUrl).pathname.split('/').pop()!

  // 1. New change order: a draft estimate with the banner
  await page.goto(`${jobUrl}?tab=change-orders`)
  await page.getByRole('button', { name: 'New change order' }).click()
  await page.getByRole('dialog').getByLabel('Title').fill('Add lobby cameras')
  await page.getByRole('dialog').getByRole('button', { name: 'New change order' }).click()
  await expect(page).toHaveURL(/\/estimates\/[0-9a-f-]+$/)
  const coUrl = page.url()
  await expect(page.getByRole('link', { name: /^Change order 1 for J-1001/ })).toBeVisible()
  await expect(page.getByLabel('Status')).toContainText(/draft/i)
  await expect(page.getByRole('main')).toContainText(/E-\d+/)

  // 2. A catalogue line, marked sent: the flow bar offers Approve change order, and so does Status → Accepted
  await addDome(page)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'sent' }).click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  const approveNext = page.getByRole('button', { name: 'Approve change order' })
  await expect(approveNext).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Approve change order' })).toBeVisible()
  await expect(dialog.getByLabel('Job number')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await approveNext.click()

  // 3. Approved as Pat Lee by Email
  const coValue = cents(await dialog.locator('p', { hasText: 'Change order value' }).locator('b').innerText())
  expect(coValue).toBeGreaterThan(0)
  await dialog.getByLabel('Approved by').fill('Pat Lee')
  await dialog.getByLabel('How').selectOption({ label: 'Email' })
  await dialog.getByRole('button', { name: 'Approve change order' }).click()
  await expect(page.getByText('CO-1 approved.')).toBeVisible()

  await page.goto(`${jobUrl}?tab=scope`)
  await expect(page.getByText(/^Change order 1 · E-\d+ · approved by Pat Lee \(Email\)/)).toBeVisible()
  await page.goto(`${jobUrl}?tab=tasks`)
  const coTask = page.locator('[data-task-row]').filter({ hasText: 'CO-1: ' }).first()
  await expect(coTask).toBeVisible()
  const coTaskTitle = (await coTask.innerText()).match(/CO-1: [^\n]+/)![0]
  await coTask.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(coTask.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  await page.goto(`${jobUrl}?tab=overview`)
  const line = page.getByText(/^Original bid \$/)
  await expect(line).toContainText('Contract')
  const [orig, co, contract] = [...(await line.innerText()).matchAll(/\$[\d,]+\.\d\d/g)].map((m) => cents(m[0]))
  expect(co).toBe(coValue)
  expect(contract).toBe(orig + co)
  await expect(line).toContainText(`Contract ${usd(orig + co)}`)

  // 4. The approved CO can't leave Accepted and can't be revised
  await page.goto(coUrl)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'draft' }).click()
  await page.getByRole('button', { name: /Clear acceptance and move to/ }).click()
  await expect(page.getByText('This change order is approved. Make a new change order for further changes.')).toBeVisible()
  await expect(page.getByLabel('Status')).toContainText(/accepted/i)
  await page.getByRole('button', { name: 'Revise' }).click()
  await page.getByRole('button', { name: 'Clear acceptance and revise' }).click()
  await expect(page.getByText('This change order is approved. Make a new change order for further changes.').first()).toBeVisible()
  await expect(page.getByLabel('Status')).toContainText(/accepted/i)

  // 5. Dev Tech on a phone opens the CO task: no dollar figure on the page or in anything it loads
  const api = new URL('/rest/v1/', process.env.NEXT_PUBLIC_SUPABASE_URL!).href
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  const seen: { table: string; body: string }[] = []
  tech.on('response', async (res) => {
    if (!res.url().startsWith(api) || res.request().method() === 'OPTIONS') return
    seen.push({ table: new URL(res.url()).pathname.slice('/rest/v1/'.length), body: await res.text().catch(() => '') })
  })
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/my/jobs/${jobId}`)
  await expect(tech.getByText(coTaskTitle).first()).toBeVisible()
  await tech.getByText(coTaskTitle).first().click()
  await tech.waitForLoadState('networkidle')
  await expect(tech.locator('body')).not.toContainText('$')
  expect(seen.length).toBeGreaterThan(3)
  for (const { table, body } of seen) {
    expect.soft(table, `a tech request went to ${table}`).not.toMatch(/^(estimate\w*|job_baseline|items|assemblies|proposals)$/)
    expect.soft(body, `a dollar figure from ${table}`).not.toMatch(/\$\s*[0-9]/)
  }
  await phone.close()
})
