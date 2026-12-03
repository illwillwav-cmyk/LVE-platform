import { execSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// Office flow part 2 (AGENTS.md 4u): emailed proposals into a captured fake inbox (nothing is really sent), requests
// that become a walk on the schedule and then an estimate, and Ctrl/Cmd+K. In order.
test.describe.configure({ mode: 'serial' })
const inbox = process.env.LVE_EMAIL_FAKE_INBOX!
test.afterAll(() => {
  rmSync(inbox, { recursive: true, force: true })
  execSync('npm run db:dev', { stdio: 'inherit' })
})

const ids = { customer: crypto.randomUUID(), property: crypto.randomUUID(), estimate: '', number: 0 }

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

test.beforeAll(async () => {
  rmSync(inbox, { recursive: true, force: true })
  const db = await office()
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull()
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Quinn Okapi', company_name: 'Okapi HOA', email: 'quinn@okapi.test' }))
  ok(await db.from('properties').insert({ id: ids.property, customer_id: ids.customer, street1: '77 Okapi Way', city: 'Mesa' }))
  const made = await db.rpc('create_estimate', { p_title: 'OK Gate cameras', p_customer_id: ids.customer, p_property_id: ids.property })
  ok(made)
  ids.estimate = made.data!
  const est = await db.from('estimates').select('current_version_id, estimate_number').eq('id', ids.estimate).single()
  ids.number = est.data!.estimate_number!
  const v = est.data!.current_version_id!
  const base = await db.from('estimate_sections').select('id').eq('version_id', v).single()
  ok(await db.from('estimate_lines').insert({ version_id: v, section_id: base.data!.id, sort_order: 1, description: 'OK Gate work', unit: 'lot', quantity: 1, unit_cost_cents: 50000 }))
  ok(await db.from('proposals').insert({ version_id: v, terms: 'OK terms.' }))
})

async function openProposal(page: Page) {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}?tab=proposal`)
}

test('without email set up, Email proposal is hidden, Copy link stays, and Settings says so', async ({ page }) => {
  await openProposal(page)
  await expect(page.getByRole('button', { name: 'Create link' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Email proposal' })).toHaveCount(0)
  await page.goto('/settings?tab=company')
  await expect(page.getByText('Email isn’t set up yet')).toBeVisible()
  await page.getByRole('link', { name: 'Setup notes' }).click()
  await expect(page.getByRole('heading', { name: 'Sending proposals from LVE' })).toBeVisible()
})

test('Email proposal sends the PDF and a sign link; the customer signs from the email; the office sees Signed', async ({ page, browser }) => {
  mkdirSync(inbox, { recursive: true })
  await openProposal(page)
  await page.getByRole('button', { name: 'Email proposal' }).click()
  const anyway = page.getByRole('dialog').getByRole('button', { name: 'Send anyway' })
  if (await anyway.isVisible({ timeout: 3000 }).catch(() => false)) await anyway.click()
  const dialog = page.getByRole('dialog', { name: 'Email proposal' })
  await expect(dialog.getByLabel('To')).toHaveValue('quinn@okapi.test')   // the customer's email
  await expect(dialog.getByLabel('Message')).not.toHaveValue('')           // the company default
  await dialog.getByLabel('CC').fill('ops@okapi.test')
  await dialog.getByRole('button', { name: 'Send email' }).click()
  await expect(page.getByText('Emailed to quinn@okapi.test', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Emails sent' })).toContainText('Emailed to quinn@okapi.test (cc ops@okapi.test)')
  await expect(page.getByLabel('Status')).toContainText(/sent/i)

  const files = readdirSync(inbox).filter((f) => f.endsWith('.json'))
  expect(files).toHaveLength(1)
  const mail = JSON.parse(readFileSync(join(inbox, files[0]), 'utf8'))
  expect(mail.to).toEqual(['quinn@okapi.test'])
  expect(mail.cc).toEqual(['ops@okapi.test'])
  expect(mail.subject).toBe('Proposal: OK Gate cameras from Acme Low Voltage')
  expect(mail.from).toMatch(/ at Acme Low Voltage" </)
  expect(mail.replyTo).toBe(process.env.SEED_OFFICE_EMAIL)
  expect(mail.attachments[0].filename).toMatch(/^Proposal E-\d+ v1\.pdf$/)
  expect(Buffer.from(mail.attachments[0].content, 'base64').subarray(0, 5).toString()).toBe('%PDF-')
  expect(mail.html).toContain('Review and sign')
  const link = /Review and sign: (\S+)/.exec(mail.text)![1]
  expect(link).toBe(await page.getByLabel('Link', { exact: true }).inputValue())

  // the customer opens the link from the email on a phone and signs with their typed name
  const customer = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const phone = await customer.newPage()
  await phone.goto(link)
  const agreement = phone.getByRole('region', { name: 'Agreement' })
  await agreement.getByRole('button', { name: 'Sign and accept' }).click()
  const form = phone.getByRole('form', { name: 'Sign this proposal' })
  await form.getByLabel('Full name').fill('Quinn Okapi')
  await form.getByText('Use my typed name as signature').click()
  await form.getByLabel('I have read and agree to this proposal and its terms').check()
  await form.getByRole('button', { name: 'Sign proposal' }).click()
  await expect(agreement.getByRole('status')).toContainText('Signed by Quinn Okapi on')
  await customer.close()

  await page.reload()
  await expect(page.getByRole('status', { name: 'Signed by customer' })).toContainText('Quinn Okapi')
})

test('a request becomes a walk on the schedule, then an estimate; Home shows it while New', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/requests')
  await page.getByRole('button', { name: 'New request' }).click()
  const dialog = page.getByRole('dialog', { name: 'New request' })
  await dialog.getByPlaceholder('Search customers').fill('Okapi HOA')
  await dialog.getByRole('option', { name: /Quinn Okapi/ }).click()
  await dialog.getByLabel('Who called').fill('Quinn')
  await dialog.getByLabel('What for').fill('OK pool cameras')
  await dialog.getByLabel('Notes').fill('OK gate code 4321, call first')
  await dialog.getByRole('button', { name: 'Add request' }).click()
  const row = page.getByRole('list', { name: 'Requests' }).getByRole('listitem').filter({ hasText: 'OK pool cameras' })
  await expect(row).toContainText('New')
  const number = (await row.innerText()).match(/R-\d+/)![0]

  await page.goto('/')
  await expect(page.getByText(`${number} Okapi HOA`)).toBeVisible()

  await page.goto('/requests')
  await row.getByRole('button', { name: 'Start walk' }).click()
  const walk = page.getByRole('dialog', { name: 'Start walk' })
  await walk.getByLabel('Start').fill('09:00')
  await walk.getByLabel('End').fill('10:30')
  await walk.getByRole('button', { name: 'Book walk' }).click()
  await expect(page).toHaveURL(/\/walks\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('region', { name: 'On the schedule' }).getByLabel('Start')).toHaveValue('09:00')

  await page.goto('/schedule')
  await expect(page.getByRole('link', { name: /Walk: 77 Okapi Way, Mesa/ })).toBeVisible()

  await page.goto('/requests')
  await expect(row).toContainText('Walk scheduled')
  await row.getByRole('button', { name: 'Start estimate' }).click()
  await expect(page).toHaveURL(/\/estimates\/[0-9a-f-]{36}$/)
  const from = page.getByRole('complementary', { name: 'From the request' })
  await expect(from).toContainText(number)
  await expect(from).toContainText('OK gate code 4321')
  await page.goto('/requests')
  await expect(row).toContainText('Estimating')
  await expect(row.getByText('Open estimate')).toBeVisible()
})

test('Ctrl/Cmd+K finds an estimate by number; on a phone the search icon does, with no sideways scroll', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  const search = page.getByRole('dialog')
  const input = search.getByPlaceholder('Number, name or address')
  await expect(async () => {   // retried until the page has hydrated and its shortcut is listening
    await page.keyboard.press('ControlOrMeta+k')
    await expect(input).toBeVisible({ timeout: 1000 })
  }).toPass()
  await input.fill(`E-${ids.number}`)
  await search.getByRole('option', { name: new RegExp(`E-${ids.number} OK Gate cameras`) }).click()
  await expect(page).toHaveURL(new RegExp(`/estimates/${ids.estimate}$`))

  await page.setViewportSize({ width: 375, height: 812 })
  for (const path of ['/', '/requests']) {
    await page.goto(path)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
  const button = page.getByRole('button', { name: 'Search (Ctrl+K)' })
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await button.click()
  await page.getByRole('dialog').getByPlaceholder('Number, name or address').fill('Okapi')
  await page.getByRole('dialog').getByRole('option', { name: 'Okapi HOA quinn@okapi.test' }).click()
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.goto('/requests')
  await page.getByRole('list', { name: 'Requests' }).getByRole('listitem').first().getByRole('button').first().click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await expect(page.getByRole('dialog')).toBeVisible()
})
