import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { signIn, signInSupervisor } from './helpers'

// Permissions, phase 1 (docs/superpowers/specs/2026-12-07-lve-settings-permissions-design.md, section 9.3):
// 1 an admin makes a Purchasing role and moves someone onto it (two history lines); 2 that person never sees a labor or
// sell dollar on any office page; 3 a supervisor given "Answer material requests" marks a request ordered in the field
// app; 4 an office user without Manage people can't reach People or Roles; 5 View as hides the editors; 6 the matrix and
// the person page fit a phone, a tablet and a Surface with 44 px targets.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })
const ids = { customer: crypto.randomUUID(), job: crypto.randomUUID(), section: crypto.randomUUID(), request: crypto.randomUUID() }
// Logins made for this run only; the passwords never leave the test.
const buyer = { name: 'Bo Buyer', email: `perm-buyer-${Date.now()}@example.test`, password: crypto.randomUUID() }
const clerk = { name: 'Cy Clerk', email: `perm-clerk-${Date.now()}@example.test`, password: crypto.randomUUID() }
// Labor $77,777, sell $91,919 and billed $55,555 on one job: written out or compact, none may ever reach the buyer.
const SECRET = /77,777|77\.8K|91,919|91\.9K|55,555|55\.6K/

async function signInAs(page: Page, who: { email: string; password: string }) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(who.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
}

test.beforeAll(async () => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { autoRefreshToken: false, persistSession: false } })
  for (const p of [buyer, clerk]) {
    const { data, error } = await admin.auth.admin.createUser({ email: p.email, password: p.password, email_confirm: true })
    if (error) throw error
    expect((await admin.from('profiles').upsert({ id: data.user.id, full_name: p.name, role: 'office' })).error).toBeNull()
  }
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.customer}', 'Perm Customer');
    insert into public.jobs (id, job_number, customer_id, title) values ('${ids.job}', 97001, '${ids.customer}', 'Perm job');
    insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents, labour_cost_cents,
      overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours)
      values ('${ids.job}', '${ids.section}', 'Cameras', 1, false, 1234500, 7777700, 0, 1500000, 7691900, 9191900, 40);
    insert into public.job_billed (job_id, billed_cents, as_of) values ('${ids.job}', 5555500, current_date);
    insert into public.estimates (customer_id, estimator_id, estimate_number, title, status, value_cents)
      select '${ids.customer}', id, 97001, 'Perm bid', 'sent', 9191900 from public.profiles where full_name = 'Office Admin';
    insert into public.material_requests (id, job_id, author_id, author_name, description, unit, quantity, note, status, status_note, status_changed_by_name)
      select '${ids.request}', '${ids.job}', id, full_name, 'Perm cable ties', 'ea', 100, '', 'requested', '', '' from public.profiles where full_name = 'Dev Tech';
  `)
})

test('1. the admin makes a Purchasing role and moves the buyer onto it; both changes are in the history', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/settings/roles')
  await page.getByRole('button', { name: 'Add role' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Purchasing')
  await expect(dialog.getByRole('radio', { name: /Office app/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Add role' }).click()
  await expect(dialog).toBeHidden()

  // Send POs ticks See costs with it; then Answer material requests. Save asks first, since money changes.
  await page.getByLabel('Purchasing: Create and send POs, manage vendors').check()
  await expect(page.getByLabel('Purchasing: See costs')).toBeChecked()
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toContainText('Also turns on See costs')
  await page.getByLabel('Purchasing: Answer material requests').check()
  // the wall: a field role's labor box is locked, never a checkbox
  await expect(page.getByLabel('Supervisor: See labor rates and labor dollars')).toHaveCount(0)
  await expect(page.getByRole('cell').getByLabel('Field roles never see labor or sell prices (tech wall)').first()).toBeVisible()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog')).toContainText('Purchasing (0 people) will see material costs and vendor prices.')
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeHidden()

  await page.goto('/settings/people')
  await page.getByRole('link', { name: new RegExp(buyer.name) }).click()
  await expect(page.getByRole('heading', { level: 1, name: buyer.name })).toBeVisible()
  await page.getByLabel(`Role for ${buyer.name}`).selectOption({ label: 'Purchasing' })
  await page.getByRole('button', { name: 'Save role' }).click()
  await expect(page.getByText(`${buyer.name} is now Purchasing`)).toBeVisible()
  await expect(page.getByRole('region', { name: 'History' })).toContainText(`Office Admin moved ${buyer.name} to Purchasing (was Office)`)

  await page.goto('/settings/roles')
  const history = page.getByRole('region', { name: 'Recent access changes' })
  await expect(history).toContainText('Office Admin made the role Purchasing (Office app)')
  await expect(history).toContainText(`Office Admin moved ${buyer.name} to Purchasing (was Office)`)
})

test('2. the buyer: no Estimates or Job costs, no access to them, and no labor or sell dollar on any office page', async ({ page }) => {
  await signInAs(page, buyer)
  await expect(page.getByRole('link', { name: /^Jobs/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Estimates', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Job costs', exact: true })).toHaveCount(0)
  await page.goto('/costs')
  await expect(page.getByText(/You don.t have access to Job costs\. Ask Office Admin\./)).toBeVisible()

  const routes = ['/', '/requests', '/estimates', '/walks', '/customers', '/sites', '/jobs', `/jobs/${ids.job}`, `/jobs/${ids.job}?tab=money`,
    '/schedule', '/service', '/tasks', '/roadblocks', '/time', '/costs', '/purchasing', '/inventory', '/library/items', '/library/assemblies',
    '/guides', '/settings', '/settings/company', '/settings/estimating', '/settings/purchasing', '/settings/documents', '/settings/field-rules',
    '/settings/integrations', '/settings/security', '/field', `/field/jobs/${ids.job}`]
  for (const path of routes) {
    const res = await page.goto(path)
    expect(res?.status(), `${path} answers`).toBeLessThan(500)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(/Something went wrong|Application error/i), `${path}: no error screen`).toHaveCount(0)
    expect(await page.locator('body').innerText(), `${path}: no labor or sell dollar`).not.toMatch(SECRET)
  }
})

test('3. a supervisor given "Answer material requests" marks a request ordered in the field app', async ({ page, browser }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/settings/people')
  await page.getByRole('link', { name: /Dev Supervisor/ }).click()
  const row = page.getByRole('radiogroup', { name: 'Answer material requests' })
  await row.getByRole('radio', { name: 'Allow' }).click()
  // the wall on a person: labor is locked for a field role
  await expect(page.getByRole('radiogroup', { name: 'See labor rates and labor dollars' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Saved Dev Supervisor’s permissions')).toBeVisible()
  await expect(page.getByRole('region', { name: 'History' })).toContainText('Office Admin allowed Dev Supervisor “Answer material requests”')

  const sup = await (await browser.newContext()).newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto('/field/roadblocks?kind=request')
  const req = sup.getByRole('listitem').filter({ hasText: 'Perm cable ties' })
  await req.getByLabel('Status').selectOption({ label: 'Ordered' })
  await expect(req.getByLabel('Status')).toHaveValue('ordered')
  await sup.reload()
  await expect(sup.getByRole('listitem').filter({ hasText: 'Perm cable ties' }).getByLabel('Status')).toHaveValue('ordered')
  await sup.context().close()
})

test('4. an office user without Manage people sees no People or Roles, and a direct link says no access', async ({ page }) => {
  await signInAs(page, clerk)
  await page.goto('/settings')
  const rail = page.getByRole('navigation', { name: 'Settings sections' })
  await expect(rail.getByRole('link', { name: 'Company' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'People', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Roles & permissions' })).toHaveCount(0)
  await page.goto('/settings/people')
  await expect(page.getByText(/You don.t have access to People\. Ask Office Admin\./)).toBeVisible()
  await page.goto('/settings/roles')
  await expect(page.getByText(/You don.t have access to Roles & permissions/)).toBeVisible()
})

test('5. in View as, the permission editors are hidden and the matrix sends you back', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await page.getByLabel('View as').selectOption({ label: 'Dev Supervisor' })
  await expect(page.getByRole('status').filter({ hasText: 'Viewing as Dev Supervisor — read only' })).toBeVisible()
  await page.goto('/settings/roles')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('link', { name: 'Roles & permissions' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Exit' }).click()
})

async function fits(browser: Browser, size: { width: number; height: number }, touch: boolean) {
  const ctx = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch && size.width < 768 })
  const page = await ctx.newPage()
  await page.goto('/login')
  await signIn(page)
  for (const path of ['/settings/roles', '/settings/people']) {
    await page.goto(path)
    if (path === '/settings/people') {
      await page.getByRole('link', { name: /Dev Supervisor/ }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Dev Supervisor' })).toBeVisible()
    }
    await page.waitForLoadState('networkidle')
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(over, `${path}: no sideways scroll at ${size.width}`).toBeLessThanOrEqual(0)
    if (!touch) continue
    const short = await page.locator('main :is(a, button, select, [role="radio"], [role="tab"])').evaluateAll((els) => els.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && e.checkVisibility() && r.height < 44
    }).map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().height)}px`))
    expect.soft(short, `${page.url()}: 44 px targets at ${size.width}`).toEqual([])
    // the matrix's boxes sit in 44 px hit areas
    const boxes = await page.locator('main label:has(> input[type="checkbox"])').evaluateAll((els) => els.filter((e) => e.checkVisibility())
      .filter((e) => e.getBoundingClientRect().height < 44).length)
    expect.soft(boxes, `${page.url()}: checkbox hit areas at ${size.width}`).toBe(0)
  }
  await ctx.close()
}

test('6. the matrix and the person page fit a phone, a tablet and a Surface, with 44 px targets', async ({ browser }) => {
  for (const [size, touch] of [[{ width: 375, height: 812 }, true], [{ width: 768, height: 1024 }, true], [{ width: 1440, height: 960 }, true]] as const) {
    await fits(browser, size, touch)
  }
})
