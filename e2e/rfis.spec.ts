import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// RFIs (spec 2026-12-04): the office writes one on an estimate and locks it, the customer answers at /r/<token>,
// the office sees Answered and a bell notice. In order.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ids = { customer: crypto.randomUUID(), estimate: '', rfi: '' }
let link = ''
// The upgrade's RFI is on its own customer, so copy-from-last responsibility starts empty.
const up = { customer: crypto.randomUUID(), estimate: '', rfi: '', link: '', template: `Tango lobby ${crypto.randomUUID().slice(0, 8)}` }
const MOUNT = 'Please confirm the mounting height for the devices.'

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

test.beforeAll(async () => {
  const db = await office()
  expect((await db.from('customers').insert({ id: ids.customer, name: 'Rita Fields', company_name: 'RF Holdings' })).error).toBeNull()
  const made = await db.rpc('create_estimate', { p_title: 'RF Lobby cameras', p_customer_id: ids.customer })
  expect(made.error).toBeNull()
  ids.estimate = made.data!
  expect((await db.from('customers').insert({ id: up.customer, name: 'Tom Vance', company_name: 'Tango Valley Partners' })).error).toBeNull()
  const made2 = await db.rpc('create_estimate', { p_title: 'TV Lobby access', p_customer_id: up.customer })
  expect(made2.error).toBeNull()
  up.estimate = made2.data!
})

test('the office writes an RFI and locks it', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await page.getByRole('tab', { name: 'RFIs' }).click()
  await page.getByRole('region', { name: 'RFIs' }).getByRole('button', { name: 'New RFI', exact: true }).click()
  await expect(page).toHaveURL(/\/rfis\/[0-9a-f-]{36}$/)
  ids.rfi = page.url().split('/').pop()!

  // text saves when the field is left, so every field is left with Tab
  const fill = async (label: string, value: string) => {
    await page.getByLabel(label, { exact: true }).fill(value)
    await page.getByLabel(label, { exact: true }).press('Tab')
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(value)
  }
  await fill('Subject', 'Camera mounting heights')
  await page.getByRole('button', { name: 'Add section' }).click()
  const section = page.getByRole('region', { name: 'Section A' })
  await fill('Section title', 'Lobby')
  await section.getByRole('button', { name: 'Add question' }).click()
  await page.getByRole('option', { name: 'Blank question' }).click()
  await fill('Q1 question', 'Which mount do you want?')
  await fill('Q1 choice 1', 'Wall')
  await fill('Q1 choice 2', 'Ceiling')
  await fill('Q1 choice 3', 'Pendant')
  await section.getByRole('button', { name: 'Add question' }).click()
  await page.getByRole('option', { name: 'Blank question' }).click()
  await fill('Q2 question', 'Any areas to avoid?')
  await page.getByLabel('Q2 answer type').selectOption('text')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Lock and download' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Code')).toHaveValue('RH')   // suggested from RF Holdings
  await dialog.getByRole('button', { name: 'Save and lock' }).click()
  expect((await download).suggestedFilename()).toMatch(/^ALV-RFI-[A-Z0-9]+-001 .*\.pdf$/)

  await expect(page.getByRole('region', { name: 'RFI link' })).toContainText('Status Sent')
  link = await page.getByLabel('Link', { exact: true }).inputValue()
  expect(link).toContain('/r/')
})

test('the customer answers without logging in', async ({ browser }) => {
  const customer = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await customer.newPage()
  await page.goto(link)
  const form = page.getByRole('form', { name: 'Answer this RFI' })
  const q1 = form.getByRole('group', { name: /Which mount do you want\?/ })
  await q1.getByLabel('Ceiling').check()
  await q1.getByRole('textbox').fill('Ceiling in the lobby, 10 ft.')
  await form.getByLabel('Your name').fill('Rita Fields')
  await form.getByLabel('Your email').fill('rita@example.com')
  // Q2 is left empty, so the page asks first
  page.once('dialog', (d) => d.accept())
  await form.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByRole('status')).toContainText('Thank you. ALV has your answers.')
  await customer.close()
})

test('the office sees Answered, the answer and the bell notice', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await expect(async () => {
    await page.getByRole('button', { name: /Notifications/ }).click()
    await expect(page.getByText(/RFI answered: ALV-RFI-[A-Z0-9]+-001 answered by Rita Fields/)).toBeVisible({ timeout: 2000 })
  }).toPass()
  await page.goto(`/rfis/${ids.rfi}`)
  await expect(page.getByRole('region', { name: 'RFI link' })).toContainText('Status Answered')
  await expect(page.getByText('Answered by Rita Fields (rita@example.com)')).toBeVisible()
  await expect(page.getByText('Ceiling in the lobby, 10 ft.')).toBeVisible()
})

test('the office builds an RFI from a Common question, a preset and a date, with ordered lines', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${up.estimate}`)
  await page.getByRole('tab', { name: 'RFIs' }).click()
  await page.getByRole('region', { name: 'RFIs' }).getByRole('button', { name: 'New RFI', exact: true }).click()
  await expect(page).toHaveURL(/\/rfis\/[0-9a-f-]{36}$/)
  up.rfi = page.url().split('/').pop()!

  const fill = async (label: string, value: string) => {
    await page.getByLabel(label, { exact: true }).fill(value)
    await page.getByLabel(label, { exact: true }).press('Tab')
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(value)
  }
  await fill('Subject', 'Lobby access details')

  // two different Common lines, then Line 1 moves down; the order holds after a reload
  const lines = page.getByRole('group', { name: 'Division of responsibility' })
  for (const line of ['GC: conduit, core drilling and patching.', 'ALV: cabling, device install, programming and testing.']) {
    await lines.getByRole('button', { name: 'Add a line' }).click()
    await page.getByRole('option', { name: line }).first().click()
  }
  await expect(page.getByLabel('Line 1 who')).toHaveValue('GC')
  await expect(page.getByLabel('Line 2 who')).toHaveValue('ALV')
  await page.getByRole('button', { name: 'Move line 1 down' }).click()
  await expect(page.getByLabel('Line 1 who')).toHaveValue('ALV')
  await expect(page.getByLabel('Line 2 who')).toHaveValue('GC')
  await expect(page.getByRole('main').getByText('All changes saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Line 1 who')).toHaveValue('ALV')
  await expect(page.getByLabel('Line 1 what')).toHaveValue('cabling, device install, programming and testing.')
  await expect(page.getByLabel('Line 2 who')).toHaveValue('GC')

  await page.getByRole('button', { name: 'Add section' }).click()
  const section = page.getByRole('region', { name: 'Section A' })
  await fill('Section title', 'Lobby')
  // Q1: Common number question with its unit
  await section.getByRole('button', { name: 'Add question' }).click()
  await page.getByRole('option', { name: MOUNT }).first().click()
  await expect(page.getByLabel('Q1 question')).toHaveValue(MOUNT)
  await expect(page.getByLabel('Q1 answer type')).toHaveValue('number')
  await expect(page.getByLabel('Q1 unit')).toHaveValue('in.')
  // Q2: blank question with the Yes / No preset, which makes it Tick one
  await section.getByRole('button', { name: 'Add question' }).click()
  await page.getByRole('option', { name: 'Blank question' }).click()
  await fill('Q2 question', 'Is the lobby open on weekends?')
  await page.getByRole('button', { name: 'Q2 presets' }).click()
  await page.getByRole('menuitem', { name: 'Yes / No / Need to discuss' }).click()
  await expect(page.getByLabel('Q2 answer type')).toHaveValue('one')
  await expect(page.getByLabel('Q2 choice 2')).toHaveValue('No')
  // Q3: blank question made a Date
  await section.getByRole('button', { name: 'Add question' }).click()
  await page.getByRole('option', { name: 'Blank question' }).click()
  await fill('Q3 question', 'When can we start?')
  await page.getByLabel('Q3 answer type').selectOption('date')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Lock and download' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save and lock' }).click()
  expect((await download).suggestedFilename()).toMatch(/^ALV-RFI-[A-Z0-9]+-001 .*\.pdf$/)
  await expect(page.getByRole('region', { name: 'RFI link' })).toContainText('Status Sent')
  up.link = await page.getByLabel('Link', { exact: true }).inputValue()
})

test('the customer picks one, types a number and a date', async ({ browser }) => {
  const customer = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await customer.newPage()
  await page.goto(up.link)
  const form = page.getByRole('form', { name: 'Answer this RFI' })
  await form.getByRole('group', { name: /mounting height/ }).getByLabel(/^Number/).fill('.5')
  const q2 = form.getByRole('group', { name: /open on weekends/ })
  await q2.getByLabel('No', { exact: true }).check()
  await expect(q2.getByLabel('Yes', { exact: true })).not.toBeChecked()
  await form.getByRole('group', { name: /When can we start/ }).getByLabel(/^Date/).fill('2026-12-12')
  await form.getByLabel('Your name').fill('Tom Vance')
  await form.getByLabel('Your email').fill('tom@example.com')
  await form.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByRole('status')).toContainText('Thank you. ALV has your answers.')
  // stored normalised
  await expect(page.getByText('0.5 in.', { exact: true })).toBeVisible()
  await expect(page.getByText('Date: December 12, 2026')).toBeVisible()
  await customer.close()
})

test('the office sees the number, the date and the answered PDF', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/rfis/${up.rfi}`)
  await expect(page.getByRole('region', { name: 'RFI link' })).toContainText('Status Answered')
  const section = page.getByRole('region', { name: 'Section A' })
  await expect(section).toContainText('Answer: 0.5 in.')
  await expect(section).toContainText('Answer: December 12, 2026')
  await expect(page.getByLabel('Q2 answer type')).toHaveValue('one')
  await expect(page.getByLabel('Q2 choice 2')).toHaveValue('No')
  await expect(page.getByRole('region', { name: 'Section A' }).locator('div.flex.items-center.gap-2', { has: page.getByLabel('Q2 choice 2') })).toContainText('☑')
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download PDF' }).click()
  expect((await download).suggestedFilename()).toMatch(/^ALV-RFI-[A-Z0-9]+-001 .*\.pdf$/)
})

test('Save as template, then New RFI from it has the same questions', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/rfis/${up.rfi}`)
  await page.getByRole('region', { name: 'RFI link' }).getByRole('button', { name: 'Save as template' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Template name').fill(up.template)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.goto(`/estimates/${up.estimate}`)
  await page.getByRole('tab', { name: 'RFIs' }).click()
  await page.getByRole('button', { name: 'New RFI from a template' }).click()
  await page.getByRole('menuitem', { name: up.template }).click()
  await expect(page).not.toHaveURL(new RegExp(up.rfi))
  await expect(page).toHaveURL(/\/rfis\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { name: 'Draft RFI' })).toBeVisible()
  await expect(page.getByLabel('Q1 question')).toHaveValue(MOUNT)
  await expect(page.getByLabel('Q1 answer type')).toHaveValue('number')
  await expect(page.getByLabel('Q1 unit')).toHaveValue('in.')
  await expect(page.getByLabel('Q2 question')).toHaveValue('Is the lobby open on weekends?')
  await expect(page.getByLabel('Q2 answer type')).toHaveValue('one')
  await expect(page.getByLabel('Q2 choice 1')).toHaveValue('Yes')
  await expect(page.getByLabel('Q3 question')).toHaveValue('When can we start?')
  await expect(page.getByLabel('Q3 answer type')).toHaveValue('date')
  await expect(page.getByLabel('Line 1 who')).toHaveValue('ALV')
  await expect(page.getByLabel('Line 2 who')).toHaveValue('GC')
})

test('deleting an estimate that has RFIs says to delete its RFIs first', async ({ page }) => {
  // Only templates can be deleted, so a template is given an RFI directly (the RFIs tab is not on templates).
  const db = await office()
  const made = await db.rpc('create_estimate', { p_title: 'RF Template', p_customer_id: ids.customer, p_is_template: true })
  expect(made.error).toBeNull()
  expect((await db.from('rfis').insert({ estimate_id: made.data!, customer_id: ids.customer })).error).toBeNull()

  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${made.data}`)
  await page.getByRole('button', { name: 'More' }).click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('menuitem', { name: 'Delete template' }).click()
  await expect(page.getByText('This estimate has RFIs. Delete its RFIs first.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/estimates/${made.data}`))
})
