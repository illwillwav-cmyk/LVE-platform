import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signInTech } from './helpers'

// The Studio tech phone screens (docs/superpowers/specs/2026-12-06-lve-studio-phone-screens-design.md) at 375 with
// touch, 768, and a Surface Pro at 1440×960 with touch.

// The tech's own job, so the spec does not lean on data an earlier spec left behind.
test.beforeAll(() => {
  const customer = crypto.randomUUID(), job = crypto.randomUUID(), task = crypto.randomUUID()
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: `
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${customer}', 'Tech Studio');
    insert into public.jobs (id, job_number, customer_id, customer_name, title) values ('${job}', 98501, '${customer}', 'Tech Studio', 'Tech studio gate cameras');
    insert into public.tasks (id, job_id, title) values ('${task}', '${job}', 'Pull cable to the gate');
    insert into public.task_assignees (task_id, job_id, user_id) select '${task}', '${job}', id from public.profiles where full_name = 'Dev Tech';
  ` })
})

async function tech(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true })
  const page = await context.newPage()
  await page.goto('/login')
  await signInTech(page)
  return page
}

async function openAJob(page: Page) {
  await page.locator('main').getByRole('link', { name: /J-\d+/ }).first().click()
  await expect(page.getByRole('navigation', { name: 'This job' })).toBeVisible()
}

test('375: greeting, uppercase labels keep their names, the problem sheet\'s tiles fill the note', async ({ browser }) => {
  const page = await tech(browser, 375, 812)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (morning|afternoon|evening)/)
  // CSS uppercases the label; the heading's name is still as written.
  const other = page.getByRole('heading', { name: 'Your other jobs', exact: true })
  await expect(other).toBeVisible()
  await expect(other).toHaveCSS('text-transform', 'uppercase')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  await openAJob(page)
  await expect(page.getByRole('heading', { name: 'My tasks', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Report a problem' }).click()
  const sheet = page.getByRole('dialog', { name: 'Report a problem' })
  await sheet.getByRole('group', { name: 'Kind of problem' }).getByRole('button', { name: 'No power' }).click()
  await expect(sheet.getByLabel(/What.s wrong\?/)).toHaveValue('No power. ')
  await sheet.getByRole('group', { name: 'Kind of problem' }).getByRole('button', { name: 'Damaged' }).click()
  await expect(sheet.getByLabel(/What.s wrong\?/)).toHaveValue('Damaged. ')
  const send = sheet.getByRole('button', { name: 'Send', exact: true })
  expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(54)
  // a bottom sheet on a phone
  const box = (await sheet.boundingBox())!
  expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(811)
})

test('768: no tab bar, sheets are centred panels', async ({ browser }) => {
  const page = await tech(browser, 768, 1024)
  await expect(page.getByRole('navigation', { name: 'Tech quick navigation' })).toBeHidden()
  await openAJob(page)
  await page.getByRole('button', { name: 'Prints', exact: true }).click()
  const box = (await page.getByRole('dialog').first().boundingBox())!
  expect(box.width).toBeLessThanOrEqual(560)
  expect(box.y).toBeGreaterThan(0)
})

test('1440×960 touch: Today in two columns, 44 px controls on the job, Plans without the right column', async ({ browser }) => {
  const page = await tech(browser, 1440, 960)
  const [left, right] = await Promise.all([
    page.getByRole('heading', { level: 1 }).boundingBox(),
    page.getByRole('heading', { name: 'Your other jobs', exact: true }).boundingBox(),
  ])
  expect(right!.x).toBeGreaterThan(left!.x + 400)

  await openAJob(page)
  await expect(page.locator('main aside')).toHaveCount(2)
  const short = await page.locator('main').locator('button, a, select, input:not([type=file])').evaluateAll((els) => els
    .filter((el) => el.checkVisibility() && el.getBoundingClientRect().height < 44).map((el) => el.textContent || el.getAttribute('aria-label')))
  expect.soft(short, 'controls under 44 px').toEqual([])
  await page.goto(`${page.url().split('?')[0]}?view=plans`)
  await expect(page.locator('main aside')).toHaveCount(1)
})
