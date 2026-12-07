import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { addCalendarDays, phoenixToday } from '@/lib/az-clock'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Service and warranty calls, first part: the office and a supervisor take calls, Warranty is ticked from a device under
// warranty (and can be unticked), the tech on the visit sees the device's history and no money, and calls are closed.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const customer = crypto.randomUUID(), siteA = crypto.randomUUID(), siteB = crypto.randomUUID(), camera = crypto.randomUUID()
let warrantyCall = '', supervisorCall = ''

async function office(): Promise<SupabaseClient<Database>> {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const phone = { viewport: { width: 375, height: 812 }, hasTouch: true }
const noSideScroll = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

test('seed: a camera under warranty at one site, a finished install job at another', async () => {
  const db = await office()
  expect((await db.from('customers').insert({ id: customer, name: 'Desert Clinic' })).error).toBeNull()
  expect((await db.from('properties').insert([{ id: siteA, customer_id: customer, street1: '10 Saguaro Way' },
    { id: siteB, customer_id: customer, street1: '20 Mesquite Rd' }])).error).toBeNull()
  // the camera's warranty ends next month; nothing else at site A is under warranty
  expect((await db.from('devices').insert({ id: camera, property_id: siteA, location: 'Lobby', label: 'CAM-04',
    warranty_ends: addCalendarDays(phoenixToday(), 31) })).error).toBeNull()
  // an install job at site B, closed out (rows skipped by the office) and complete
  const { data: install, error } = await db.rpc('create_job_from_site', { p_customer_id: customer, p_property_id: siteB, p_title: 'Clinic cameras', p_details: '' })
  expect(error).toBeNull()
  expect((await db.from('closeout_signoffs').insert(['as_builts', 'test_aim', 'walkthrough'].map((kind) =>
    ({ job_id: install!, kind: kind as 'as_builts', not_needed: true, note: 'e2e' })))).error).toBeNull()
  expect((await db.from('jobs').update({ warranty_start: phoenixToday(), status: 'complete' }).eq('id', install!)).error).toBeNull()
})

test('the office takes a warranty call about the camera and puts Dev Tech on it', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/service')
  await page.getByRole('button', { name: 'New service call' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('Search customers').fill('Desert Clinic')
  await dialog.getByRole('option', { name: /Desert Clinic/ }).click()
  await dialog.getByLabel('Site').selectOption({ label: '10 Saguaro Way' })
  const warranty = dialog.getByRole('checkbox', { name: 'Warranty (no charge)' })
  await expect(warranty).not.toBeChecked()                    // nothing at the site alone is under warranty
  await dialog.getByLabel('Device').selectOption({ label: 'CAM-04 · Lobby' })
  await expect(warranty).toBeChecked()                        // LVE ticks it from the camera's warranty end
  await expect(dialog).toContainText('Under warranty to')
  await warranty.uncheck()                                    // the office can untick it
  await expect(warranty).not.toBeChecked()
  await warranty.check()
  await dialog.getByLabel(/What.s wrong/).fill('Camera 4 offline')
  await dialog.getByLabel('Details').fill('Front desk called, lobby dome shows no picture')
  await dialog.getByRole('button', { name: 'Create service call' }).click()

  // straight to the visit dialog on the new call
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+\?tab=plan/)
  warrantyCall = page.url().match(/\/jobs\/([0-9a-f-]+)/)![1]
  const visit = page.getByRole('dialog')
  await expect(visit.getByRole('heading', { name: 'Schedule Job Visit' })).toBeVisible()
  await visit.getByRole('button', { name: 'Dev Tech' }).click()
  await visit.getByRole('button', { name: 'Schedule visit' }).click()
  await expect(visit).toBeHidden()

  // a service job: Service and Warranty in the header, about the camera; no flow bar and no Closeout tab
  const header = page.locator('main header')
  await expect(header.getByText('Service', { exact: true })).toBeVisible()
  await expect(header.getByText('Warranty', { exact: true })).toBeVisible()
  await expect(header.getByRole('link', { name: 'About CAM-04 · Lobby' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Where this is' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Closeout' })).toHaveCount(0)

  // listed on /service with its visit
  await page.goto('/service')
  const row = page.getByRole('listitem').filter({ hasText: 'Camera 4 offline' })
  await expect(row).toContainText('Warranty')
  await expect(row).not.toContainText('Not scheduled')
})

test('Dev Tech (375 px) sees the call, the camera and its history, and no money, billing or warranty word', async ({ browser }) => {
  const ctx = await browser.newContext(phone)
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await expect(tech.getByText('Camera 4 offline').first()).toBeVisible()
  await tech.goto(`/my/jobs/${warrantyCall}?view=devices`)
  const card = tech.locator('section, div').filter({ has: tech.getByRole('heading', { name: 'This call is about' }) }).last()
  await expect(card).toContainText('CAM-04 · Lobby')
  await expect(card).toContainText('Installed')
  await tech.goto(`/my/jobs/${warrantyCall}?view=info`)
  await expect(tech.getByText('Front desk called, lobby dome shows no picture')).toBeVisible()
  const text = await tech.locator('body').innerText()
  for (const word of ['$', 'Warranty', 'warranty', 'To invoice', 'No charge', 'Invoiced']) expect(text, word).not.toContain(word)
  await noSideScroll(tech)
  await ctx.close()
})

test('a supervisor (375 px) takes a call from the field home', async ({ browser }) => {
  const ctx = await browser.newContext(phone)
  const sup = await ctx.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.getByRole('button', { name: 'New service call' }).click()
  const dialog = sup.getByRole('dialog')
  await dialog.getByPlaceholder('Search customers').fill('Desert Clinic')
  await dialog.getByRole('option', { name: /Desert Clinic/ }).click()
  await dialog.getByLabel('Site').selectOption({ label: '20 Mesquite Rd' })
  // the install job finished today: its 12-month warranty is suggested here too
  await expect(dialog.getByRole('checkbox', { name: 'Warranty (no charge)' })).toBeChecked()
  await dialog.getByRole('checkbox', { name: 'Warranty (no charge)' }).uncheck()
  await dialog.getByLabel(/What.s wrong/).fill('Door 2 not unlocking')
  const create = dialog.getByRole('button', { name: 'Create service call' })
  expect((await create.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await dialog.getByLabel(/What.s wrong/).evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px')
  await create.click()

  await expect(sup).toHaveURL(/\/field\/jobs\/[0-9a-f-]+/)
  supervisorCall = sup.url().match(/\/field\/jobs\/([0-9a-f-]+)/)![1]
  await expect(sup.getByRole('heading', { name: 'Schedule Job Visit' })).toBeVisible()
  await sup.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(sup.getByRole('heading', { name: 'Door 2 not unlocking' })).toBeVisible()
  await expect(sup.getByText('Service call', { exact: true })).toBeVisible()
  expect(await sup.locator('body').innerText()).not.toContain('$')
  await noSideScroll(sup)
  await ctx.close()
})

test('the office closes both calls: the warranty one never shows in To invoice and the camera shows Serviced; Mark invoiced and Undo', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  // the unscheduled supervisor call is a Call to schedule
  const todo = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs you today' }) })
  await expect(todo.getByText('Door 2 not unlocking')).toBeVisible()
  await expect(todo).toContainText('Call to schedule')

  for (const id of [warrantyCall, supervisorCall]) {
    await page.goto(`/jobs/${id}`)
    await page.getByLabel('Status').selectOption({ label: 'Complete' })
    await expect(page.locator('main header')).toContainText('Complete')
  }
  const db = await office()
  const { data: events } = await db.from('device_events').select('kind, job_id').eq('device_id', camera)
  expect(events).toEqual([{ kind: 'serviced', job_id: warrantyCall }])
  await page.goto(`/sites/${siteA}?tab=devices`)
  await page.getByText('CAM-04').first().click()
  await expect(page.getByRole('dialog')).toContainText('Camera 4 offline')

  await page.goto('/')
  await expect(todo.getByText('To invoice', { exact: true })).toHaveCount(1)
  await expect(todo.getByText('Door 2 not unlocking')).toBeVisible()
  await expect(todo.getByText('Camera 4 offline')).toHaveCount(0)   // warranty: never To invoice
  await todo.getByRole('button', { name: 'Mark invoiced' }).click()
  await expect(todo.getByText('Door 2 not unlocking')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(todo.getByText('Door 2 not unlocking')).toBeVisible()
  await page.goto(`/jobs/${supervisorCall}`)
  await expect(page.getByLabel('Billing')).toHaveValue('to_invoice')
})

test('a completed install job\'s flow bar offers New service call, filled in with Warranty ticked', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  const db = await office()
  const { data: install } = await db.from('jobs').select('id').eq('property_id', siteB).eq('kind', 'install').single()
  await page.goto(`/jobs/${install!.id}`)
  await page.getByRole('link', { name: 'New service call' }).click()
  await expect(page).toHaveURL(/\/service\?new=call/)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Site')).toHaveValue(siteB)
  await expect(dialog.getByRole('checkbox', { name: 'Warranty (no charge)' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})
