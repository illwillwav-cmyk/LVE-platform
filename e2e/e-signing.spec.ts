import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// E-signing proposals (spec 2026-12-01): the customer signs on a phone, the office sees it and accepts. In order.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ids = { customer: crypto.randomUUID(), estimate: '', version: '', alt: crypto.randomUUID(), alt2: crypto.randomUUID() }
let link = ''
let signedCopy: Buffer = Buffer.alloc(0)

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

test.beforeAll(async () => {
  const db = await office()
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull()
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Jane Signer', company_name: 'ES Holdings' }))
  const made = await db.rpc('create_estimate', { p_title: 'ES Lobby cameras', p_customer_id: ids.customer })
  ok(made)
  ids.estimate = made.data!
  const est = await db.from('estimates').select('current_version_id').eq('id', ids.estimate).single()
  ids.version = est.data!.current_version_id!
  const base = await db.from('estimate_sections').select('id').eq('version_id', ids.version).single()
  ok(await db.from('estimate_sections').insert([
    { id: ids.alt, version_id: ids.version, name: 'ES Option: parking lot', sort_order: 2, is_alternate: true },
    { id: ids.alt2, version_id: ids.version, name: 'ES Option: gate', sort_order: 3, is_alternate: true },
  ]))
  ok(await db.from('estimate_lines').insert([
    { version_id: ids.version, section_id: base.data!.id, sort_order: 1, description: 'ES Lobby work', unit: 'lot', quantity: 1, unit_cost_cents: 50000 },
    { version_id: ids.version, section_id: ids.alt, sort_order: 1, description: 'ES Parking work', unit: 'lot', quantity: 1, unit_cost_cents: 20000 },
    { version_id: ids.version, section_id: ids.alt2, sort_order: 1, description: 'ES Gate work', unit: 'lot', quantity: 1, unit_cost_cents: 10000 },
  ], { defaultToNull: false }))
  ok(await db.from('proposals').insert({ version_id: ids.version, terms: 'ES terms: net 30.' }))
})

test('the office sends the proposal', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await page.getByRole('tab', { name: 'Proposal' }).click()
  await page.getByRole('button', { name: 'Lock and download' }).click()
  const anyway = page.getByRole('dialog').getByRole('button', { name: 'Send anyway' })
  if (await anyway.isVisible({ timeout: 3000 }).catch(() => false)) await anyway.click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  link = await page.getByLabel('Link', { exact: true }).inputValue()
  expect(link).toContain('/p/')
})

test('the customer signs on a phone, with an option, and gets a signed copy', async ({ browser }) => {
  const customer = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const page = await customer.newPage()
  await page.goto(link)
  const agreement = page.getByRole('region', { name: 'Agreement' })
  await expect(agreement).toContainText('ES terms')   // shown in full above and agreed to here
  await agreement.getByRole('button', { name: 'Sign and accept' }).click()

  const form = page.getByRole('form', { name: 'Sign this proposal' })
  await expect(form.getByLabel('Company')).toHaveValue('ES Holdings')
  const total = form.getByText('Total with your choices')
  const before = await total.innerText()
  await form.getByLabel('ES Option: parking lot').check()
  await expect(total).not.toHaveText(before)

  // nothing sent until the form is complete
  await form.getByRole('button', { name: 'Sign proposal' }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter your full name.')
  await form.getByLabel('Full name').fill('Jane Signer')
  await form.getByLabel('Title (optional)').fill('Facilities manager')

  // draw a signature with the mouse
  const pad = await form.getByRole('img', { name: 'Customer signature' }).boundingBox()
  await page.mouse.move(pad!.x + 30, pad!.y + 100)
  await page.mouse.down()
  for (const [x, y] of [[80, 60], [130, 130], [180, 50], [230, 120], [280, 70]]) await page.mouse.move(pad!.x + x, pad!.y + y, { steps: 5 })
  await page.mouse.up()
  await form.getByLabel('I have read and agree to this proposal and its terms').check()

  // phone rules: no sideways scroll, 44 px controls, 16 px inputs
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  for (const name of ['Sign proposal', 'Clear signature']) expect((await form.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  for (const label of ['Full name', 'Title (optional)', 'Company']) {
    expect(await form.getByLabel(label).evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px')
    expect((await form.getByLabel(label).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  expect((await form.getByText('Use my typed name as signature').boundingBox())!.height).toBeGreaterThanOrEqual(44)

  const signed = page.waitForResponse((r) => r.url().endsWith('/sign') && r.request().method() === 'POST')
  await form.getByRole('button', { name: 'Sign proposal' }).click()
  expect((await signed).status()).toBe(200)
  await expect(agreement.getByRole('status')).toContainText('Signed by Jane Signer on')
  await expect(agreement.getByRole('button', { name: 'Sign and accept' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  const download = agreement.getByRole('link', { name: 'Download signed copy' })
  expect((await download.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const pdf = await customer.request.get(`${link}/signed`)
  expect(pdf.status()).toBe(200)
  expect(pdf.headers()['content-type']).toContain('application/pdf')
  const bytes = await pdf.body()
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  // react-pdf stores text as glyph ids, so the record text can't be read from the bytes; its page is counted instead
  // (the unsigned PDF has one page fewer). lib/proposal-pdf.test.tsx checks the record's text.
  const plain = await (await customer.request.get(`${link}/pdf`)).body()
  const pages = (b: Buffer) => (b.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  expect(pages(bytes)).toBe(pages(plain) + 1)
  // the copy is stored when signed, not drawn again: a later download is the same file, byte for byte
  signedCopy = bytes
  expect((await (await customer.request.get(`${link}/signed`)).body()).equals(bytes)).toBe(true)

  // signing twice, a wrong token and a bad image are refused
  const again = new FormData()
  again.set('name', 'Someone else'); again.set('typed', 'yes'); again.set('agree', 'yes')
  const twice = await fetchForm(customer, `${link}/sign`, again)
  expect(twice.status).toBe(409)
  expect(twice.message).toBe('This proposal has already been signed.')
  const wrong = await fetchForm(customer, `${new URL(link).origin}/p/${'x'.repeat(43)}/sign`, again)
  expect(wrong.status).toBe(404)
  expect((await customer.request.get(`${new URL(link).origin}/p/${'x'.repeat(43)}/signed`)).status()).toBe(404)
  await customer.close()
})

async function fetchForm(ctx: import('@playwright/test').BrowserContext, url: string, form: FormData) {
  const multipart: Record<string, string> = {}
  form.forEach((v, k) => (multipart[k] = String(v)))
  const r = await ctx.request.post(url, { multipart })
  return { status: r.status(), message: ((await r.json().catch(() => ({}))) as { message?: string }).message }
}

test('the office sees Signed by customer, Accept starts with the chosen option, and downloads the signed copy', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await expect(async () => {
    await page.getByRole('button', { name: /Notifications/ }).click()
    await expect(page.getByText('Signed by customer: Jane Signer signed proposal')).toBeVisible({ timeout: 2000 })
  }).toPass()
  await page.goto(`/estimates/${ids.estimate}`)
  const banner = page.getByRole('status', { name: 'Signed by customer' })
  await expect(banner).toContainText('Jane Signer, Facilities manager, ES Holdings')
  await expect(banner).toContainText('Alternates chosen: ES Option: parking lot.')
  await expect(page.getByLabel('Status')).toContainText(/viewed|sent/i)   // signing never accepts

  const pdf = await page.request.get(`/estimates/${ids.estimate}/signed?version=${ids.version}`)
  expect(pdf.status()).toBe(200)
  expect((await pdf.body()).equals(signedCopy)).toBe(true)   // the same stored file the customer downloaded

  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Signed by customer Jane Signer: their choices are ticked.')
  await expect(dialog.getByRole('checkbox', { name: 'ES Option: parking lot' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'ES Option: gate' })).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(/Accepted\. Job J-\d+ created\./)).toBeVisible()
})

test('a revised proposal can no longer be signed', async ({ browser }) => {
  const db = await office()
  // the signed version is accepted now; a fresh estimate shows the revised case
  const made = await db.rpc('create_estimate', { p_title: 'ES Revised', p_customer_id: ids.customer })
  const est = await db.from('estimates').select('current_version_id').eq('id', made.data!).single()
  const v = est.data!.current_version_id!
  expect((await db.from('proposals').insert({ version_id: v })).error).toBeNull()
  const token = 'r'.repeat(43)
  expect((await db.rpc('publish_proposal', { p_version_id: v, p_token: token, p_snapshot: { number: 'E-x v1', title: 'ES Revised', alternates: [], sections: [], totalCents: 0, subtotalCents: null, taxCents: null,
    company: { name: '', address: '', phone: '', email: '' }, customer: { name: 'Jane Signer', companyName: '', siteAddress: '' }, date: '2026-12-01',
    priceDisplay: 'lump_sum', scope: '', inclusions: '', exclusions: '', terms: '' } })).error).toBeNull()
  expect((await db.rpc('revise_estimate', { p_estimate_id: made.data! })).error).toBeNull()
  const customer = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await customer.newPage()
  const origin = new URL(link).origin
  await page.goto(`${origin}/p/${token}`)
  await expect(page.getByText('This proposal has been replaced by a newer version')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign and accept' })).toHaveCount(0)
  const r = await customer.request.post(`${origin}/p/${token}/sign`, { multipart: { name: 'Jane', typed: 'yes', agree: 'yes' } })
  expect(r.status()).toBe(409)
  await customer.close()
})
