import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// Design 2026-12-16-lve-trash: the office deletes a job to the Trash, a customer with live work is refused with what to
// delete first, and Settings → Trash restores the job with its tasks.
test('delete a job to the Trash, see a busy customer refused, restore the job', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: authError } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (authError) throw authError
  const run = crypto.randomUUID().slice(0, 6)
  const customer = crypto.randomUUID(), site = crypto.randomUUID(), job = crypto.randomUUID()
  const number = 900000 + Math.floor(Math.random() * 99999)
  expect((await db.from('customers').insert({ id: customer, name: `Trash Co ${run}` })).error).toBeNull()
  expect((await db.from('properties').insert({ id: site, customer_id: customer, street1: `${run} Bin Rd` })).error).toBeNull()
  expect((await db.from('jobs').insert({ id: job, job_number: number, title: `Old test job ${run}`, customer_id: customer, property_id: site })).error).toBeNull()
  expect((await db.from('tasks').insert({ job_id: job, title: `Task ${run}` })).error).toBeNull()

  page.on('dialog', (d) => void d.accept())
  await page.goto('/login')
  await signIn(page)

  // the customer still has the job and the site: refused, with what to delete first
  await page.goto(`/customers/${customer}`)
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText(`Trash Co ${run} still has 1 job and 1 site. Delete those first.`)).toBeVisible()

  // the job goes to the Trash
  await page.goto(`/jobs/${job}`)
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Moved to Trash')).toBeVisible()
  await expect(page).toHaveURL(/\/jobs$/)
  await page.goto(`/jobs/${job}`)
  await expect(page.getByText('This job does not exist.')).toBeVisible()
  expect((await db.from('tasks').select('id').eq('job_id', job)).data).toEqual([])

  // and back
  await page.goto('/settings/trash')
  const row = page.getByRole('listitem').filter({ hasText: `J-${number} · Old test job ${run}` })
  await expect(row).toContainText('Job · deleted')
  await row.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Restored')).toBeVisible()
  await expect(row).toHaveCount(0)
  await page.goto(`/jobs/${job}`)
  await expect(page.getByRole('heading', { name: `Old test job ${run}` })).toBeVisible()
  expect((await db.from('tasks').select('id').eq('job_id', job)).data).toHaveLength(1)

  // the Trash on a phone: one column, no sideways scroll
  const phone = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage()
  await phone.goto('/login')
  await signIn(phone)
  await phone.goto('/settings/trash')
  await expect(phone.getByRole('heading', { name: 'Trash' })).toBeVisible()
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
