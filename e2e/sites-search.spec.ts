import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

test('Sites search finds a site by Jobber job number and opens the note match on Notes', async ({ page }) => {
  // Seed: a local customer and site, then one Jobber job and note there, through the office login.
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: authError } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (authError) throw authError
  const customer = crypto.randomUUID(), site = crypto.randomUUID()
  expect((await db.from('customers').insert({ id: customer, name: 'Searchable Cust' })).error).toBeNull()
  expect((await db.from('properties').insert({ id: site, customer_id: customer, street1: '77 Turnstile Way' })).error).toBeNull()
  const { data: row } = await db.from('customers').select('jobber_id').eq('id', customer).single()
  const { data: prop } = await db.from('properties').select('jobber_id').eq('id', site).single()
  const { error } = await db.rpc('import_jobber_jobs', {
    p_jobs: [{ jobber_id: 'jj-e2e-2298', job_number: 2298, client_jobber_id: row!.jobber_id, property_jobber_id: prop!.jobber_id,
      title: 'Lobby cameras', status: 'active', start_at: null, end_at: null, completed_at: null, total_cents: 0,
      instructions: '', jobber_url: '', jobber_updated_at: '2026-02-01T00:00:00Z' }],
    p_notes: [{ jobber_id: 'n-e2e', kind: 'job', job_jobber_id: 'jj-e2e-2298', client_jobber_id: null,
      body: 'Gate key under the planter', author_name: 'Sam', created_at: '2026-01-03T00:00:00Z', jobber_url: '' }],
  })
  expect(error).toBeNull()

  await page.goto('/login')
  await signIn(page)
  // Sites sits under the sidebar's "Other pages", closed on Home.
  await page.getByRole('button', { name: 'Other pages' }).click()
  await page.getByRole('link', { name: 'Sites', exact: true }).click()
  await page.getByLabel('Search sites').fill('2298')
  const hit = page.getByRole('link', { name: /77 Turnstile Way/ })
  await expect(hit).toContainText('job #2298')
  await expect(hit).toContainText('Searchable Cust')

  await page.getByLabel('Search sites').fill('planter')
  await expect(hit).toContainText('note')
  await hit.click()
  await expect(page).toHaveURL(/\/sites\/.+\?tab=notes/)
  await expect(page.getByText('Gate key under the planter')).toBeVisible()
})
