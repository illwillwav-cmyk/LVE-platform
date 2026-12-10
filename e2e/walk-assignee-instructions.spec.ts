import { expect, test, type Browser, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Design 2026-12-09: the office assigns a job walk to Dev Tech, who sees it on /my and in the bell, edits it, and can't
// open another walk; the office sets a special instruction on Dev Tech's task, the yellow box stops Dev Tech on opening
// the job with OK locked for 5 seconds, and the office then sees "Read by Dev".
test.describe.configure({ mode: 'serial' })

const run = crypto.randomUUID().slice(0, 6)
const siteA = `${run} Saguaro Way`, siteB = `${run} Mesquite Rd`
const instruction = `Demo the OpenEye server first.\nBack up its config (${run}).`
let walkA = '', walkB = '', jobId = '', taskTitle = ''

async function office(): Promise<SupabaseClient<Database>> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const phone = { viewport: { width: 375, height: 812 }, hasTouch: true }
const noSideScroll = async (p: Page, width: number) => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

async function techPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto('/login')
  await signInTech(page)
  return page
}

test('seed: two walks nobody is on, and a job with a task for Dev Tech', async () => {
  const db = await office()
  const { data: tech } = await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single()
  const { data: walks, error } = await db.from('job_walks').insert([
    { title: `Gate walk ${run}`, site_address: siteA },
    { title: `Barn walk ${run}`, site_address: siteB },
  ]).select('id')
  expect(error).toBeNull()
  ;[walkA, walkB] = walks!.map((w) => w.id)
  const customer = crypto.randomUUID(), site = crypto.randomUUID()
  expect((await db.from('customers').insert({ id: customer, name: `Clinic ${run}` })).error).toBeNull()
  expect((await db.from('properties').insert({ id: site, customer_id: customer, street1: `${run} Ocotillo Ln` })).error).toBeNull()
  const job = await db.rpc('create_job_from_site', { p_customer_id: customer, p_property_id: site, p_title: `Server swap ${run}`, p_details: '' })
  expect(job.error).toBeNull()
  jobId = job.data!
  taskTitle = `Swap server ${run}`
  const { data: task, error: taskError } = await db.from('tasks').insert({ job_id: jobId, title: taskTitle }).select('id').single()
  expect(taskError).toBeNull()
  expect((await db.from('task_assignees').insert({ task_id: task!.id, job_id: jobId, user_id: tech!.id })).error).toBeNull()
})

test('the office assigns walk A to Dev Tech', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/walks/${walkA}`)
  await page.getByRole('button', { name: /^Assigned to:/ }).click()
  // techs can be picked, listed under Techs (any number of people now: design 2026-12-09-lve-walk-multi-assignee)
  await expect(page.getByText('Techs', { exact: true })).toBeVisible()
  const box = page.getByRole('checkbox', { name: 'Dev Tech', exact: true })
  await box.click()
  await expect(box).toBeChecked()
  await expect(page.getByText('Dev Tech added to the walk')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('Dev Tech (375 px) sees walk A on Today and in the bell, edits it, and cannot open walk B', async ({ browser }) => {
  const page = await techPage(browser)
  const mine = page.getByRole('region', { name: 'My job walks' })
  await expect(mine.getByRole('link', { name: new RegExp(siteA) })).toBeVisible()
  await expect(mine).not.toContainText(siteB)
  await noSideScroll(page, 375)

  await page.getByRole('button', { name: /^Notifications, \d+ unread/ }).first().click()
  await expect(page.getByText(`assigned you a job walk: ${siteA}`)).toBeVisible()
  await page.keyboard.press('Escape')

  await mine.getByRole('link', { name: new RegExp(siteA) }).click()
  await expect(page).toHaveURL(new RegExp(`/my/walks/${walkA}$`))
  await expect(page.getByRole('heading', { name: `Gate walk ${run}` })).toBeVisible()
  // no booking, assigning, convert or delete in the tech app
  await expect(page.getByLabel('Assigned to')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'On the schedule' })).toHaveCount(0)
  await expect(page.getByLabel('Status').locator('option')).toHaveText(['Walking Site', 'Ready to Quote'])
  await noSideScroll(page, 375)

  await page.getByLabel('Scope of Work Notes').fill('Two gates, one reader each')
  await page.getByLabel('Scope of Work Notes').blur()
  await expect.poll(async () => (await (await office()).from('job_walks').select('scope_notes').eq('id', walkA).single()).data?.scope_notes)
    .toBe('Two gates, one reader each')

  await page.goto(`/my/walks/${walkB}`)
  await expect(page.getByText('Could not load the job walk.')).toBeVisible()
  await expect(page.getByText(`Barn walk ${run}`)).toHaveCount(0)
})

test('the office sets a special instruction on Dev Tech’s task', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${jobId}?tab=tasks`)
  await page.locator('[data-task-row]').filter({ hasText: taskTitle }).getByRole('button', { name: 'Open' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Special instruction').fill(instruction)
  await dlg.getByLabel('Special instruction').blur()
  await expect(dlg).toContainText('Not read yet')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-task-row]').filter({ hasText: taskTitle })).toContainText('Special instruction:')
})

test('Dev Tech opens the job: the yellow box, OK locked about 5 s, then the office sees Read by', async ({ browser }) => {
  const page = await techPage(browser)
  await page.goto(`/my/jobs/${jobId}`)
  const box = page.getByRole('alertdialog', { name: 'Special instruction' })
  await expect(box).toBeVisible()
  await expect(box).toContainText(taskTitle)
  await expect(box).toContainText('Back up its config')
  const ok = box.getByRole('button', { name: /^OK/ })
  await expect(ok).toBeDisabled()
  await expect(ok).toHaveText(/^OK \([45]\)$/)
  expect((await ok.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page, 375)
  await page.keyboard.press('Escape')                 // no way out but OK
  await page.mouse.click(5, 5)
  await expect(box).toBeVisible()
  await page.waitForTimeout(3000)
  await expect(ok).toBeDisabled()                     // still locked about 3 s in
  await expect(ok).toBeEnabled({ timeout: 4000 })
  await expect(ok).toHaveText('OK')
  await ok.click()
  await expect(box).toHaveCount(0)
  // the task card keeps the instruction in an amber box
  await expect(page.getByRole('note', { name: 'Special instruction' })).toContainText('Demo the OpenEye server first.')

  // once a day: opening the job again (and Start) doesn't pop it again
  await page.reload()
  await expect(page.getByRole('heading', { name: new RegExp(`Server swap ${run}`) }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  const officePage = await (await browser.newContext()).newPage()
  await officePage.goto('/login')
  await signIn(officePage)
  await officePage.goto(`/jobs/${jobId}?tab=tasks`)
  await officePage.locator('[data-task-row]').filter({ hasText: taskTitle }).getByRole('button', { name: 'Open' }).click()
  await expect(officePage.getByRole('dialog').getByRole('list', { name: 'Who read it' })).toContainText(/Read by Dev · \w{3} \d+, \d+:\d\d(am|pm)/)
})

// The two gaps after release f473631: a supervisor starting a task from the shared field Tasks list gets the box, and
// an instruction the office adds while the tech has the job open pops without a reload.
test('a supervisor (Surface 1440×960 touch) starting a task from the field Tasks list gets the box first', async ({ browser }) => {
  const db = await office()
  const { data: sup } = await db.from('profiles').select('id').eq('full_name', 'Dev Supervisor').single()
  const title = `Aim cameras ${run}`
  const { data: task, error } = await db.from('tasks').insert({ job_id: jobId, title, special_instruction: `Ask the GC before drilling (${run}).` }).select('id').single()
  expect(error).toBeNull()
  expect((await db.from('task_assignees').insert({ task_id: task!.id, job_id: jobId, user_id: sup!.id })).error).toBeNull()

  const page = await (await browser.newContext({ viewport: { width: 1440, height: 960 }, hasTouch: true })).newPage()
  await page.goto('/login')
  await signInSupervisor(page)
  await page.goto('/field/tasks')
  const row = page.locator('[data-task-row]').filter({ hasText: title })
  await row.getByLabel('Status').selectOption({ label: 'In progress' })
  const box = page.getByRole('alertdialog', { name: 'Special instruction' })
  await expect(box).toBeVisible()
  await expect(box).toContainText(title)
  await expect(box).toContainText('Ask the GC before drilling')
  const ok = box.getByRole('button', { name: /^OK/ })
  await expect(ok).toBeDisabled()
  await noSideScroll(page, 1440)
  await expect(row.getByLabel('Status')).toHaveValue('todo')   // Start waits for OK
  await expect(ok).toBeEnabled({ timeout: 7000 })
  await ok.click()
  await expect(box).toHaveCount(0)
  await expect.poll(async () => (await db.from('tasks').select('status').eq('id', task!.id).single()).data?.status).toBe('in_progress')
  await expect.poll(async () => (await db.from('task_instruction_reads').select('id').eq('task_id', task!.id).eq('user_id', sup!.id)).data?.length).toBe(1)
})

test('Dev Tech has the job open when the office adds an instruction: the box pops without a reload', async ({ browser }) => {
  const db = await office()
  const { data: tech } = await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single()
  const title = `Label patch panel ${run}`
  const { data: task, error } = await db.from('tasks').insert({ job_id: jobId, title }).select('id').single()
  expect(error).toBeNull()
  expect((await db.from('task_assignees').insert({ task_id: task!.id, job_id: jobId, user_id: tech!.id })).error).toBeNull()

  const page = await techPage(browser)
  await page.goto(`/my/jobs/${jobId}`)
  await expect(page.getByText(title).first()).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  expect((await db.from('tasks').update({ special_instruction: `Use the blue labels (${run}).` }).eq('id', task!.id)).error).toBeNull()
  // Coming back to the app reloads the job (it also reloads every minute while open).
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  const box = page.getByRole('alertdialog', { name: 'Special instruction' })
  await expect(box).toBeVisible({ timeout: 15_000 })
  await expect(box).toContainText(title)
  await expect(box).toContainText('Use the blue labels')
  await noSideScroll(page, 375)
  await expect(box.getByRole('button', { name: /^OK/ })).toBeEnabled({ timeout: 7000 })
  await box.getByRole('button', { name: 'OK' }).click()
  await expect(box).toHaveCount(0)
})

test('a job page left open overnight pops the box again the next morning', async ({ browser }) => {
  const db = await office()
  const { data: tech } = await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single()
  const title = `Swap the NVR drive ${run}`
  const { data: task, error } = await db.from('tasks').insert({ job_id: jobId, title, special_instruction: `Pull the old drive last (${run}).` }).select('id').single()
  expect(error).toBeNull()
  expect((await db.from('task_assignees').insert({ task_id: task!.id, job_id: jobId, user_id: tech!.id })).error).toBeNull()

  // 11:57 pm last night in Phoenix (UTC-7, no daylight saving): always in the past, so the login stays good.
  const phoenixToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())
  const page = await techPage(browser)
  await page.clock.install({ time: new Date(`${phoenixToday}T06:57:00Z`) })
  await page.goto(`/my/jobs/${jobId}`)
  const box = page.getByRole('alertdialog', { name: 'Special instruction' })
  // "Last night" every instruction on the job is unread: OK each one.
  await expect(box).toBeVisible()
  for (let i = 0; i < 6 && await box.isVisible(); i++) {
    await page.clock.runFor(6000)
    await box.getByRole('button', { name: 'OK' }).click()
    await page.waitForTimeout(300)
  }
  await expect(box).toHaveCount(0)

  // The phone sleeps with the page open past midnight; then the app comes back to the front.
  await page.clock.fastForward('05:00')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  await expect(box).toBeVisible({ timeout: 15_000 })
  await expect(box).toContainText(title)
  await page.context().close()
})
