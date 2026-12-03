import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'

// Save estimate lines as an assembly, and Create similar quote (specs 2026-12-01), in order.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ids = {
  cam: crypto.randomUUID(), mount: crypto.randomUUID(), cable: crypto.randomUUID(), run: crypto.randomUUID(),
  oldCo: crypto.randomUUID(), oldSite: crypto.randomUUID(), newCo: crypto.randomUUID(), newSite: crypto.randomUUID(), newSite2: crypto.randomUUID(),
  estimate: '', version: '', general: '', second: crypto.randomUUID(),
}

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const row = (page: Page, section: string, text: string) =>
  page.getByRole('region', { name: section, exact: true }).getByRole('row').filter({ hasText: text })

test.beforeAll(async () => {
  const db = await office()
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull()
  ok(await db.from('items').insert([
    { id: ids.cam, name: 'AQ Camera', unit_cost_cents: 20000 },
    { id: ids.mount, name: 'AQ Mount', unit_cost_cents: 1500 },
    { id: ids.cable, name: 'AQ Cable', unit: 'ft', unit_cost_cents: 10 },
  ], { defaultToNull: false }))
  ok(await db.from('assemblies').insert({ id: ids.run, name: 'AQ Cable run', tags: ['interior'] }))
  ok(await db.from('assembly_items').insert({ assembly_id: ids.run, item_id: ids.cable, quantity: 50 }))
  ok(await db.from('customers').insert([{ id: ids.oldCo, name: 'AQ Old Customer' }, { id: ids.newCo, name: 'AQ New Customer' }]))
  ok(await db.from('properties').insert([
    { id: ids.oldSite, customer_id: ids.oldCo, street1: '1 Aq Old St', city: 'Phoenix' },
    { id: ids.newSite, customer_id: ids.newCo, street1: '2 Aq New St', city: 'Mesa' },
    { id: ids.newSite2, customer_id: ids.newCo, street1: '3 Aq Other St', city: 'Tempe' },
  ]))
  ok(await db.from('customer_item_costs').insert({ customer_id: ids.newCo, item_id: ids.cam, unit_cost_cents: 15000 }))

  // The old quote: General (camera at a hand-typed cost, mount, free-text line) and Second (the cable run assembly line)
  const made = await db.rpc('create_estimate', { p_title: 'AQ Old quote', p_customer_id: ids.oldCo, p_property_id: ids.oldSite })
  ok(made)
  ids.estimate = made.data!
  const est = await db.from('estimates').select('current_version_id').eq('id', ids.estimate).single()
  ids.version = est.data!.current_version_id!
  const sec = await db.from('estimate_sections').select('id').eq('version_id', ids.version).single()
  ids.general = sec.data!.id
  ok(await db.from('estimate_sections').insert({ id: ids.second, version_id: ids.version, name: 'Second', sort_order: 2 }))
  const line = (o: Partial<Database['public']['Tables']['estimate_lines']['Insert']>) =>
    ({ version_id: ids.version, section_id: ids.general, sort_order: 1, ...o })
  const runLine = crypto.randomUUID()
  ok(await db.from('estimate_lines').insert([
    line({ item_id: ids.cam, description: 'AQ Camera', quantity: 4, unit_cost_cents: 18000, sort_order: 1 }),
    line({ item_id: ids.mount, description: 'AQ Mount', quantity: 4, unit_cost_cents: 1500, sort_order: 2 }),
    line({ description: 'AQ Misc hardware', unit: 'lot', quantity: 1, unit_cost_cents: 2500, sort_order: 3 }),
    line({ id: runLine, section_id: ids.second, assembly_id: ids.run, description: 'AQ Cable run', quantity: 2 }),
  ], { defaultToNull: false }))
  ok(await db.from('estimate_line_components').insert({
    line_id: runLine, item_id: ids.cable, description: 'AQ Cable', unit: 'ft', quantity_per: 50, unit_cost_cents: 10, labour_hours_per_unit: 0,
  }))
  ok(await db.from('proposals').insert({ version_id: ids.version, options: { unitPrices: true }, inclusions: 'AQ inclusions' }))
})

test('Save as assembly: 4 cameras + 4 mounts + a free-text line make 4 camera drops', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await expect(page.getByRole('button', { name: 'Save as assembly' })).toHaveCount(0)
  for (const text of ['AQ Camera', 'AQ Mount', 'AQ Misc hardware']) await row(page, 'General', text).locator('.ag-selection-checkbox input').check()
  await expect(page.getByRole('region', { name: 'Ticked lines' })).toContainText('3 lines ticked')
  await page.getByRole('button', { name: 'Save as assembly' }).click()

  const dialog = page.getByRole('dialog', { name: 'Save as assembly' })
  await dialog.getByLabel('Name').fill('AQ Camera drop')
  await dialog.getByLabel('Folder').fill('CCTV/Drops')
  await dialog.getByLabel('Tags').fill('Exterior')
  await dialog.getByLabel('Tags').press('Enter')
  await expect(dialog.getByRole('list', { name: 'Chosen tags' })).toContainText('exterior')
  await dialog.getByLabel('These lines make how many?').fill('4')
  const parts = dialog.getByRole('region', { name: 'Parts' })
  await expect(parts.getByRole('listitem').filter({ hasText: 'AQ Camera' })).toContainText('1 ea')
  await expect(parts.getByRole('listitem').filter({ hasText: 'AQ Camera' })).toContainText('Estimate cost $180.00, catalogue cost $200.00')
  await expect(parts.getByRole('listitem').filter({ hasText: 'AQ Mount' })).toContainText('1 ea')
  await expect(parts.getByRole('listitem').filter({ hasText: 'AQ Misc hardware' })).toContainText('0.25 lot')
  await expect(parts.getByRole('listitem').filter({ hasText: 'AQ Misc hardware' })).toContainText('New catalogue item')
  await dialog.getByRole('button', { name: 'Save assembly' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Assembly “AQ Camera drop” saved')).toBeVisible()
  // the estimate's lines are unchanged
  await expect(row(page, 'General', 'AQ Camera')).toHaveCount(1)

  const db = await office()
  const saved = await db.from('assemblies').select('category, tags, assembly_items(quantity, items(name, category, unit_cost_cents))').eq('name', 'AQ Camera drop').single()
  expect(saved.error).toBeNull()
  expect(saved.data!.category).toBe('CCTV/Drops')
  expect(saved.data!.tags).toEqual(['exterior'])
  expect(saved.data!.assembly_items.map((p) => [p.items.name, Number(p.quantity)]).sort()).toEqual([['AQ Camera', 1], ['AQ Misc hardware', 0.25], ['AQ Mount', 1]])
  expect(saved.data!.assembly_items.find((p) => p.items.name === 'AQ Misc hardware')!.items).toMatchObject({ category: 'CCTV/Drops', unit_cost_cents: 2500 })

  // Library → Assemblies, filtered by tag
  await page.goto('/library/assemblies')
  await expect(page.getByRole('textbox', { name: 'Assembly name' }).filter({ hasNot: page.locator('[value="AQ Camera drop"]') }).first()).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Assembly name' })).not.toHaveCount(1)
  await page.getByRole('group', { name: 'Filter by tag' }).getByRole('button', { name: 'exterior' }).click()
  await expect(page.getByRole('textbox', { name: 'Assembly name' })).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'Assembly name' })).toHaveValue('AQ Camera drop')
  await expect(page.getByText('#exterior')).toBeVisible()
  // taking the tag off the only assembly that had it still leaves its chip to switch the filter off
  await page.getByRole('textbox', { name: 'Assembly name' }).click()
  await page.getByRole('button', { name: 'Remove tag exterior' }).click()
  const chip = page.getByRole('group', { name: 'Filter by tag' }).getByRole('button', { name: 'exterior' })
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await chip.click()
  await expect(page.getByRole('textbox', { name: 'Assembly name' })).not.toHaveCount(1)

  // it adds to a new estimate as one line with its parts
  await newEstimate(page, 'AQ Uses the drop')
  const search = page.getByPlaceholder('Add item, assembly or a free-text line…').first()
  await search.fill('AQ Camera drop')
  await page.getByRole('option', { name: 'AQ Camera drop', exact: true }).click()
  await page.getByRole('button', { name: 'Contents' }).click()
  const contents = page.getByRole('dialog')
  for (const name of ['AQ Camera', 'AQ Mount', 'AQ Misc hardware']) await expect(contents).toContainText(name)
})

test('a ticked assembly line expands into its parts', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await row(page, 'Second', 'AQ Cable run').locator('.ag-selection-checkbox input').check()
  await page.getByRole('button', { name: 'Save as assembly' }).click()
  const dialog = page.getByRole('dialog', { name: 'Save as assembly' })
  await expect(dialog.getByRole('region', { name: 'Parts' }).getByRole('listitem')).toHaveCount(1)
  await expect(dialog.getByRole('region', { name: 'Parts' }).getByRole('listitem')).toContainText('AQ Cable')
  await expect(dialog.getByRole('region', { name: 'Parts' }).getByRole('listitem')).toContainText('100 ft')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})

test('Create similar quote copies the lines to a new customer at today\'s costs', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await page.getByRole('button', { name: 'Create similar quote' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create similar quote' })
  await expect(dialog.getByLabel('Title')).toHaveValue('AQ Old quote')
  await dialog.getByPlaceholder('Search customers').fill('AQ New')
  const create = dialog.getByRole('button', { name: 'Create quote' })
  await expect(async () => {
    await dialog.getByRole('option', { name: /AQ New Customer/ }).click()
    await expect(dialog.getByLabel('Site')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(create).toBeDisabled() // two sites: one must be chosen
  await dialog.getByLabel('Site').selectOption(ids.newSite)
  await dialog.getByLabel('Title').fill('  ')
  await expect(create).toBeDisabled() // a blank title is refused
  await dialog.getByLabel('Title').fill('AQ New quote')
  await create.click()
  await expect(page).not.toHaveURL(new RegExp(ids.estimate))
  await expect(page.getByRole('link', { name: /Created from quote #\d+/ })).toBeVisible()
  const newId = page.url().split('/estimates/')[1].split(/[?#]/)[0]

  const db = await office()
  const fresh = await db.from('estimates').select('title, status, customer_id, property_id, copied_from, estimate_number, current_version_id, accepted_at, jobber_quote_url').eq('id', newId).single()
  expect(fresh.data).toMatchObject({ title: 'AQ New quote', status: 'draft', customer_id: ids.newCo, property_id: ids.newSite, copied_from: ids.estimate, accepted_at: null, jobber_quote_url: null })
  const v = fresh.data!.current_version_id!
  const sections = await db.from('estimate_sections').select('name').eq('version_id', v).order('sort_order')
  expect(sections.data!.map((s) => s.name)).toEqual(['General', 'Second'])
  const lines = await db.from('estimate_lines').select('description, unit_cost_cents, quantity, estimate_line_components(unit_cost_cents, quantity_per)').eq('version_id', v).order('description')
  expect(lines.data!.map((l) => [l.description, Number(l.unit_cost_cents), Number(l.quantity)])).toEqual([
    ['AQ Cable run', 0, 2], ['AQ Camera', 15000, 4], ['AQ Misc hardware', 2500, 1], ['AQ Mount', 1500, 4],
  ])
  expect(lines.data![0].estimate_line_components.map((c) => [Number(c.unit_cost_cents), Number(c.quantity_per)])).toEqual([[10, 50]])
  const proposal = await db.from('proposals').select('options, inclusions').eq('version_id', v).single()
  expect(proposal.data).toEqual({ options: { unitPrices: true }, inclusions: 'AQ inclusions' })
  const old = await db.from('estimate_lines').select('unit_cost_cents').eq('version_id', ids.version).eq('description', 'AQ Camera').single()
  expect(Number(old.data!.unit_cost_cents)).toBe(18000)
  const oldEst = await db.from('estimates').select('customer_id, copied_from').eq('id', ids.estimate).single()
  expect(oldEst.data).toEqual({ customer_id: ids.oldCo, copied_from: null })

  await page.getByRole('link', { name: /Created from quote #\d+/ }).click()
  await expect(page).toHaveURL(new RegExp(`/estimates/${ids.estimate}`))
})

test('on a phone the checkboxes and bar are 44 px, the dialog is full screen and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  const box = row(page, 'General', 'AQ Mount').locator('.ag-selection-checkbox input')
  await box.check()
  const b = (await box.boundingBox())!
  expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44)
  const save = page.getByRole('button', { name: 'Save as assembly' })
  expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await save.click()
  const dialog = page.getByRole('dialog', { name: 'Save as assembly' })
  // measured after the zoom-in animation
  await expect.poll(async () => (await dialog.boundingBox())!.width).toBeGreaterThanOrEqual(375)
  await expect.poll(async () => (await dialog.boundingBox())!.height).toBeGreaterThanOrEqual(812)
  expect((await dialog.getByLabel('Name').boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content).toBeLessThanOrEqual(width)
})

test('techs and supervisors never reach the estimate page', async ({ page }) => {
  await page.goto('/login')
  await signInTech(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await expect(page).toHaveURL(/\/my$/)
  await expect(page.getByRole('button', { name: 'Create similar quote' })).toHaveCount(0)
  await page.context().clearCookies()
  await page.goto('/login')
  await signInSupervisor(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await expect(page).toHaveURL(/\/field$/)
  await expect(page.locator('.ag-selection-checkbox')).toHaveCount(0)
})

test('a refused copy says why, and an old version on screen offers no Create similar quote', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await page.route('**/rest/v1/rpc/copy_estimate', (r) => r.fulfill({ status: 400, json: { code: '22023', message: 'that site is not the customer\'s' } }))
  await page.getByRole('button', { name: 'Create similar quote' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create similar quote' })
  await dialog.getByPlaceholder('Search customers').fill('AQ Old')
  await expect(async () => {
    await dialog.getByRole('option', { name: /AQ Old Customer/ }).click()
    await expect(dialog.getByRole('button', { name: 'Create quote' })).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await dialog.getByRole('button', { name: 'Create quote' }).click()
  await expect(page.getByText('Couldn’t create the quote: that site is not the customer\'s')).toBeVisible()
  await page.unroute('**/rest/v1/rpc/copy_estimate')

  const db = await office()
  expect((await db.from('estimate_versions').update({ locked_at: new Date().toISOString() }).eq('id', ids.version)).error).toBeNull()
  expect((await db.rpc('revise_estimate', { p_estimate_id: ids.estimate })).error).toBeNull()
  await page.goto(`/estimates/${ids.estimate}?version=${ids.version}`)
  await expect(page.getByLabel('Version').locator('option:checked')).toContainText('v1')
  await expect(page.getByRole('button', { name: 'Create similar quote' })).toHaveCount(0)
  await page.goto(`/estimates/${ids.estimate}`)
  await expect(page.getByRole('button', { name: 'Create similar quote' })).toBeVisible()
})
