import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInSupervisor } from './helpers'

// Office field mode (spec 2026-12-05): the office works in the field app on a job no supervisor leads, sees its Office
// detail, views as a tech read only, and goes back to the office. A supervisor gets neither View as nor Office detail.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const ids = { customer: crypto.randomUUID(), site: crypto.randomUUID(), job: '', other: '', task: '' }
const TITLE = 'Mesa Clinic camera upgrade'
const OTHER = 'Mesa Clinic gate intercom'

async function office(): Promise<Db> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })

// A job from an accepted estimate (budget, a PO, a site note, an RFI), no supervisor on it, one task for Dev Tech;
// a second job at the same site that Dev Tech is not on.
test.beforeAll(async () => {
  const db = await office()
  const tech = ok(await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Rosa Vega', company_name: 'Mesa Clinic Group', phone: '480-555-0142' }).select())
  ok(await db.from('properties').insert({ id: ids.site, customer_id: ids.customer, street1: '77 Ocotillo Dr', city: 'Mesa' }).select())
  const estimate = ok(await db.rpc('create_estimate', { p_title: TITLE, p_customer_id: ids.customer, p_property_id: ids.site }))
  const est = ok(await db.from('estimates').select('current_version_id').eq('id', estimate).single())
  const general = ok(await db.from('estimate_sections').select('id').eq('version_id', est.current_version_id!).limit(1).single())
  ok(await db.from('estimate_lines').insert({ version_id: est.current_version_id!, section_id: general.id, sort_order: 0, description: 'Dome camera',
    quantity: 4, unit_cost_cents: 18900, labour_hours_per_unit: 1.5 }).select())
  ids.job = ok(await db.rpc('accept_estimate_to_job', {
    p_estimate_id: estimate, p_alternate_ids: [], p_value_cents: 170_000, p_materials: [],
    p_baseline: [{ section_id: general.id, material_cost_cents: 75_600, labour_cost_cents: 30_000, labour_hours: 6,
      overhead_cents: 0, material_sell_cents: 110_000, labour_sell_cents: 60_000, sell_cents: 170_000 }],
  }))
  const po = ok(await db.from('job_purchase_orders').insert({ job_id: ids.job, vendor_name: 'ADI Global', po_number: 'PO-7781' }).select('id').single())
  ok(await db.from('job_purchase_order_items').insert({ po_id: po.id, job_id: ids.job, description: 'Dome camera', quantity_ordered: 4 }).select())
  ok(await db.from('site_notes').insert({ property_id: ids.site, body: 'Lockbox on the east door, code with the front desk.' }).select())
  ok(await db.from('rfis').insert({ job_id: ids.job, customer_id: ids.customer, subject: 'Lobby mounting height' }).select())
  ids.task = ok(await db.from('tasks').insert({ job_id: ids.job, title: 'Mount lobby domes', sort_order: 10 }).select('id').single()).id
  ok(await db.from('task_assignees').insert({ task_id: ids.task, job_id: ids.job, user_id: tech.id }).select())
  ids.other = ok(await db.rpc('create_job_from_site', { p_customer_id: ids.customer, p_property_id: ids.site, p_title: OTHER, p_details: '' }))
})

test('the office works a job in field mode, views as a tech read only, and goes back', async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto('/login')
  await signIn(page)

  // Field mode: the field home lists the job nobody leads
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await section(page, 'Jobs').getByRole('link', { name: new RegExp(TITLE) }).click()
  await expect(page).toHaveURL(new RegExp(`/field/jobs/${ids.job}$`))
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()

  // Office detail (open on a wide window): budget, materials, site, estimate and RFIs
  const detail = page.locator('details').filter({ hasText: 'Office detail' })
  await expect(detail).toHaveAttribute('open', '')
  await expect(section(page, 'Budget and costs')).toContainText(/Hours[\s\S]*Labor[\s\S]*Material/)
  await expect(section(page, 'Budget and costs')).toContainText(/Value \$1,700\.00/)
  await expect(section(page, 'Materials and POs')).toContainText('PO-7781 · ADI Global')
  await expect(section(page, 'Customer and site')).toContainText('Mesa Clinic Group (Rosa Vega)')
  await expect(section(page, 'Customer and site')).toContainText('Lockbox on the east door')
  await expect(section(page, 'Estimate and RFIs')).toContainText(TITLE)
  await expect(section(page, 'Estimate and RFIs')).toContainText('Draft · Lobby mounting height')

  // View as Dev Tech: the tech app with only the tech's job
  await page.getByLabel('View as').selectOption({ label: 'Dev Tech' })
  await expect(page).toHaveURL(/\/my$/)
  const banner = page.getByRole('status').filter({ hasText: 'Viewing as Dev Tech — read only' })
  await expect(banner).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(TITLE) }).first()).toBeVisible()
  await expect(page.getByText(OTHER)).toHaveCount(0)

  // On the job: write controls are off
  await page.goto(`/my/jobs/${ids.job}`)
  const card = page.getByRole('listitem').filter({ hasText: 'Mount lobby domes' })
  const start = card.getByRole('button', { name: 'Start' })
  await expect(start).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Report a problem/ }).first()).toBeDisabled()

  // Forced past the disabled control: the read-only browser client refuses, and nothing is written
  await page.evaluate(() => document.querySelectorAll('fieldset').forEach((f) => { f.disabled = false }))
  await expect(start).toBeEnabled()
  await start.click()
  await expect(card.getByRole('alert')).toContainText('Read only while viewing as Dev Tech.')
  const db = await office()
  expect(ok(await db.from('tasks').select('status').eq('id', ids.task).single()).status).toBe('todo')

  // Exit: back to the field app as the office
  await banner.getByRole('button', { name: 'Exit' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await expect(page.getByText(/Viewing as/)).toHaveCount(0)
  await expect(page.getByLabel('View as')).toBeVisible()

  // Office mode: back to the office home
  await page.getByRole('button', { name: 'Office mode' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Field mode' })).toBeVisible()
})

test('a supervisor gets no View as and no Office detail', async ({ page }) => {
  await page.goto('/login')
  await signInSupervisor(page)
  await expect(section(page, 'Jobs').getByRole('link', { name: new RegExp(TITLE) })).toBeVisible()
  await expect(page.getByLabel('View as')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Office mode' })).toHaveCount(0)
  await page.goto(`/field/jobs/${ids.job}`)
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('Office detail')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Budget and costs' })).toHaveCount(0)
})
