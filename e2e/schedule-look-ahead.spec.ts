import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { signIn } from './helpers'

// The schedule's Look-ahead (spec 2026-12-06): drag a tray visit onto a person (their tasks follow), drag a bar sideways,
// Undo, Move… on a touch phone, the double-booking banner, and no sideways page scroll. Serial; the database is reset after.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const psql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A`, { input: q }).toString().trim()

const ids = {
  customer: crypto.randomUUID(), gate: crypto.randomUUID(), clinic: crypto.randomUUID(), depot: crypto.randomUUID(),
  task: crypto.randomUUID(), tray: crypto.randomUUID(), side: crypto.randomUUID(), cf1: crypto.randomUUID(), cf2: crypto.randomUUID(),
}
// Next week's weekdays in Arizona (UTC−7 all year): always inside the default 3-week look-ahead, never a weekend.
const nextMonday = (() => {
  const d = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 7)
  return d.toISOString().slice(0, 10)
})()
const day = (n: number) => {
  const d = new Date(`${nextMonday}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const at = (n: number, hh: string) => `${day(n)}T${hh}:00-07:00`
const userId = (name: string) => `(select id from public.profiles where full_name = '${name}')`
const visitPeople = (visit: string) => psql(`select string_agg(p.full_name, ',' order by p.full_name) from public.job_schedule_assignees a join public.profiles p on p.id = a.user_id where a.schedule_id = '${visit}';`)
const visitDay = (visit: string) => psql(`select to_char(starts_at at time zone 'America/Phoenix', 'YYYY-MM-DD') from public.job_schedules where id = '${visit}';`)

let session: Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>

test.beforeAll(async ({ browser }) => {
  // J-97001: an unassigned visit next Tuesday linked to an open task. J-97002: Dev Tech next Wednesday.
  // J-97003: Dev Supervisor on two overlapping visits next Thursday.
  psql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.customer}', 'Ahead Farms');
    insert into public.jobs (id, job_number, customer_id, customer_name, title, status) values
      ('${ids.gate}', 97001, '${ids.customer}', 'Ahead Farms', 'Ahead gate', 'active'),
      ('${ids.clinic}', 97002, '${ids.customer}', 'Ahead Farms', 'Ahead clinic', 'active'),
      ('${ids.depot}', 97003, '${ids.customer}', 'Ahead Farms', 'Ahead depot', 'active');
    insert into public.tasks (id, job_id, title) values ('${ids.task}', '${ids.gate}', 'Pull gate cable');
    insert into public.job_schedules (id, job_id, title, starts_at, ends_at) values
      ('${ids.tray}', '${ids.gate}', '', '${at(1, '07:00')}', '${at(1, '15:00')}'),
      ('${ids.side}', '${ids.clinic}', '', '${at(2, '07:00')}', '${at(2, '15:00')}'),
      ('${ids.cf1}', '${ids.depot}', 'Morning', '${at(3, '08:00')}', '${at(3, '12:00')}'),
      ('${ids.cf2}', '${ids.depot}', 'Midday', '${at(3, '10:00')}', '${at(3, '14:00')}');
    insert into public.job_schedule_tasks (schedule_id, job_id, task_id) values ('${ids.tray}', '${ids.gate}', '${ids.task}');
    insert into public.job_schedule_assignees (schedule_id, job_id, user_id) values
      ('${ids.side}', '${ids.clinic}', ${userId('Dev Tech')}),
      ('${ids.cf1}', '${ids.depot}', ${userId('Dev Supervisor')}),
      ('${ids.cf2}', '${ids.depot}', ${userId('Dev Supervisor')});
  `)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await signIn(page)
  session = await context.storageState()
  await context.close()
})

const centre = async (l: Locator) => {
  await l.scrollIntoViewIfNeeded()
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
// A mouse drag in small steps (dnd-kit starts on a 4 px move). Both ends are measured before the drag starts.
async function drag(page: Page, from: Locator, to: Locator) {
  const a = await centre(from)
  const box = (await to.boundingBox())!
  const b = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(a.x + 10, a.y + 10, { steps: 4 })
  await page.mouse.move(b.x, b.y, { steps: 12 })
  await page.mouse.up()
}
const lane = (page: Page, name: string) => page.locator(`[data-ahead-lane="${name}"]`)
const toast = (page: Page, text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text })

test('desktop: the banner, a tray visit dragged onto a person takes its tasks, a bar dragged sideways, Undo', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: session, viewport: { width: 1600, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto('/schedule')
  // From lg up the Look-ahead is the default; Day / Week / Month and Gantt are still there.
  const grid = page.getByRole('region', { name: 'Look-ahead' })
  await expect(grid).toBeVisible()
  for (const name of ['day', 'week', 'month']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Gantt' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Look-ahead' }).getByRole('button', { name: '3 wk' })).toHaveAttribute('aria-pressed', 'true')

  // The double-booking: both bars hatched red and a banner
  await expect(lane(page, 'Dev Supervisor').locator('[data-conflict]')).toHaveCount(2)
  await expect(page.getByRole('status').filter({ hasText: /Dev S\. is double-booked .*\(J-97003 \+ J-97003\)/ })).toBeVisible()

  // Tray → Dev Tech on next Monday: on the visit, and on its linked task
  const tray = page.getByRole('region', { name: 'Unassigned visits' }).getByRole('button', { name: /J-97001/ })
  await drag(page, tray, lane(page, 'Dev Tech').locator(`[data-cell-day="${day(0)}"]`))
  await expect(toast(page, 'Moved J-97001 to Dev')).toContainText('1 task')
  await expect(lane(page, 'Dev Tech').locator(`[data-bar="${ids.tray}:${psql(`select ${userId('Dev Tech')};`)}"]`)).toBeVisible()
  expect(visitPeople(ids.tray)).toBe('Dev Tech')
  expect(visitDay(ids.tray)).toBe(day(0))
  expect(psql(`select count(*) from public.task_assignees where task_id = '${ids.task}' and user_id = ${userId('Dev Tech')};`)).toBe('1')

  // Sideways: Wednesday → Friday keeps the person and the times
  const bar = lane(page, 'Dev Tech').locator(`[data-bar^="${ids.side}:"] > button`)
  await drag(page, bar, lane(page, 'Dev Tech').locator(`[data-cell-day="${day(4)}"]`))
  await expect(toast(page, 'Moved J-97002')).toBeVisible()
  await expect.poll(() => visitDay(ids.side)).toBe(day(4))
  expect(psql(`select to_char(starts_at at time zone 'America/Phoenix', 'HH24:MI') from public.job_schedules where id = '${ids.side}';`)).toBe('07:00')
  expect(visitPeople(ids.side)).toBe('Dev Tech')

  // Undo puts it back
  await toast(page, 'Moved J-97002').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Move undone')).toBeVisible()
  await expect.poll(() => visitDay(ids.side)).toBe(day(2))
  await ctx.close()
})

test('Move… on a 390 px touch phone hands the visit to another person', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: session, viewport: { width: 390, height: 844 }, hasTouch: true })
  const page = await ctx.newPage()
  await page.goto('/schedule?view=ahead&range=3')
  await lane(page, 'Dev Tech').locator(`[data-bar^="${ids.side}:"] > button`).tap()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Move…' }).tap()
  const sheet = page.getByRole('dialog', { name: 'Move J-97002' })
  await sheet.getByLabel('Move to').selectOption({ label: 'Dev Supervisor' })
  await sheet.getByLabel('Start').fill(day(1))
  await sheet.getByRole('button', { name: 'Move', exact: true }).tap()
  await expect(toast(page, 'Moved J-97002 to Dev')).toBeVisible()
  await expect.poll(() => visitPeople(ids.side)).toBe('Dev Supervisor')
  expect(visitDay(ids.side)).toBe(day(1))
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways page scroll at 390 px').toBeLessThanOrEqual(0)
  await ctx.close()
})

for (const viewport of [{ width: 1440, height: 960 }, { width: 768, height: 1024 }]) {
  test(`no sideways page scroll at ${viewport.width} px touch; bars and handles are 44 px`, async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: session, viewport, hasTouch: true })
    const page = await ctx.newPage()
    await page.goto('/schedule?view=ahead&range=month')
    await expect(page.getByRole('region', { name: 'Look-ahead' }).locator('[data-bar]').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `no sideways page scroll at ${viewport.width} px`).toBeLessThanOrEqual(0)
    await expect(page.getByRole('button', { name: 'Weekends' })).toHaveCSS('min-height', '44px')
    const short = await page.locator('[data-bar] > button, [data-stretch]').evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && Math.min(r.height, r.width) < 44).length)
    expect(short, '44 px targets on a touch screen').toBe(0)
    await ctx.close()
  })
}
