import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn, signInTech } from './helpers'

// AGENTS 4v: the guided device wizard at 375 px (scans, prefilled IP/channel/port, Add another like this), check-out's
// Devices today, and Search this site (a note, a device by IP, a PDF by a word inside it). One serial file, wiped after.
test.describe.configure({ mode: 'serial' })
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const customerId = crypto.randomUUID(), siteId = crypto.randomUUID()
let jobId = ''
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test('seed: a job with three cameras on the prints, the site\'s switch, NVR and first camera, and a site note', async () => {
  const db: Db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const signed = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signed.error) throw signed.error
  ok(await db.from('customers').insert({ id: customerId, name: 'Wizard Winery' }).select())
  ok(await db.from('properties').insert({ id: siteId, customer_id: customerId, street1: '9 Vine Rd' }).select())
  jobId = ok(await db.rpc('create_job_from_site', { p_customer_id: customerId, p_property_id: siteId, p_title: 'Winery cameras', p_details: '' }))
  const task = ok(await db.from('tasks').insert({ job_id: jobId, title: 'Hang cameras' }).select('id').single())
  const tech = ok(await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  ok(await db.from('task_assignees').insert({ task_id: task.id, job_id: jobId, user_id: tech.id }).select())
  const line = ok(await db.from('job_materials').insert({ job_id: jobId, description: 'Dome camera', manufacturer: 'Axis', part_number: 'P3265',
    quantity: 3, device_type: 'camera', sort_order: 1 }).select('id').single())
  ok(await db.from('device_slots').insert([['C-1', 'Lobby'], ['C-2', 'Hall'], ['C-3', 'Dock']].map(([label, location], i) =>
    ({ job_id: jobId, job_material_id: line.id, device_type: 'camera' as const, label, location, sort_order: i + 1 }))).select())
  const sw = crypto.randomUUID(), nvr = crypto.randomUUID()
  ok(await db.from('devices').insert([
    { id: sw, property_id: siteId, device_type: 'poe_switch', label: 'SW-01', location: 'IDF 1' },
    { id: nvr, property_id: siteId, device_type: 'nvr', label: 'NVR-01', location: 'IDF 1' },
  ]).select())
  // an earlier camera (another job) and a printer that already holds the next address
  ok(await db.from('devices').insert([
    { property_id: siteId, device_type: 'camera', label: 'CAM-00', location: 'Gate', ip: '10.20.0.31', nvr_id: nvr, nvr_channel: 1,
      switch_id: sw, switch_port: '1', vlan: 20, gateway: '10.20.0.1', closet: 'IDF 1' },
    // same keys in both rows: a bulk insert sends null for a key another row lacks
    { property_id: siteId, device_type: 'other', label: 'PRN-01', location: 'Office', ip: '10.20.0.32', nvr_id: null, nvr_channel: null,
      switch_id: sw, switch_port: '2', vlan: null, gateway: null, closet: 'IDF 1' },
  ]).select())
  ok(await db.from('site_notes').insert({ property_id: siteId, body: 'Gate code is 4471. Ask for Marco.' }).select())
})

test('the office uploads a PDF to the site; Search this site finds it by a word inside it', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/sites/${siteId}?tab=files`)
  const extracted = page.waitForResponse((r) => /\/api\/site-files\/[0-9a-f-]+\/text$/.test(r.url()))
  await page.getByLabel('Upload to Crew files').setInputFiles('e2e/fixtures/site-search.pdf')
  expect((await extracted).status()).toBe(200)
  await page.getByRole('searchbox', { name: 'Search this site' }).fill('zebracorn')
  await page.getByRole('button', { name: 'Search this site' }).click()
  const results = page.getByRole('list', { name: 'Search results' })
  await expect(results.getByRole('link', { name: /site-search\.pdf/ })).toBeVisible()
  await expect(results).toContainText('zebracorn')
})

test('the tech adds a camera with the wizard at 375 px, the next starts prefilled, check-out shows it, site search finds it', async ({ browser }) => {
  test.setTimeout(240_000)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, permissions: ['camera'] })
  await phone.addInitScript(() => {
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
      async detect() { return [{ rawValue: 'SN=ACCC8E0001 MAC=00408C000001' }] }
    }
  })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/my/jobs/${jobId}?view=devices`)
  await expect(tech.getByText('0 of 3 recorded')).toBeVisible()
  await tech.getByRole('button', { name: 'Add device' }).click()
  const w = tech.getByRole('dialog', { name: 'Add device' })
  await expect(w.getByRole('heading', { name: 'What did you install?' })).toBeVisible()
  await noSideScroll(tech, 'wizard tiles')
  await w.getByRole('button', { name: /^Camera 1 of 3 – Lobby/ }).click()

  const next = () => w.getByRole('button', { name: 'Next', exact: true }).click()
  const skip = () => w.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(w.getByLabel('Label')).toHaveValue('C-1')
  await expect(w.getByLabel('Location')).toHaveValue('Lobby')
  await expect(w.getByRole('button', { name: 'Skip' })).toHaveCount(0)   // label and location can't be skipped
  await noSideScroll(tech, 'wizard slide 1')
  await next()
  await expect(w.getByLabel('Make')).toHaveValue('Axis')
  await expect(w.getByLabel('Model')).toHaveValue('P3265')
  await next()
  await w.getByRole('button', { name: 'Scan serial' }).click()
  await expect(w.getByLabel('Serial', { exact: true })).toHaveValue('ACCC8E0001')
  await next()
  await w.getByRole('button', { name: 'Scan MAC' }).click()
  await expect(w.getByLabel('MAC', { exact: true })).toHaveValue('00:40:8C:00:00:01')
  await next()
  await expect(w.getByLabel('IP')).toHaveValue('10.20.0.33')          // .32 is the printer's
  await expect(w.getByLabel('Gateway')).toHaveValue('10.20.0.1')
  await next()
  await expect(w.getByLabel('NVR').locator('option:checked')).toHaveText('NVR-01')
  await expect(w.getByLabel('Channel')).toHaveValue('2')
  await next()
  await skip()                                                        // mount and lens
  await expect(w.getByLabel('Closet')).toHaveValue('IDF 1')
  await expect(w.getByLabel('Switch').locator('option:checked')).toHaveText('SW-01')
  await expect(w.getByLabel('Port')).toHaveValue('3')
  await noSideScroll(tech, 'wizard switch slide')
  await next()
  await skip()                                                        // patch panel
  await skip()                                                        // photo
  await expect(w.getByRole('heading', { name: 'C-1' })).toBeVisible()
  await expect(w).toContainText('10.20.0.33')
  await w.getByRole('button', { name: 'Save device' }).click()
  await expect(w.getByRole('status')).toHaveText('C-1 saved')

  // Add another like this: the next slot, with the next IP, channel and port
  await w.getByRole('button', { name: 'Add another like this' }).click()
  await expect(w.getByLabel('Label')).toHaveValue('C-2')
  await expect(w.getByLabel('Location')).toHaveValue('Hall')
  await next(); await next(); await next(); await next()
  await expect(w.getByLabel('IP')).toHaveValue('10.20.0.34')
  await next()
  await expect(w.getByLabel('Channel')).toHaveValue('3')
  await next(); await next()
  await expect(w.getByLabel('Port')).toHaveValue('4')
  await w.getByRole('button', { name: 'Close' }).click()
  await expect(w).toBeHidden()
  await expect(tech.getByText('1 of 3 recorded')).toBeVisible()

  // Check-out: Devices today lists C-1 and what is left; check-out goes on without adding more
  await tech.goto(`/my/jobs/${jobId}?sheet=checkout`)
  const sheet = tech.getByRole('dialog', { name: 'End my day' })
  for (let i = 1; i < 6; i++) {
    if (i === 4) await sheet.getByLabel('What got done').fill('Hung the lobby camera')
    await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  }
  await expect(sheet).toContainText('Step 6 of 7')
  await expect(sheet.getByRole('list', { name: 'Devices recorded today' })).toContainText('C-1 · Lobby')
  await expect(sheet).toContainText('Expected left: 2 cameras')
  await expect(sheet.getByRole('button', { name: 'Add device' })).toBeVisible()
  await noSideScroll(tech, 'check-out Devices today')
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet).toContainText('Step 7 of 7')
  await sheet.getByRole('button', { name: 'Close' }).click()

  // Search this site, on the tech's Site tab: a note, a device by IP, the crew PDF by a word inside it
  await tech.goto(`/my/jobs/${jobId}?view=site`)
  const box = tech.getByRole('searchbox', { name: 'Search this site' })
  const results = tech.getByRole('list', { name: 'Search results' })
  const search = async (q: string) => { await box.fill(q); await tech.getByRole('button', { name: 'Search this site' }).click() }
  await search('4471')
  await expect(results.getByRole('link', { name: /Site note/ })).toContainText('Gate code')
  await search('10.20.0.33')
  await expect(results.getByRole('link', { name: /C-1 · Lobby/ })).toBeVisible()
  await search('zebracorn')
  await expect(results.getByRole('link', { name: /site-search\.pdf/ })).toBeVisible()
  await noSideScroll(tech, 'site search')
  await phone.close()
})
