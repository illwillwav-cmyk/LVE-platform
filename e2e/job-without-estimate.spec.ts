import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInTech } from './helpers'

test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) =>
  p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })

test('New job at a site from Jobber job 2298: no estimate, a hand-made task, the tech checks in', async ({ page, browser }) => {
  test.setTimeout(120_000)
  // Seed: a local customer and site, and one imported Jobber job there, through the office login.
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: authError } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (authError) throw authError
  const customer = crypto.randomUUID(), site = crypto.randomUUID()
  expect((await db.from('customers').insert({ id: customer, name: 'AZ Foods' })).error).toBeNull()
  expect((await db.from('properties').insert({ id: site, customer_id: customer, street1: '9 Dry Dock Rd' })).error).toBeNull()
  const { data: row } = await db.from('customers').select('jobber_id').eq('id', customer).single()
  const { data: prop } = await db.from('properties').select('jobber_id').eq('id', site).single()
  const { error } = await db.rpc('import_jobber_jobs', {
    p_jobs: [{ jobber_id: 'jj-e2e-new-2298', job_number: 2298, client_jobber_id: row!.jobber_id, property_jobber_id: prop!.jobber_id,
      title: 'AZ Foods - Dry Dock - Low Light Issue', status: 'unscheduled', start_at: null, end_at: null, completed_at: null,
      total_cents: 0, instructions: '', jobber_url: '', jobber_updated_at: '2026-02-01T00:00:00Z' }],
    p_notes: [],
  })
  expect(error).toBeNull()

  await page.goto('/login')
  await signIn(page)
  await page.goto(`/sites/${site}`)
  await page.getByRole('button', { name: 'New job', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Site')).toHaveValue(site)
  await dialog.getByLabel('Jobber job').selectOption({ label: '#2298 AZ Foods - Dry Dock - Low Light Issue (unscheduled)' })
  await expect(dialog.getByLabel('Title')).toHaveValue('AZ Foods - Dry Dock - Low Light Issue')
  await expect(dialog).toContainText('This job will be J-2298')
  await dialog.getByLabel('Scope of work').fill('Swap the lobby NVR')
  await dialog.getByRole('button', { name: 'Create job' }).click()

  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  await expect(page.locator('main header').getByText('J-2298', { exact: true })).toBeVisible()
  await expect(page.getByText('No estimate', { exact: true }).first()).toBeVisible()
  await expect(page.getByLabel('Scope of work')).toHaveValue('Swap the lobby NVR')

  // A task by hand, for Dev Tech
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.locator('[data-quick-add]').first().fill('Swap NVR')
  await page.keyboard.press('Enter')
  const taskRow = page.locator('[data-task-row]').filter({ hasText: 'Swap NVR' })
  await expect(taskRow).toBeVisible()
  await taskRow.getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(taskRow.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  // The Jobs list has it
  await page.goto('/jobs')
  await expect(page.getByRole('link', { name: 'J-2298', exact: true })).toBeVisible()

  // A linked Jobber job leaves the picker; with none picked the Job number box shows
  await page.goto(`/sites/${site}`)
  await page.getByRole('button', { name: 'New job', exact: true }).click()
  await expect(page.getByRole('dialog').getByLabel('Jobber job')).toBeEnabled()
  await expect(page.getByRole('dialog').getByLabel('Jobber job').locator('option')).toHaveText(['No unlinked Jobber jobs for this customer'])
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue('J-2299')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  // The tech sees it and checks in
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true,
    geolocation: { latitude: 33.45, longitude: -112.07 }, permissions: ['geolocation'] })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  const other = section(tech, 'Your other jobs').getByRole('listitem').filter({ hasText: 'J-2298' })
  await expect(other).toContainText('1 open task')
  await other.getByRole('button', { name: 'Check in', exact: true }).click()
  await expect(section(tech, 'On site now')).toContainText('J-2298')
  await tech.goto(jobUrl.replace('/jobs/', '/my/jobs/'))
  await expect(tech.getByText('Swap NVR').first()).toBeVisible()
  await phone.close()
})
