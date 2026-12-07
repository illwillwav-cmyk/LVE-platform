import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// The office job page's Devices & cable: a job with two cameras on the prints, one recorded in IDF1 on a PoE switch.
// Seeds its own customer, site, job and items.
test.describe.configure({ mode: 'serial' })

const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const tag = Math.random().toString(36).slice(2, 7)
const customerId = crypto.randomUUID(), siteId = crypto.randomUUID()
let jobId = ''
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test('seed: two camera slots, one camera recorded in IDF1 on a 370 W switch', async () => {
  const db: SupabaseClient<Database> = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const signed = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signed.error) throw signed.error
  ok(await db.from('customers').insert({ id: customerId, name: `Devices Dairy ${tag}` }).select())
  ok(await db.from('properties').insert({ id: siteId, customer_id: customerId, street1: '7 Barn Rd' }).select())
  jobId = ok(await db.rpc('create_job_from_site', { p_customer_id: customerId, p_property_id: siteId, p_title: 'Dairy cameras', p_details: '' }))
  const [swItem, camItem] = ok(await db.from('items').insert([
    { name: `E2E switch ${tag}`, unit_cost_cents: 0, device_type: 'poe_switch', poe_watts: 370 },
    { name: `E2E camera ${tag}`, unit_cost_cents: 0, device_type: 'camera', poe_draw_w: 12.5 },
  ]).select('id'))
  const line = ok(await db.from('job_materials').insert({ job_id: jobId, description: 'Dome camera', quantity: 2, device_type: 'camera', sort_order: 1 }).select('id').single())
  const s1 = crypto.randomUUID()
  ok(await db.from('device_slots').insert([['CAM-01', 'Lobby'], ['CAM-02', 'Dock']].map(([label, location], i) =>
    ({ id: i === 0 ? s1 : crypto.randomUUID(), job_id: jobId, job_material_id: line.id, device_type: 'camera' as const, label, location, sort_order: i + 1 }))).select())
  const sw = crypto.randomUUID()
  ok(await db.from('devices').insert({ id: sw, property_id: siteId, job_id: jobId, device_type: 'poe_switch', label: 'SW1', location: 'IDF1 rack', closet: 'IDF1', item_id: swItem.id }).select())
  ok(await db.from('devices').insert({ property_id: siteId, job_id: jobId, slot_id: s1, job_material_id: line.id, device_type: 'camera', label: 'CAM-01', location: 'Lobby',
    closet: 'IDF1', switch_id: sw, switch_port: '3', patch_panel: 'PP-A', panel_port: '1', cable_id: 'IDF1-A-001', item_id: camItem.id }).select())
})

test('the office sees 1/2 cameras recorded, the devices with their wiring, and the closet\'s PoE', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${jobId}?tab=devices`)
  await expect(page.getByRole('tablist', { name: 'Work' }).getByRole('tab', { name: 'Devices & cable', exact: true })).toHaveAttribute('aria-selected', 'true')
  const schedule = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Device schedule', exact: true }) })
  await expect(schedule).toContainText('1/2')
  const devices = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Devices', exact: true }) })
  const row = devices.getByRole('row').filter({ hasText: 'CAM-01' })
  await expect(row).toContainText('IDF1-A-001')
  await expect(row).toContainText('SW1 / 3')
  await expect(row).toContainText('Recorded')
  await expect(devices.getByRole('row').filter({ hasText: 'CAM-02' })).toContainText('Not recorded')
  const closets = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Closets', exact: true }) })
  await expect(closets).toContainText('IDF1')
  await expect(closets).toContainText('12.5 / 370 W')
  await row.getByRole('button', { name: 'CAM-01' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('on a 375 px phone the devices are rows, with no sideways scroll', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const page = await phone.newPage()
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${jobId}?tab=devices`)
  await expect(page.getByRole('listitem').filter({ hasText: 'CAM-02' })).toContainText('Not recorded')
  await noSideScroll(page, 'job, devices')
  await phone.close()
})
