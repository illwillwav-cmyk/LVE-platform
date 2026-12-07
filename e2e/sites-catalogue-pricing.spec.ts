import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { newEstimate, signIn } from './helpers'

// Sites page, catalogue folders, price age, Mark price confirmed and customer special costs (spec 2026-11-30), in order.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

// Check-ins and backdated rows skip the field guards, so they go in as postgres on the local stack.
const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })

const ids = {
  vendor: crypto.randomUUID(), clover: crypto.randomUUID(), plant: crypto.randomUUID(), lane: crypto.randomUUID(),
  job: crypto.randomUUID(), dome: crypto.randomUUID(), bullet: crypto.randomUUID(), nvr: crypto.randomUUID(),
  cameras2: crypto.randomUUID(), old: crypto.randomUUID(), old2: crypto.randomUUID(),
}

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

async function noSidewaysScroll(page: Page, what: string) {
  await page.waitForLoadState('networkidle')
  const [content, window] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${window}px window`).toBeLessThanOrEqual(window)
}

test.beforeAll(async () => {
  const db = await office()
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull()
  ok(await db.from('suppliers').insert({ id: ids.vendor, name: 'SCP Vendor', email: 'orders@scp.test' }))
  ok(await db.from('customers').insert({ id: ids.clover, name: 'SCP Clover' }))
  ok(await db.from('properties').insert([
    { id: ids.plant, customer_id: ids.clover, name: 'SCP Plant', street1: '1 Scp Way', city: 'Phoenix' },
    { id: ids.lane, customer_id: ids.clover, name: '', street1: '2 Scp Lane', city: 'Mesa' },
  ]))
  ok(await db.from('items').insert([
    { id: ids.dome, name: 'SCP Dome', manufacturer: 'Hanwha', part_number: 'SCPD-1', category: 'SCP/Cameras/Domes', unit_cost_cents: 20000 },
    { id: ids.bullet, name: 'SCP Bullet', manufacturer: '', part_number: '', category: 'SCP/Cameras/Bullets', unit_cost_cents: 10000 },
    { id: ids.cameras2, name: 'SCP Camx', manufacturer: '', part_number: '', category: 'SCP/Cameras2', unit_cost_cents: 10000 },
    { id: ids.nvr, name: 'SCP NVR', manufacturer: '', part_number: 'SCPN-1', category: 'SCP/Recorders', unit_cost_cents: 50000 },
    { id: ids.old, name: 'SCP Old', manufacturer: 'Axis', part_number: 'OLD-77', category: 'SCP/Old', unit_cost_cents: 9900 },
    { id: ids.old2, name: 'SCP Old Two', manufacturer: '', part_number: '', category: 'SCP/Old', unit_cost_cents: 5000 },
  ]))
  ok(await db.from('item_vendor_prices').insert({ item_id: ids.old, supplier_id: ids.vendor, unit_cost_cents: 9900 }))
  sql(`
    update public.item_vendor_prices set updated_at = now() - interval '200 days' where item_id = '${ids.old}';
    update public.items set cost_updated_at = now() - interval '200 days' where id = '${ids.old2}';
    set session_replication_role = replica;
    insert into public.jobs (id, job_number, customer_id, property_id, title)
      values ('${ids.job}', 97001, '${ids.clover}', '${ids.plant}', 'SCP job');
    insert into public.time_entries (job_id, user_id, started_at, ended_at, checkin_lat, checkin_lng)
      select '${ids.job}', p.id, now() - interval '1 day', now() - interval '23 hours', 33.4484, -112.0740
      from public.profiles p where p.role = 'tech' limit 1;
  `)
})

test('Sites lists, filters, groups and maps the sites', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/sites')
  await page.getByLabel('Search sites').fill('scp')
  const plant = page.getByRole('link', { name: /SCP Plant/ })
  const lane = page.getByRole('link', { name: /2 Scp Lane/ })
  await expect(plant).toContainText('SCP Clover')
  await expect(plant).toContainText('1 Scp Way, Phoenix')
  await expect(plant).toContainText('Open jobs: 1')
  await expect(lane).toBeVisible()

  await page.getByRole('button', { name: 'Has an open job' }).click()
  await expect(lane).toHaveCount(0)
  await expect(plant).toBeVisible()
  await page.getByRole('button', { name: 'Has an open job' }).click()
  await page.getByRole('button', { name: 'No job in 12 months' }).click()
  await expect(plant).toHaveCount(0)
  await expect(lane).toBeVisible()
  await page.getByRole('button', { name: 'No job in 12 months' }).click()

  await page.getByRole('button', { name: 'Group by customer' }).click()
  await expect(page.locator('summary', { hasText: 'SCP Clover' })).toContainText('2')

  // The Map tab: a pin for the site with a check-in, and the one without is counted.
  await page.getByRole('tab', { name: 'Map' }).click()
  await expect(page).toHaveURL(/\?view=map/)
  await expect(page.getByText('1 site on the map. 1 site has no pin yet (no check-in).')).toBeVisible()
  await expect(page.locator('path.site-pin')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible()
  await page.locator('path.site-pin').click()
  // Leaflet fades a closed popup out over 200 ms, so for a moment there can be two: wait for the one that stays.
  await expect(page.locator('.leaflet-popup')).toHaveCount(1)
  await expect(page.locator('.leaflet-popup').getByRole('link', { name: 'SCP Plant' })).toHaveAttribute('href', `/sites/${ids.plant}`)
  // A filter redraws only the pins: still one map, at the zoom the user chose.
  await page.locator('.leaflet-control-zoom-out').click()
  const zoom = () => page.locator('.leaflet-tile').last().getAttribute('src').then((src) => src!.split('/')[3])
  await expect.poll(zoom).not.toBe('16')
  const zoomed = await zoom()
  await page.getByRole('button', { name: 'No job in 12 months' }).click()
  await expect(page.locator('path.site-pin')).toHaveCount(0)
  await page.getByRole('button', { name: 'No job in 12 months' }).click()
  await expect(page.locator('path.site-pin')).toHaveCount(1)
  await expect(page.locator('.leaflet-container')).toHaveCount(1)
  expect(await zoom()).toBe(zoomed)
  // The popup's link stays in the app (the Next router): no full page load.
  await page.evaluate(() => { (window as unknown as { scpMarker: boolean }).scpMarker = true })
  await page.locator('path.site-pin').click()
  await expect(page.locator('.leaflet-popup')).toHaveCount(1)
  await page.locator('.leaflet-popup').getByRole('link', { name: 'SCP Plant' }).click()
  await expect(page).toHaveURL(new RegExp(`/sites/${ids.plant}$`))
  expect(await page.evaluate(() => (window as unknown as { scpMarker?: boolean }).scpMarker)).toBe(true)

  // A phone: rows are cards and the chips scroll in their own bar, never the page.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/sites')
  await expect(page.getByRole('link', { name: /SCP Plant/ })).toBeVisible()
  await noSidewaysScroll(page, 'Sites list')
  await page.goto('/sites?view=map')
  await expect(page.locator('path.site-pin')).not.toHaveCount(0)
  await noSidewaysScroll(page, 'Sites map')
})

test('Items browse by folder on a phone, and Move to folder and Rename folder change only that folder', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/library/items')
  const folders = page.getByRole('navigation', { name: 'Folders' })
  await folders.getByRole('button', { name: /^SCP/ }).click()
  await folders.getByRole('button', { name: /^Cameras\s*2$/ }).click()
  await expect(page).toHaveURL(/folder=SCP%2FCameras/)
  await expect(folders.getByRole('button', { name: /^Domes/ })).toBeVisible()
  await expect(folders.getByRole('button', { name: /^Bullets/ })).toBeVisible()
  await folders.getByRole('button', { name: 'Up to SCP' }).click()
  await expect(folders.getByRole('button', { name: /^Recorders/ })).toBeVisible()

  await page.setViewportSize({ width: 2400, height: 1000 })
  await page.goto('/library/items?folder=SCP/Recorders')
  const nvr = page.getByRole('row', { name: /SCP NVR/ })
  await nvr.locator('.ag-selection-checkbox input').check()
  await page.getByRole('button', { name: 'Move to folder' }).click()
  await page.getByRole('dialog').getByLabel('Folder').fill('SCP/Storage')
  await page.getByRole('dialog').getByRole('button', { name: 'Move to folder' }).click()
  await expect(nvr).toHaveCount(0)
  await folders.getByRole('button', { name: /^Storage/ }).click()
  await expect(page.getByRole('row', { name: /SCP NVR/ })).toBeVisible()

  // Rename SCP/Cameras: its sub-folders move with it; SCP/Cameras2 is another folder and stays.
  await page.goto('/library/items?folder=SCP/Cameras')
  await expect(page.getByRole('row', { name: /SCP Dome/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /SCP Camx/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Rename folder' }).click()
  await page.getByRole('dialog').getByLabel('Folder').fill('SCP/Cams')
  await page.getByRole('dialog').getByRole('button', { name: 'Rename folder' }).click()
  await expect(page).toHaveURL(/folder=SCP%2FCams$/)
  await expect(page.getByRole('row', { name: /SCP Dome/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /SCP Bullet/ })).toBeVisible()
  await expect(folders.getByRole('button', { name: /^Domes/ })).toBeVisible()
  await page.goto('/library/items?folder=SCP/Cameras2')
  await expect(page.getByRole('row', { name: /SCP Camx/ })).toBeVisible()
})

test('an old price is flagged, asked for by email and marked confirmed', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/library/items?folder=SCP/Old')
  const old = page.getByRole('row', { name: /SCP Old\b(?! Two)/ })
  const two = page.getByRole('row', { name: /SCP Old Two/ })
  await expect(old.locator('[col-id="price_age"]')).toHaveText('6 months old')
  await expect(two.locator('[col-id="price_age"]')).toHaveText('6 months old')

  await page.getByRole('button', { name: /^Prices to check \(\d+\)$/ }).click()
  await expect(old).toBeVisible()
  await page.getByRole('button', { name: 'Request new pricing' }).click()
  // The seed's own prices are new, so SCP Vendor is the only email.
  const send = page.getByRole('dialog').getByRole('button', { name: 'Open email to SCP Vendor' })
  await expect(send).toBeVisible()
  const mailto = (await send.getAttribute('data-mailto'))!
  expect(mailto).toMatch(/^mailto:orders%40scp\.test\?/)
  expect(decodeURIComponent(mailto)).toContain('Axis · OLD-77 · SCP Old · $99.00 as of')
  await send.click()
  await page.keyboard.press('Escape')
  // Asked: it stops nagging, so it leaves Prices to check.
  await expect(old).toHaveCount(0)
  await page.getByRole('button', { name: /^Prices to check/ }).click()
  await expect(old.locator('[col-id="price_age"]')).toHaveText(/^Asked /)

  // Same price from the vendor: Mark price confirmed on the item form's vendor price dates it today.
  await old.getByRole('button', { name: 'Edit' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Mark SCP Vendor price confirmed' }).click()
  await dialog.getByRole('button', { name: 'Save item' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(old.locator('[col-id="price_age"]')).toHaveText('today')
  await expect(old.locator('[col-id="unit_cost_cents"]')).toHaveText('$99.00')

  // And from the Prices to check list for an item with only its own cost.
  await page.getByRole('button', { name: /^Prices to check/ }).click()
  await expect(two).toBeVisible()
  await expect(old).toHaveCount(0)
  await two.locator('.ag-selection-checkbox input').check()
  await page.getByRole('button', { name: 'Mark price confirmed' }).click()
  await expect(page.getByText('1 price marked confirmed')).toBeVisible()
  await expect(two).toHaveCount(0)
  await page.getByRole('button', { name: /^Prices to check/ }).click()
  await expect(two.locator('[col-id="price_age"]')).toHaveText('today')

  // The item form on a phone has no sideways scroll.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/library/items?folder=SCP/Old')
  await page.getByRole('row', { name: /SCP Old Two/ }).getByRole('button', { name: 'Edit' }).click()
  await page.getByText('More details').click()
  await expect(dialog.getByLabel('Active')).toBeVisible()
  const [content, width] = await dialog.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(content, 'item form: sideways scroll').toBeLessThanOrEqual(width)
  await noSidewaysScroll(page, 'item form')
  // An error in a folded field keeps More details open and is named by the Save bar.
  const every = dialog.getByLabel('Check price every … days')
  await every.fill('0')
  await page.getByText('More details', { exact: true }).click()
  await expect(every).toBeVisible()
  await expect(dialog.getByText('Fix Check price every in More details')).toBeVisible()
  await every.fill('')
  await expect(dialog.getByText('Fix Check price every in More details')).toHaveCount(0)
})

test('a customer special cost prices that customer’s new lines, flags older ones and is ignored once expired', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'SCP special costs')
  const estimateUrl = page.url()
  const add = async (text: string) => {
    await page.getByPlaceholder(/Add item, assembly/).first().fill(text)
    await page.getByRole('option', { name: new RegExp(`^${text}`) }).click()
  }
  await add('SCP Dome')
  const dome = page.getByRole('row', { name: /SCP Dome/ })
  await expect(dome.locator('[col-id="unit_cost_cents"]')).toHaveText('$200.00')
  const sellBefore = await dome.locator('[col-id="line_sell"]').innerText()

  const db = await office()
  const { data: est } = await db.from('estimates').select('customer_id').eq('title', 'SCP special costs').single()
  const customer = est!.customer_id!
  // An expired special cost on the NVR, through the database; the camera's through the customer page.
  expect((await db.from('customer_item_costs').insert({ customer_id: customer, item_id: ids.nvr, unit_cost_cents: 40000, expires_on: '2020-01-01' })).error).toBeNull()
  await page.goto(`/customers/${customer}`)
  const specials = page.getByRole('region', { name: 'Special costs' })
  await expect(specials.getByText('Expired 2020-01-01')).toBeVisible()
  await specials.getByRole('button', { name: 'Add special cost' }).click()
  // Picked by id from the list: typing the name alone picks nothing.
  await specials.getByLabel('Item').fill('SCPD-1')
  await specials.getByLabel('Special cost', { exact: true }).fill('150')
  await expect(specials.getByRole('button', { name: 'Save special cost' })).toBeDisabled()
  await specials.getByRole('option', { name: 'SCP Dome · SCPD-1' }).click()
  await expect(specials.getByText('Chosen: SCP Dome · SCPD-1')).toBeVisible()
  await specials.getByLabel('Note').fill('SPA #1234')
  await specials.getByRole('button', { name: 'Save special cost' }).click()
  await expect(specials.locator('[data-special-cost="SCP Dome · SCPD-1"]')).toContainText('$150.00')

  // Another customer's special cost on the NVR, from the item form: it must not reach this estimate.
  await page.goto('/library/items?folder=SCP')
  await page.getByRole('row', { name: /SCP NVR/ }).getByRole('button', { name: 'Edit' }).click()
  const form = page.getByRole('region', { name: 'Special costs by customer' })
  await form.getByRole('button', { name: 'Add special cost' }).click()
  await form.getByPlaceholder('Search customers').fill('SCP Clover')
  await form.getByRole('option', { name: /SCP Clover/ }).click()
  await expect(form.getByRole('combobox', { name: 'Site' })).toHaveCount(0)
  await form.getByLabel('Special cost', { exact: true }).fill('300')
  await form.getByRole('button', { name: 'Save special cost' }).click()
  await expect(form.locator('[data-special-cost="SCP Clover"]')).toContainText('$300.00')
  await page.keyboard.press('Escape')

  // The older line is flagged; Use special cost lowers its cost, and its sell by the saving plus markup.
  await page.goto(estimateUrl)
  const notice = page.getByRole('complementary', { name: 'Special costs' })
  await expect(notice).toContainText('A line isn’t using this customer’s special cost.')
  await notice.getByRole('button', { name: 'Use special cost' }).click()
  await expect(notice).toHaveCount(0)
  await expect(dome.locator('[col-id="unit_cost_cents"]')).toHaveText('$150.00')
  await expect(dome.locator('[col-id="description"]')).toContainText('Special cost')
  const money = (s: string) => Number(s.replace(/[$,]/g, ''))
  const sellAfter = money(await dome.locator('[col-id="line_sell"]').innerText())
  expect(sellAfter).toBeLessThan(money(sellBefore) - 50)

  // A new line takes it at once; the NVR keeps its normal cost (expired here, another customer's there).
  await add('SCP Dome')
  await expect(dome).toHaveCount(2)
  await expect(dome.nth(1).locator('[col-id="unit_cost_cents"]')).toHaveText('$150.00')
  await expect(dome.nth(1).locator('[col-id="description"]')).toContainText('Special cost')
  await add('SCP NVR')
  const nvr = page.getByRole('row', { name: /SCP NVR/ })
  await expect(nvr.locator('[col-id="unit_cost_cents"]')).toHaveText('$500.00')
  await expect(nvr.locator('[col-id="description"]')).not.toContainText('Special cost')

  // The estimate moves to Clover: its Dome lines are at the first customer's special cost, so they offer the catalog
  // cost back; the NVR, still at its catalog cost, offers Clover's lower special cost.
  await expect(dome.nth(1).locator('[col-id="unit_cost_cents"]')).toHaveText('$150.00')
  await page.waitForLoadState('networkidle')
  expect((await db.from('estimates').update({ customer_id: ids.clover }).eq('title', 'SCP special costs')).error).toBeNull()
  await page.reload()
  await expect(notice).toContainText('3 lines are not priced for this customer.')
  await expect(notice.getByRole('button', { name: 'Use catalog cost' })).toHaveCount(2)
  await notice.getByRole('button', { name: 'Use special cost' }).click()
  await expect(nvr.locator('[col-id="unit_cost_cents"]')).toHaveText('$300.00')
  await notice.getByRole('button', { name: 'Use catalog cost' }).first().click()
  await notice.getByRole('button', { name: 'Use catalog cost' }).click()
  await expect(notice).toHaveCount(0)
  await expect(dome.first().locator('[col-id="unit_cost_cents"]')).toHaveText('$200.00')
  await expect(dome.nth(1).locator('[col-id="unit_cost_cents"]')).toHaveText('$200.00')
})
