import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { signIn } from './helpers'

// Office home dashboard (spec 2026-11-30): the widgets' figures for a seeded job, then the spec's "Done when" walk.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

// Backdated (and this week, possibly later today) time and a bid without an estimate skip the guards, as postgres.
const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })

const ids = { customer: crypto.randomUUID(), job: crypto.randomUUID(), done: crypto.randomUUID(), section: crypto.randomUUID(), task: crypto.randomUUID(), visit: crypto.randomUUID(), project: crypto.randomUUID() }
// A second office person, made for this run only; the password never leaves the test.
const second = { email: `dash-b-${Date.now()}@example.test`, password: crypto.randomUUID() }

// This Arizona week's Monday, and an Arizona wall-clock time on a day of it (Arizona is UTC−7 all year).
const monday = (() => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
})()
const az = (dayOffset: number, hhmm: string) => {
  const d = new Date(`${monday}T${hhmm}:00-07:00`)
  d.setUTCDate(d.getUTCDate() + dayOffset)
  return d.toISOString()
}
const wednesday = new Date(az(2, '12:00')).toISOString().slice(0, 10)

const order = (page: Page) => page.locator('[data-widget]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-widget')}:${e.getAttribute('data-size')}`))
const DEFAULT = ['actions:f', 'problems:l', 'todo:s', 'risk:l', 'onsite:s', 'labor:l', 'backlog:s', 'hours:m', 'money:m', 'margins:m', 'week:m', 'schedule:f']

test.beforeAll(async () => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data, error } = await admin.auth.admin.createUser({ email: second.email, password: second.password, email_confirm: true })
  if (error) throw error
  const profile = await admin.from('profiles').upsert({ id: data.user.id, full_name: 'Bea Office', role: 'office' })
  expect(profile.error).toBeNull()

  // J-96001: 40 bid hours at $50/h, value $4,000, billed $300. Dev Tech: 14 h on Mon, Tue and Wed (42 h, overtime),
  // 8 h last Tuesday; a visit on Wednesday at 11:30 pm. A sent estimate ($1,500) and one accepted today ($2,500);
  // a phased project whose phase 1 was accepted today ($1,000) and phase 2 is sent ($500).
  // J-96002, finished 30 days ago: value $1,000, bid 10 h at $80/h with $80 overhead (10%), all 10 h used.
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.customer}', 'Dash Customer');
    insert into public.jobs (id, job_number, customer_id, title) values ('${ids.job}', 96001, '${ids.customer}', 'Dash job');
    insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents, labour_cost_cents,
      overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours)
      values ('${ids.job}', '${ids.section}', 'Cameras', 1, false, 0, 200000, 0, 0, 400000, 400000, 40);
    insert into public.tasks (id, job_id, section_id, title) values ('${ids.task}', '${ids.job}', '${ids.section}', 'Cameras');
    insert into public.time_entries (job_id, task_id, user_id, started_at, ended_at)
      select '${ids.job}', '${ids.task}', p.id, s, e from public.profiles p,
        (values ('${az(0, '06:00')}'::timestamptz, '${az(0, '20:00')}'::timestamptz), ('${az(1, '06:00')}', '${az(1, '20:00')}'),
                ('${az(2, '06:00')}', '${az(2, '20:00')}'), ('${az(-6, '08:00')}', '${az(-6, '16:00')}')) v(s, e)
      where p.full_name = 'Dev Tech';
    insert into public.job_schedules (id, job_id, title, starts_at, ends_at) values ('${ids.visit}', '${ids.job}', 'Late pull', '${az(2, '23:30')}', '${az(3, '01:30')}');
    insert into public.job_schedule_assignees (schedule_id, job_id, user_id) select '${ids.visit}', '${ids.job}', id from public.profiles where full_name = 'Dev Tech';
    insert into public.jobs (id, job_number, customer_id, title, status) values ('${ids.done}', 96002, '${ids.customer}', 'Dash done', 'complete');
    insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents, labour_cost_cents,
      overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours)
      values ('${ids.done}', '${ids.section}', 'Cameras', 1, false, 0, 80000, 8000, 0, 100000, 100000, 10);
    insert into public.time_entries (job_id, user_id, started_at, ended_at)
      select '${ids.done}', id, now() - interval '30 days 10 hours', now() - interval '30 days' from public.profiles where full_name = 'Dev Tech';
    insert into public.job_billed (job_id, billed_cents, as_of) values ('${ids.job}', 30000, current_date);
    insert into public.estimates (customer_id, estimator_id, estimate_number, title, status, value_cents, accepted_at)
      select '${ids.customer}', p.id, n, t, s::public.estimate_status, v, a from public.profiles p,
        (values (96001, 'Dash sent', 'sent', 150000, null::timestamptz), (96002, 'Dash won', 'accepted', 250000, now())) x(n, t, s, v, a)
      where p.full_name = 'Office Admin';
    insert into public.estimates (id, customer_id, estimator_id, estimate_number, title, status, is_project, value_cents)
      select '${ids.project}', '${ids.customer}', id, 96003, 'Dash project', 'draft', true, 0 from public.profiles where full_name = 'Office Admin';
    insert into public.estimates (customer_id, estimator_id, estimate_number, title, status, value_cents, accepted_at, parent_estimate_id, phase_no)
      select '${ids.customer}', p.id, n, t, s::public.estimate_status, v, a, '${ids.project}', ph from public.profiles p,
        (values (96004, 'Dash phase 1', 'accepted', 100000, now(), 1), (96005, 'Dash phase 2', 'sent', 50000, null::timestamptz, 2)) x(n, t, s, v, a, ph)
      where p.full_name = 'Office Admin';
  `)
})

test('each widget shows the seeded job\'s figures', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await expect.poll(() => order(page)).toEqual(DEFAULT)

  const labor = page.getByRole('region', { name: 'Labor: bid vs actual' })
  await expect(labor.getByTestId('labor-week')).toHaveText('This week 42 h · labor $2,100.00')
  await expect(labor.locator('[data-labor-job="J-96001 Dash job"]')).toContainText('50 h of 40 h (125%)')

  const schedule = page.getByRole('region', { name: 'Team schedule' })
  const dev = schedule.locator('[data-schedule-person="Dev Tech"]')
  await expect(dev.locator(`[data-day="${wednesday}"]`)).toHaveText(/J-96001\s*11:30\sPM/)
  await expect(dev.locator(`[data-day="${monday}"]`)).toHaveText('Free')
  await expect(schedule.locator('[data-schedule-person="Dev Supervisor"]').locator(`[data-day="${wednesday}"]`)).toHaveText('Free')
  await dev.locator(`[data-day="${wednesday}"]`).getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${ids.job}$`))
  await page.goBack()

  const hours = page.getByRole('region', { name: 'Hours by tech' }).locator('[data-hours-person="Dev Tech"]')
  await expect(hours).toContainText('Overtime')
  await expect(hours).toContainText('This week42 h')
  await expect(hours).toContainText('Last week8 h')

  const money = page.getByRole('region', { name: 'Money summary' })
  await expect(money).toContainText('Open estimates$2,000.00')
  await expect(money).toContainText('Won this month$3,500.00')
  await expect(money).toContainText('Work in progress$4,000.00')
  await expect(money).toContainText('Billed$300.00')
  await expect(money).toContainText('Earned, not billed (per job)$3,700.00')

  // J-96002: gross (1,000 − 800) ÷ 1,000; net takes off 10% overhead on the actual 800: under the 20% floor, so red.
  // The seeded quotes have no version to price, so those rows have no margin.
  const margins = page.getByRole('region', { name: 'Margins' })
  const done = margins.locator('[data-margins="Finished jobs, last 90 days"]')
  await expect(done).toHaveText(/20\.00%\s*12\.00%/)
  await expect(done.locator('td').nth(1)).toHaveClass(/text-destructive/)
  await expect(margins.locator('[data-margins="Open quotes"]')).toHaveText(/—\s*—/)

  // the link lands on the same figure under the WIP total
  await money.getByRole('link', { name: 'Earned, not billed (per job)' }).click()
  await expect(page.getByTestId('wip-unbilled')).toHaveText('Earned, not billed across jobs: $3,700.00')
})

test('an office person moves, sizes and removes widgets, saves, and sees it again; another office person keeps the default', async ({ page, browser }) => {
  await page.goto('/login')
  await signIn(page)
  await expect.poll(() => order(page)).toEqual(DEFAULT)
  await page.getByRole('button', { name: 'Customize' }).click()

  // Team schedule to the top with the keyboard: Space lifts it, the arrows move it, Space drops it
  const handle = page.getByRole('button', { name: 'Move Team schedule' })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(page.getByText('Team schedule is over Team schedule.')).toBeAttached()
  // the sensor starts listening for arrows a moment after the lift; a person never presses that fast, a test can
  await expect(async () => {
    await page.keyboard.press('ArrowUp')
    await expect(page.getByText('Team schedule is over My action items.')).toBeAttached({ timeout: 500 })
  }).toPass()
  await page.keyboard.press('Space')
  await expect(page.getByText('Team schedule dropped at position 1.')).toBeAttached()
  await expect.poll(async () => (await order(page))[0]).toBe('schedule:f')

  await page.getByLabel('Size of Labor: bid vs actual').selectOption('Full width')
  await page.getByRole('button', { name: 'Resize Hours by tech' }).click() // Medium → Large
  await page.getByRole('button', { name: 'Remove widget Money summary' }).click()
  await expect(page.getByLabel('Add widget').locator('option', { hasText: 'Money summary' })).toHaveCount(1)
  const saved = await order(page)
  expect(saved).toContain('labor:f')
  expect(saved).toContain('hours:l')
  expect(saved.some((w) => w.startsWith('money'))).toBe(false)
  await page.getByRole('button', { name: 'Save layout' }).click()
  await expect(page.getByText('Layout saved')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Customize' })).toBeVisible()

  await page.reload()
  await expect.poll(() => order(page)).toEqual(saved)
  await expect(page.getByRole('region', { name: 'Money summary' })).toHaveCount(0)

  // Bea, also office, still has the default
  const other = await browser.newContext()
  const bea = await other.newPage()
  await bea.goto('/login')
  await bea.getByLabel('Email').fill(second.email)
  await bea.getByLabel('Password').fill(second.password)
  await bea.getByRole('button', { name: 'Sign in' }).click()
  await expect(bea).toHaveURL(/\/$/)
  await expect.poll(() => order(bea)).toEqual(DEFAULT)
  await other.close()

  // Reset to default brings the full set back (not saved, so Cancel leaves the saved layout)
  await page.getByRole('button', { name: 'Customize' }).click()
  await page.getByRole('button', { name: 'Reset to default' }).click()
  await expect.poll(() => order(page)).toEqual(DEFAULT)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => order(page)).toEqual(saved)
})

test('on a 375 px phone the saved layout is one column with no sideways scroll, and Customize only moves and removes', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const page = await phone.newPage()
  await page.goto('/login')
  await signIn(page)
  await expect.poll(async () => (await order(page))[0]).toBe('schedule:f')
  await page.waitForLoadState('networkidle')
  const lefts = await page.locator('[data-widget]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)))
  expect(new Set(lefts).size, 'every widget starts at the same left edge').toBe(1)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(over, 'no sideways scroll').toBeLessThanOrEqual(0)

  await page.getByRole('button', { name: 'Customize' }).click()
  await expect(page.getByRole('button', { name: 'Move Team schedule' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove widget Team schedule' })).toBeVisible()
  await expect(page.getByLabel('Size of Team schedule')).toHaveCount(0)
  await expect(page.getByLabel('Add widget')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Reset to default' })).toHaveCount(0)
  const short = () => page.locator('[data-dashboard] [role="group"] button, [data-dashboard-header] button, [data-dashboard] td a').evaluateAll((els) =>
    els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent))
  expect(await short(), 'Customize controls and Team schedule visits are 44 px tall').toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 700, height: 900 })
  expect(await short(), 'and still 44 px up to 767 px').toEqual([])
  await phone.close()
})

test('a save over a layout another tab changed is refused with a Reload', async ({ browser }) => {
  const ctx = await browser.newContext()
  const a = await ctx.newPage()
  await a.goto('/login')
  await signIn(a)
  const b = await ctx.newPage()
  await b.goto('/')
  for (const p of [a, b]) {
    await expect.poll(async () => (await order(p))[0]).toBe('schedule:f')
    await p.getByRole('button', { name: 'Customize' }).click()
  }
  await a.getByRole('button', { name: 'Remove widget Crews on site' }).click()
  await a.getByRole('button', { name: 'Save layout' }).click()
  await expect(a.getByText('Layout saved')).toBeVisible()
  const saved = await order(a)

  await b.getByRole('button', { name: 'Remove widget Waiting on you' }).click()
  await b.getByRole('button', { name: 'Save layout' }).click()
  await expect(b.getByText('Your layout changed in another tab. Reload to see it.')).toBeVisible()
  await b.getByRole('button', { name: 'Reload' }).click()
  await expect.poll(() => order(b)).toEqual(saved)
  await expect(b.getByText('Your layout changed in another tab.')).toHaveCount(0)
  await ctx.close()
})

test('a layout that can\'t be read shows the error with Retry and keeps Customize off', async ({ page }) => {
  await page.route('**/rest/v1/home_layouts*', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, body: '{}' }) : r.continue()))
  await page.goto('/login')
  await signIn(page)
  const error = page.getByRole('alert').filter({ hasText: 'Could not load your layout.' })
  await expect(error).toBeVisible({ timeout: 20_000 }) // after the query's retries
  await expect(page.getByRole('button', { name: 'Customize' })).toBeDisabled()
  await page.unroute('**/rest/v1/home_layouts*')
  await error.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('button', { name: 'Customize' })).toBeEnabled()
  await expect(error).toHaveCount(0)
})
