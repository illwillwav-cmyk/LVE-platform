import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, phoenixToday } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { isWeekend } from '@/lib/gantt'
import { signIn, signInSupervisor } from './helpers'

// AGENTS 4w: the Smart Gantt. Two jobs with 40 bid hours, visits and two days of check-outs: Pace (10 h a day, half
// done) is on track; Slow (2 h a day) is late. One serial file, wiped after.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
// n working days from today (Arizona), negative = back.
const workday = (n: number) => {
  let d = phoenixToday()
  for (let i = 0; i < Math.abs(n); ) { d = addCalendarDays(d, Math.sign(n)); if (!isWeekend(d)) i++ }
  return d
}
// 7:00 am in Phoenix (UTC-7 all year).
const at = (day: string, hour = 7) => new Date(Date.parse(`${day}T00:00:00Z`) + (hour + 7) * 3_600_000).toISOString()
const noSideScroll = async (p: Page, what: string) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

const jobs: Record<'pace' | 'slow', { id: string; milestone: string }> = { pace: { id: '', milestone: '' }, slow: { id: '', milestone: '' } }
const planStart = workday(-2), paceEnd = workday(10), slowEnd = workday(3)

test('seed: two jobs with bid hours, milestones, visits and two days of check-outs', async () => {
  const db: Db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const signed = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signed.error) throw signed.error
  const tech = ok(await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  const customer = ok(await db.from('customers').insert({ name: 'Gantt Grocers' }).select('id').single())
  for (const [key, title, hoursPerDay, end] of [['pace', 'Pace job', 10, paceEnd], ['slow', 'Slow job', 2, slowEnd]] as const) {
    const estimateId = ok(await db.rpc('create_estimate', { p_title: title, p_customer_id: customer.id }))
    const est = ok(await db.from('estimates').select('current_version_id').eq('id', estimateId).single())
    // two sections of 20 bid hours; accepting makes one task per section
    const general = ok(await db.from('estimate_sections').select('id').eq('version_id', est.current_version_id!).limit(1).single())
    const cameras = ok(await db.from('estimate_sections').insert({ version_id: est.current_version_id!, name: 'Hang cameras', sort_order: 1 }).select('id').single())
    const jobId = ok(await db.rpc('accept_estimate_to_job', {
      p_estimate_id: estimateId, p_alternate_ids: [], p_value_cents: 1000, p_materials: [],
      p_baseline: [general, cameras].map((sec) => ({ section_id: sec.id, material_cost_cents: 0, labour_cost_cents: 0, labour_hours: 20,
        overhead_cents: 0, material_sell_cents: 0, labour_sell_cents: 0, sell_cents: 500 })),
    }))
    const milestone = ok(await db.from('job_milestones').insert({ job_id: jobId, title: key === 'pace' ? 'Rough-in' : 'Trim' }).select('id').single())
    const first = ok(await db.from('tasks').select('id').eq('job_id', jobId).eq('section_id', general.id).single())
    const second = ok(await db.from('tasks').select('id').eq('job_id', jobId).eq('section_id', cameras.id).single())
    ok(await db.from('tasks').update({ milestone_id: milestone.id, ...(key === 'pace' && { status: 'done' as const }) }).eq('id', first.id).select())
    ok(await db.from('tasks').update({ milestone_id: milestone.id }).eq('id', second.id).select())
    // visits: the first two working days back, and one ending on the plan's last day
    const visits = ok(await db.from('job_schedules').insert([
      { job_id: jobId, starts_at: at(planStart), ends_at: at(workday(-1), 15) },
      { job_id: jobId, starts_at: at(end), ends_at: at(end, 15) },
    ]).select('id'))
    ok(await db.from('job_schedule_tasks').insert([
      { schedule_id: visits[0].id, task_id: first.id, job_id: jobId },
      { schedule_id: visits[1].id, task_id: second.id, job_id: jobId },
    ]).select())
    // two days of check-outs on the first task (the slow crew's in the evening: one person's entries can't overlap)
    const from = key === 'pace' ? 7 : 18
    ok(await db.from('time_entries').insert([workday(-2), workday(-1)].map((d) =>
      ({ job_id: jobId, user_id: tech.id, task_id: first.id, started_at: at(d, from), ended_at: at(d, from + hoursPerDay) }))).select())
    jobs[key] = { id: jobId, milestone: milestone.id }
  }
})

test('the job Gantt shows planned, actual and projected, on track or late; tapping a bar opens the milestone', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${jobs.pace.id}?tab=plan`)
  const gantt = page.getByRole('region', { name: 'Gantt', exact: true })
  const row = gantt.locator(`[data-row="${jobs.pace.milestone}"]`)
  await expect(row.getByTestId('gantt-status')).toHaveText('50% · On track')
  await expect(row.getByTestId('gantt-planned')).toHaveAttribute('data-start', planStart)
  await expect(row.getByTestId('gantt-planned')).toHaveAttribute('data-end', paceEnd)
  await expect(row.getByTestId('gantt-actual')).toHaveCount(2)
  await expect(row.getByTestId('gantt-projected')).toBeVisible()
  await expect(gantt.getByTestId('gantt-job-status')).toContainText('On track')
  await expect(gantt).toContainText('Crew pace 10 h a day')
  await expect(gantt.getByTestId('gantt-today')).toHaveCount(1)
  expect(await gantt.getByTestId('gantt-weekend').count()).toBeGreaterThan(0)
  // the task rows sit under the milestone
  await expect(gantt.locator('[data-testid="gantt-row"]').filter({ hasText: 'Hang cameras' })).toContainText('0%')
  await row.getByRole('button', { name: 'Rough-in', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Milestone Rough-in' })).toBeFocused()

  await page.goto(`/jobs/${jobs.slow.id}?tab=plan`)
  const slow = page.getByRole('region', { name: 'Gantt', exact: true }).locator(`[data-row="${jobs.slow.milestone}"]`)
  await expect(slow.getByTestId('gantt-status')).toHaveText(/^0% · \d+ days late$/)
  await expect(slow.getByTestId('gantt-projected')).toHaveClass(/border-red-500/)
})

test('the all-jobs Gantt sorts the latest first and opens a job', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/schedule')
  await page.getByRole('link', { name: 'Gantt' }).click()
  await expect(page).toHaveURL(/\/schedule\?view=gantt$/)
  const chart = page.getByRole('region', { name: 'All jobs Gantt' })
  const rows = chart.getByTestId('gantt-row')
  await expect(rows.filter({ hasText: 'Pace job' })).toContainText('On track')
  const labels = await rows.allTextContents()
  const slowAt = labels.findIndex((t) => t.includes('Slow job')), paceAt = labels.findIndex((t) => t.includes('Pace job'))
  expect(slowAt).toBeGreaterThanOrEqual(0)
  expect(slowAt).toBeLessThan(paceAt)
  await expect(rows.filter({ hasText: 'Slow job' }).getByTestId('gantt-status')).toHaveClass(/text-destructive/)
  await rows.filter({ hasText: 'Pace job' }).getByRole('button', { name: /Pace job$/ }).click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobs.pace.id}\\?tab=plan$`))
})

test('the office drags a planned bar end to set the target; a supervisor reads it but cannot drag', async ({ page, browser }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${jobs.pace.id}?tab=plan`)
  const row = page.getByRole('region', { name: 'Gantt', exact: true }).locator(`[data-row="${jobs.pace.milestone}"]`)
  const handle = row.getByTestId('gantt-drag-end')
  await handle.scrollIntoViewIfNeeded()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 })
  await page.mouse.move(box.x + box.width / 2 + 64, box.y + box.height / 2, { steps: 4 })   // 2 days at 32 px a day
  await page.mouse.up()
  const moved = addCalendarDays(paceEnd, 2)
  await expect(row.getByTestId('gantt-planned')).toHaveAttribute('data-end', moved)
  await page.reload()
  await expect(row.getByTestId('gantt-planned')).toHaveAttribute('data-end', moved)
  await expect(row.getByTestId('gantt-planned')).toHaveAttribute('data-start', planStart)

  const field = await browser.newContext()
  const sup = await field.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto(`/field/jobs/${jobs.pace.id}`)
  const supRow = sup.getByRole('region', { name: 'Gantt', exact: true }).locator(`[data-row="${jobs.pace.milestone}"]`)
  await expect(supRow.getByTestId('gantt-planned')).toHaveAttribute('data-end', moved)
  await expect(supRow.getByTestId('gantt-drag-end')).toHaveCount(0)
  await field.close()
})

test('at 375 px the Gantt scrolls inside itself, never the page', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const page = await phone.newPage()
  await page.goto('/login')
  await signIn(page)
  for (const [url, name] of [[`/jobs/${jobs.pace.id}?tab=plan`, 'Job Gantt'], ['/schedule?view=gantt', 'All jobs Gantt']] as const) {
    await page.goto(url)
    const scroller = page.getByRole('region', { name, exact: true })
    await expect(scroller.getByTestId('gantt-row').first()).toBeVisible()
    await noSideScroll(page, url)
    const [inner, outer] = await scroller.evaluate((el) => [el.scrollWidth, el.clientWidth])
    expect(inner, `${url}: the chart scrolls inside itself`).toBeGreaterThan(outer)
    // Month zoom is narrower and still inside the page
    await page.getByRole('button', { name: 'Month' }).click()
    await expect(page.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
    await noSideScroll(page, `${url} month`)
  }
  await phone.close()
})
