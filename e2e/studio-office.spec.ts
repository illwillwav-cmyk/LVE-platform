import { execSync } from 'node:child_process'
import { expect, test, type Browser } from '@playwright/test'
import { signIn } from './helpers'

// Studio office pages (rollout step 5): Home, Jobs, a job's Overview, Schedule and From the field at a phone, a tablet
// and a desktop. No page scrolls sideways, each has one h1, and below 1024 px the page's own controls are 44 px tall.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })
const ids = { customer: crypto.randomUUID(), job: crypto.randomUUID(), task: crypto.randomUUID(), visit: crypto.randomUUID() }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())

// The page's own controls (the shell and the shared panels it embeds are checked by their own specs).
const own: Record<string, string> = {
  '/': '[data-page-head] :is(a, button), section[aria-labelledby="needs-heading"] :is(a, button), [data-widget="money"] a, [data-widget="margins"] a',
  '/jobs': '[data-page-head] :is(a, button), main [role="tab"], main [aria-label="View"] button, main select, main input[type="search"], main table a',
  job: '[data-page-head] :is(a, button), main [role="tab"], main section[aria-labelledby] :is(select, a)',
  '/schedule': '[data-page-head] :is(a, button), main [aria-label="Drag visit"], main [aria-label="Drag job onto schedule"], main [aria-label^="Schedule a visit for"]',
  // the job's other tabs sit in a white card on the grey canvas; their bodies are shared panels, checked elsewhere
  tab: '[data-page-head] :is(a, button), main [role="tablist"][aria-label="Job"] [role="tab"]',
  '/roadblocks': 'main select, ul[aria-label="Roadblocks"] > li > p a, ul[aria-label="Roadblocks"] > li > button',
}
const sizes = [
  { viewport: { width: 375, height: 812 }, hasTouch: true },
  { viewport: { width: 390, height: 844 }, hasTouch: true },
  { viewport: { width: 768, height: 1024 }, hasTouch: true },
  { viewport: { width: 1440, height: 900 }, hasTouch: false },
  { viewport: { width: 1440, height: 960 }, hasTouch: true },   // a Surface Pro: the desktop layout, 44 px targets
]
let session: Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>

test.beforeAll(async ({ browser }) => {
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.customer}', 'Studio Farms');
    insert into public.jobs (id, job_number, customer_id, customer_name, title, pm_id)
      select '${ids.job}', 98001, '${ids.customer}', 'Studio Farms', 'Studio west gate cameras and intercoms', id from public.profiles where full_name = 'Office Admin';
    insert into public.tasks (id, job_id, title) values ('${ids.task}', '${ids.job}', 'Pull cable to the gate');
    insert into public.job_schedules (id, job_id, title, starts_at, ends_at) values ('${ids.visit}', '${ids.job}', 'Rough-in', '${today}T07:00:00-07:00', '${today}T23:59:00-07:00');
    insert into public.roadblocks (job_id, task_id, author_id, author_name, reason)
      select '${ids.job}', '${ids.task}', id, 'Dev Tech', 'No power at the gate pedestal' from public.profiles where full_name = 'Dev Tech';
  `)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await signIn(page)
  session = await context.storageState()
  await context.close()
})

for (const size of sizes) {
  test(`office pages at ${size.viewport.width} px${size.hasTouch ? ' (touch)' : ''}`, async ({ browser }) => {
    test.setTimeout(180_000)
    const ctx = await browser.newContext({ ...size, storageState: session })
    const page = await ctx.newPage()
    for (const [key, path] of [['/', '/'], ['/jobs', '/jobs'], ['job', `/jobs/${ids.job}`], ['/schedule', '/schedule'], ['/roadblocks', '/roadblocks'],
      ...['costs', 'files', 'closeout'].map((t) => ['tab', `/jobs/${ids.job}?tab=${t}`])]) {
      await page.goto(path)
      await expect(page.locator('h1')).toHaveCount(1)
      await expect(page.locator('h1')).not.toBeEmpty()
      await page.waitForLoadState('networkidle')
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(over, `${path}: no sideways scroll at ${size.viewport.width} px`).toBeLessThanOrEqual(0)
      if (size.viewport.width < 1024 || size.hasTouch) {
        const short = await page.locator(own[key]).evaluateAll((els) => els.filter((e) => {
          const r = e.getBoundingClientRect()
          return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && r.height < 44
        }).map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().height)}px`))
        expect(short, `${path}: 44 px controls at ${size.viewport.width} px`).toEqual([])
      }
    }
    // The status reads as a word, not colour alone.
    await page.goto('/jobs')
    await expect(page.locator('tr').filter({ has: page.getByRole('link', { name: 'J-98001', exact: true }) })).toContainText('Active')
    const row = page.locator('tr').filter({ has: page.getByRole('link', { name: 'J-98001', exact: true }) })
    await expect(row).toContainText('Today')
    await expect(row).toContainText('1 problem')
    await page.goto(`/jobs/${ids.job}`)
    await expect(page.getByRole('region', { name: 'Open items' })).toContainText('No power at the gate pedestal')
    await page.goto(`/jobs/${ids.job}?tab=plan`)
    await expect(page.getByRole('tablist', { name: 'Work' }).getByRole('tab', { name: 'Timeline', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.goto('/roadblocks')
    await expect(page.getByRole('list', { name: 'Roadblocks' }).locator(':scope > li').first()).toContainText('Open')
    await ctx.close()
  })
}
