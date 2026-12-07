import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { pageToScreen, type Pt } from '@/lib/takeoff/geometry'
import { signIn, signInSupervisor, signInTech } from './helpers'
import { clickPage, E, officeClient, seedTakeoff, settledView } from './takeoff-helpers'

// Job plans with pins (spec 2026-12-05): a job's Plans seeded from its estimate's takeoff, a sheet uploaded by the office,
// pins dropped by a tech on a phone, a supervisor and the office, what a tech on another job sees, the takeoff guard,
// and View as. The pins all go on E-101 (the takeoff fixture's page 1, geometry E).
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const ids = { job: '', other: '', estimate: '' }
const TASK = 'Pull cable to IDF'
const SPOT: Pt = [1000, 1300]   // page point of the tech's task pin, left of the middle (clear of the phone's + Pin)

// An accepted takeoff estimate as a job: Dev Tech is on it through one task; the RFI is the office's to pin.
async function takeoffJob(): Promise<{ job: string; estimate: string }> {
  const s = await seedTakeoff()
  const job = ok(await s.db.rpc('accept_estimate_to_job', {
    p_estimate_id: s.estimateId, p_alternate_ids: [], p_value_cents: 100_000, p_materials: [],
    p_baseline: [{ section_id: s.sectionId, material_cost_cents: 0, labour_cost_cents: 0, labour_hours: 0,
      overhead_cents: 0, material_sell_cents: 0, labour_sell_cents: 0, sell_cents: 100_000 }],
  }))
  return { job, estimate: s.estimateId }
}

test.beforeAll(async () => {
  const db = await officeClient()
  const a = await takeoffJob()
  ids.job = a.job; ids.estimate = a.estimate
  const tech = ok(await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  const task = ok(await db.from('tasks').insert({ job_id: ids.job, title: 'Mount lobby domes', sort_order: 10 }).select('id').single())
  ok(await db.from('task_assignees').insert({ task_id: task.id, job_id: ids.job, user_id: tech.id }).select())
  const job = ok(await db.from('jobs').select('customer_id').eq('id', ids.job).single())
  ok(await db.from('rfis').insert({ job_id: ids.job, customer_id: job.customer_id, subject: 'Lobby mounting height' }).select())
  // A second job with plans of its own that Dev Tech is not on
  ids.other = (await takeoffJob()).job
  expect(ok(await db.rpc('seed_job_sheets', { p_job: ids.other }))).toBe(3)
})

const viewer = (p: Page) => p.getByTestId('sheet-viewer')
const pinButton = (p: Page, name: RegExp) => p.locator('[data-pin-id]').and(p.getByRole('button', { name }))
const shape = (p: Page, name: RegExp) => pinButton(p, name).locator('circle[r="16"], polygon, rect')

// The viewer, fitted and scrolled so its middle is in the middle of the window (clear of sticky bars).
async function showPlan(p: Page) {
  await expect(viewer(p).and(p.locator('[data-zoom]'))).toBeVisible()
  await viewer(p).evaluate((el) => el.scrollIntoView({ block: 'center' }))
}

// + Pin (the header button on a computer, the round one on a phone), the kind, then a tap at page point `at`.
async function dropAt(p: Page, kind: RegExp, at: Pt) {
  await showPlan(p)
  await p.getByRole('button', { name: /^(Pin|Drop a pin)$/ }).click()
  await p.getByRole('dialog', { name: 'Drop a pin' }).getByRole('button', { name: kind }).click()
  await expect(p.getByRole('status').filter({ hasText: /Tap the plan where the .* pin goes\./ })).toBeVisible()
  await showPlan(p)
  await clickPage(p, at, E)
}

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const p = await ctx.newPage()
  await p.goto('/login')
  await signInTech(p)
  return p
}

test('the office opens the job’s Plans, seeded from the takeoff, and uploads a one-page PDF', async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.job}?tab=plans`)
  const strip = page.getByRole('navigation', { name: 'Sheets' })
  for (const n of ['E-101', 'E-102', 'E-103']) await expect(strip.getByRole('button', { name: new RegExp(`^${n}`) })).toBeVisible()

  await page.getByLabel('Upload sheets').setInputFiles('e2e/fixtures/site-search.pdf')
  const pick = page.getByRole('dialog')
  await pick.getByRole('checkbox', { name: 'site-search p1' }).check()
  await pick.getByRole('button', { name: 'Import 1 sheet' }).click()
  const naming = page.getByRole('dialog', { name: 'Rename sheet' })   // one new sheet
  await expect(naming).toBeVisible({ timeout: 120_000 })
  await naming.getByLabel('Sheet number 1').fill('A-201')
  await naming.getByLabel('Title 1').fill('Rack elevation')
  await naming.getByRole('button', { name: 'Save' }).click()
  await expect(naming).toBeHidden()
  await expect(strip.getByRole('button', { name: /^A-201\s*Rack elevation/ })).toBeVisible()

  const db = await officeClient()
  const sheets = ok(await db.from('job_sheets').select('sheet_number, takeoff_sheet_id').eq('job_id', ids.job).order('sort_order'))
  expect(sheets.map((s) => [s.sheet_number, !!s.takeoff_sheet_id])).toEqual([['E-101', true], ['E-102', true], ['E-103', true], ['A-201', false]])
})

test('a tech on a phone drops a task pin that stays put after a reload, and starts it (the pin turns amber)', async ({ browser }) => {
  test.setTimeout(150_000)
  const tech = await phone(browser)
  await tech.goto(`/my/jobs/${ids.job}?view=plans`)
  await dropAt(tech, /^Task/, SPOT)
  const form = tech.getByRole('dialog', { name: 'New task pin' })
  await form.getByLabel('Title').fill(TASK)
  await form.getByRole('button', { name: 'Create task' }).click()
  await expect(form).toBeHidden()
  const pin = pinButton(tech, new RegExp(`^Task T-1: ${TASK}, To do$`))
  await expect(pin).toBeVisible()

  // Saved where it was tapped; the tech is on the new task
  const db = await officeClient()
  const row = ok(await db.from('plan_pins').select('x, y, task_id, tasks(task_assignees(profiles(full_name)))').eq('job_id', ids.job).eq('kind', 'task').single())
  expect(Math.abs(row.x - SPOT[0])).toBeLessThan(20)
  expect(Math.abs(row.y - SPOT[1])).toBeLessThan(20)
  expect(row.tasks!.task_assignees.map((a) => a.profiles?.full_name)).toEqual(['Dev Tech'])

  // In the list
  await tech.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^List/ }).click()
  await expect(tech.getByRole('region', { name: 'Pins' }).getByRole('button', { name: new RegExp(TASK) })).toBeVisible()

  // After a reload, on the plan at the same spot of the drawing
  await tech.reload()
  await showPlan(tech)
  await expect(pin).toBeVisible()
  const box = (await viewer(tech).boundingBox())!
  const [sx, sy] = pageToScreen([row.x, row.y], E, await settledView(tech))
  const mark = (await shape(tech, /^Task T-1/).boundingBox())!
  expect(Math.abs(mark.x + mark.width / 2 - (box.x + sx))).toBeLessThan(2)
  expect(Math.abs(mark.y + mark.height / 2 - (box.y + sy))).toBeLessThan(2)
  expect(mark.width).toBeGreaterThanOrEqual(32)
  await expect(shape(tech, /^Task T-1/)).toHaveAttribute('fill', '#6b7280')   // To do: grey

  // Open it, Start: In progress, amber
  await pin.click()
  const opened = tech.getByRole('dialog', { name: new RegExp(TASK) })
  await opened.getByRole('button', { name: 'Start' }).click()
  await expect.poll(async () => ok(await db.from('tasks').select('status').eq('id', row.task_id!).single()).status).toBe('in_progress')
  await tech.keyboard.press('Escape')
  await expect(opened).toBeHidden()
  await expect(pinButton(tech, new RegExp(`^Task T-1: ${TASK}, In progress$`))).toBeVisible()
  await expect(shape(tech, /^Task T-1/)).toHaveAttribute('fill', '#d97706')
  await tech.context().close()
})

test('a supervisor drops a problem pin', async ({ page }) => {
  await page.goto('/login')
  await signInSupervisor(page)
  await page.goto(`/field/jobs/${ids.job}`)
  await dropAt(page, /^Problem/, [2400, 1900])
  const form = page.getByRole('dialog', { name: 'Report a problem' })
  await form.getByLabel('What’s wrong?').fill('Ceiling grid blocks the IDF run')
  await form.getByRole('button', { name: 'Send' }).click()
  await expect(form).toBeHidden()
  await expect(pinButton(page, /^Problem P-1: Ceiling grid blocks the IDF run, Open$/)).toBeVisible()
  await expect(shape(page, /^Problem P-1/)).toHaveAttribute('fill', '#d7263d')   // open: red
})

test('the office pins an RFI', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.job}?tab=plans`)
  await dropAt(page, /^RFI/, [2600, 700])
  const form = page.getByRole('dialog', { name: 'RFI pin' })
  const select = form.getByLabel('RFI', { exact: true })
  await expect(select.locator('option', { hasText: 'Lobby mounting height' })).toBeAttached()
  await select.selectOption((await select.locator('option', { hasText: 'Lobby mounting height' }).getAttribute('value'))!)
  await form.getByRole('button', { name: 'Pin this RFI' }).click()
  await expect(form).toBeHidden()
  await expect(pinButton(page, /^RFI RFI-1: Lobby mounting height, Draft$/)).toBeVisible()
  await expect(page.locator('[data-pin-id]')).toHaveCount(3)
})

test('a tech can’t open the plans of a job they are not on', async ({ browser }) => {
  const tech = await phone(browser)
  await tech.goto(`/my/jobs/${ids.other}?view=plans`)
  await expect(tech.getByText('This job is not assigned to you.')).toBeVisible()
  await expect(viewer(tech)).toHaveCount(0)
  await tech.context().close()
})

test('a takeoff drawing on a job’s plans can’t be deleted', async () => {
  const db = await officeClient()
  const drawing = ok(await db.from('takeoff_drawings').select('id').eq('estimate_id', ids.estimate).single())
  const { error } = await db.rpc('delete_drawing', { p_id: drawing.id })
  expect(error?.message).toBe('This drawing is on a job\'s plans.')
  expect(ok(await db.from('takeoff_sheets').select('id').eq('drawing_id', drawing.id))).toHaveLength(3)
})

test('View as the tech shows the pins, without + Pin', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await page.getByLabel('View as').selectOption({ label: 'Dev Tech' })
  await expect(page).toHaveURL(/\/my$/)
  await page.goto(`/my/jobs/${ids.job}?view=plans`)
  await expect(page.getByRole('status').filter({ hasText: 'Viewing as Dev Tech — read only' })).toBeVisible()
  await showPlan(page)
  await expect(page.locator('[data-pin-id]')).toHaveCount(3)
  await expect(pinButton(page, new RegExp(`^Task T-1: ${TASK}, In progress$`))).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Pin|Drop a pin)$/ })).toHaveCount(0)
  // The tech's own task opened from its pin is read only too (it shows in the pin's dialog, outside the Tasks tab).
  await pinButton(page, /^Task T-1/).click()
  const opened = page.getByRole('dialog', { name: new RegExp(TASK) })
  await expect(opened.getByRole('button', { name: 'Blocked' })).toBeDisabled()
})

test('View as a supervisor opens a task pin read only', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await page.getByLabel('View as').selectOption({ label: 'Dev Supervisor' })
  await expect(page.getByRole('status').filter({ hasText: 'Viewing as Dev Supervisor — read only' })).toBeVisible()
  await page.goto(`/field/jobs/${ids.job}`)
  await showPlan(page)
  await pinButton(page, /^Task T-1/).click()
  await page.getByRole('button', { name: 'Open task' }).click()
  const task = page.getByRole('dialog', { name: /^Task J-/ })
  await expect(task.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(task.getByLabel('Status', { exact: true })).toBeDisabled()
})
