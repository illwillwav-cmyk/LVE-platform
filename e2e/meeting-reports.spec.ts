import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Design 2026-12-10-lve-meeting-reports: the office uploads a meeting report (its .actions.json and PDF); Dev Tech sees
// their item on /my and ticks it; the supervisor sees their own and the team's on /field and Clover's in "Waiting on".
test.describe.configure({ mode: 'serial' })

const run = crypto.randomUUID().slice(0, 6)
const base = `ALV-Test-${run}`
const title = (n: string) => `${n} for meeting ${run}`
const alv = (name: string, email: string) => ({ name, email, org: 'ALV' })
const item = (n: string, owners: object[], extra: object = {}) =>
  ({ id: `${base}-${n}`, title: title(n), owner: owners[0], owners, due: null, dueText: 'This week', site: 'Greenfield', client: 'Clover Farms', priority: null, status: 'open', ...extra })
const report = () => ({
  schema: 'alv-lve-actions/v1',
  source: { report: `Daily Ops ${run}`, reportType: 'daily-ops', reportDate: '2026-12-10', file: `${base}.pdf` },
  generatedAt: '2026-12-10T17:24:22.433Z',
  items: [
    item('A01', [alv('Dev Tech', process.env.SEED_TECH_EMAIL!)], { due: '2026-12-01', priority: 'high' }),
    item('A02', [alv('ALV Operations', 'ops@acme-lv.test')]),
    item('A03', [{ name: 'Jo', email: null, org: 'Clover Farms' }]),
    item('A04', [alv('Kim Hale', `kim.${run}@acme-lv.test`)]),
    item('A05', [alv('Dev Super', process.env.SEED_SUPERVISOR_EMAIL!)]),
  ],
})
const files = (json: object) => [
  { name: `${base}.actions.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) },
  { name: `${base}.pdf`, mimeType: 'application/pdf', buffer: readFileSync('e2e/fixtures/site-search.pdf') },
]
let reportId = ''

const phone = { viewport: { width: 375, height: 812 }, hasTouch: true }
async function pageAs(browser: Browser, who: 'office' | 'tech' | 'supervisor', opts: object = phone): Promise<Page> {
  const page = await (await browser.newContext(opts)).newPage()
  await page.goto('/login')
  await (who === 'office' ? signIn : who === 'tech' ? signInTech : signInSupervisor)(page)
  return page
}
// No sideways scroll, and every button, select, tick and link-button in the page body at least 44 px tall.
async function touchCheck(page: Page) {
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  const small = await page.evaluate(() => [...document.querySelectorAll('main button, main select, main label:has(input[type=checkbox]), main a[class*="min-h"]')]
    .filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 43.5)
    .map((e) => `${e.tagName} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(e.getBoundingClientRect().height)}`))
  expect(small).toEqual([])
}
async function myBells(): Promise<number> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  expect((await db.auth.signInWithPassword({ email: process.env.SEED_TECH_EMAIL!, password: process.env.SEED_TECH_PASSWORD! })).error).toBeNull()
  const { count } = await db.from('notifications').select('id', { count: 'exact', head: true }).like('action_item_id', `${base}-%`)
  return count ?? 0
}

test('the office uploads a report; uploading it again changes nothing and tells nobody twice', async ({ browser }) => {
  const page = await pageAs(browser, 'office', { viewport: { width: 1280, height: 900 } })
  await page.goto('/meetings')
  await page.getByLabel('Report files').setInputFiles(files(report()))
  await expect(page.getByText('5 items: 5 new, 0 updated. Not in LVE yet: Kim Hale.')).toBeVisible()
  await page.waitForURL(/\/meetings\/[0-9a-f-]{36}$/)
  reportId = page.url().split('/').pop()!
  await expect(page.getByRole('heading', { name: `Daily Ops ${run}` })).toBeVisible()
  await expect(page.getByText(title('A01'))).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open PDF' })).toHaveAttribute('href', /meeting-reports/)
  expect(await myBells()).toBe(1)

  await page.goto('/meetings')
  await expect(page.getByRole('link', { name: new RegExp(`Daily Ops ${run}.*5 open / 5`) })).toBeVisible()
  await page.getByLabel('Report files').setInputFiles(files(report()))
  await expect(page.getByText('5 items: 0 new, 5 updated. Not in LVE yet: Kim Hale.')).toBeVisible()
  expect(await myBells()).toBe(1)

  // a bad file is refused and nothing is sent
  await page.goto('/meetings')
  await page.getByLabel('Report files').setInputFiles([{ name: 'bad.actions.json', mimeType: 'application/json', buffer: Buffer.from('{"schema":"x"}') }])
  await expect(page.getByRole('alert').filter({ hasText: 'LVE action list' })).toHaveText("That file isn't an LVE action list (alv-lve-actions/v1).")
  await page.context().close()
})

test('Dev Tech sees and ticks their item on /my, and nothing else of the meeting', async ({ browser }) => {
  const page = await pageAs(browser, 'tech')
  await page.goto('/my')
  const card = page.getByRole('region', { name: /My action items/ })
  await expect(card).toContainText(title('A01'))
  await expect(card).toContainText('Overdue')
  await expect(card).not.toContainText(title('A02'))
  await touchCheck(page)
  await card.getByRole('checkbox', { name: `Done: ${title('A01')}` }).click()
  await expect(page.getByText(title('A01'))).toHaveCount(0)
  await page.goto('/meetings')
  await expect(page).toHaveURL(/\/my/)
  await page.context().close()
})

test('the supervisor sees their own and the team\'s on /field, and Clover\'s in Waiting on', async ({ browser }) => {
  const page = await pageAs(browser, 'supervisor')
  await page.goto('/field')
  const card = page.getByRole('region', { name: /My action items/ })
  await expect(card).toContainText(title('A05'))
  await expect(card.getByRole('heading', { name: 'Team' })).toBeVisible()
  await expect(card).toContainText(title('A02'))
  await page.goto('/field/meetings/items')
  await page.getByLabel('Report').selectOption(reportId)
  const waiting = page.getByRole('region', { name: /Waiting on Clover/ })
  await expect(waiting).toContainText(title('A03'))
  await expect(page.getByRole('region', { name: /^ALV/ })).toContainText('Not in LVE yet: Kim Hale')
  await touchCheck(page)
  await page.goto(`/field/meetings/${reportId}`)
  await expect(page.getByRole('link', { name: 'Open PDF' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: `Not done: ${title('A01')}` })).toBeChecked()
  await touchCheck(page)
  await page.context().close()
})

for (const [label, opts] of [['tablet', { viewport: { width: 768, height: 1024 }, hasTouch: true }], ['Surface', { viewport: { width: 1440, height: 960 }, hasTouch: true }],
  ['phone', phone]] as const) {
  test(`office meeting pages fit a ${label}`, async ({ browser }) => {
    const page = await pageAs(browser, 'office', opts)
    for (const path of ['/meetings', `/meetings/${reportId}`, '/meetings/items']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      await touchCheck(page)
    }
    await page.context().close()
  })
}
