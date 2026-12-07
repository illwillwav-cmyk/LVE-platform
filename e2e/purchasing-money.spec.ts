import { execSync } from 'node:child_process'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const WESCO_CSV = path.join(__dirname, 'fixtures', 'wesco-prices.csv')

async function officeDb() {
  const db = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
  const { error } = await db.auth.signInWithPassword({
    email: process.env.SEED_OFFICE_EMAIL!,
    password: process.env.SEED_OFFICE_PASSWORD!,
  })
  if (error) throw error
  return db
}

test('PO costs, committed rollups, new material, PDF, email, no-estimate job, vendor prices, CSV import and Tech Wall', async ({ page, browser }) => {
  test.setTimeout(300_000)

  const db = await officeDb()

  // Setup: add ADI (with email orders@adi.test) and Wesco in Settings → Vendors
  await page.goto('/login')
  await signIn(page)
  await page.goto('/settings?tab=vendors')
  const tabpanel = page.getByRole('tabpanel')

  await tabpanel.getByLabel('New vendor name').fill('ADI')
  await tabpanel.getByRole('button', { name: 'Add vendor' }).click()
  const adiRow = tabpanel.getByRole('listitem').filter({ has: page.getByLabel('Rename ADI') })
  await expect(adiRow).toBeVisible()
  const adiEmail = adiRow.getByLabel('Email for ADI')
  await adiEmail.fill('orders@adi.test')
  const emailSaved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/suppliers'))
  await adiEmail.blur()
  await emailSaved

  await tabpanel.getByLabel('New vendor name').fill('Wesco')
  await tabpanel.getByRole('button', { name: 'Add vendor' }).click()
  await expect(tabpanel.getByRole('listitem').filter({ has: page.getByLabel('Rename Wesco') })).toBeVisible()

  // Give Dome camera part number DOME-100 and preferred vendor ADI
  await page.goto('/library/items')
  const domeGridRow = page.getByRole('row', { name: /Dome camera/ })
  await domeGridRow.getByRole('button', { name: 'Edit' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Part number').fill('DOME-100')
  await dialog.getByLabel('Preferred vendor').click()
  await page.getByRole('option', { name: 'ADI', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Item saved')).toBeVisible()
  await expect(dialog).toHaveCount(0)

  // Create estimate with 2 Dome cameras and accept into J-1001
  await newEstimate(page, 'Purchasing money job')
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const domeEstRow = page.getByRole('row', { name: /Dome camera/ })
  await expect(domeEstRow.locator('.ag-cell-focus')).toBeVisible()
  // Set quantity to 2 so receiving half is 1
  const qtyCell = domeEstRow.locator('[col-id="quantity"]')
  await qtyCell.dblclick()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await expect(qtyCell).toContainText('2')

  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText('Accepted. Job J-1001 created.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'J-1001', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const jobUrl = page.url()
  const jobId = new URL(jobUrl).pathname.split('/').pop()!

  // Put Dev Tech on the General task for Scenario 7
  await page.goto(`${jobUrl}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()

  // Scenario 1: Cost on POs
  await page.goto(`${jobUrl}?tab=materials`)
  const poSection = page.locator('section[aria-label="Vendor POs & Material Fulfillment"]')
  await poSection.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(poSection).toContainText('ADI')
  await expect(poSection).toContainText('Ordered $379.00 · Committed $0.00 · Received $0.00')
  await expect(poSection.locator('tfoot')).toHaveText(/^Total\s*\$379\.00$/)

  const unitCostInput = poSection.getByLabel('Unit cost for Dome camera')
  await expect(unitCostInput).toHaveValue('$189.50')
  await unitCostInput.fill('10.00')
  const costSaved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('job_purchase_order_item_costs'))
  await unitCostInput.blur()
  await costSaved

  await expect(poSection).toContainText('Ordered $20.00 · Committed $0.00 · Received $0.00')
  await expect(poSection.locator('tfoot')).toHaveText(/^Total\s*\$20\.00$/)
  await expect(poSection.getByRole('row', { name: /Dome camera/ })).toContainText('$20.00')

  // Scenario 3 (partial): before PO # is set, Download PDF & Email vendor (under More) are disabled with "Add a PO number first"
  await poSection.getByRole('button', { name: /^More actions for / }).first().click()
  await expect(page.getByRole('menuitem', { name: 'Add a PO number first' })).toHaveCount(2)
  for (const item of await page.getByRole('menuitem', { name: 'Add a PO number first' }).all()) await expect(item).toBeDisabled()
  await page.keyboard.press('Escape')

  // Scenario 2: Committed
  const poNumInput = poSection.getByLabel('PO #')
  await poNumInput.fill('PO-9001')
  const poPatched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_orders'))
  await poNumInput.blur()
  await poPatched

  await expect(poSection).toContainText('PO Issued')
  await expect(poSection).toContainText('Ordered $20.00 · Committed $20.00 · Received $0.00')

  // Receive half (1 of 2)
  const receivedInput = poSection.getByRole('row', { name: /Dome camera/ }).getByRole('spinbutton')
  await receivedInput.fill('1')
  const recvSaved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_order_items'))
  await receivedInput.blur()
  await recvSaved
  await expect(poSection).toContainText('Ordered $20.00 · Committed $10.00 · Received $10.00')

  // Set status to Received at Shop (At shop) -> Committed $0.00
  const statusPatched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_orders'))
  await poSection.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Arrived at shop' }).click()
  await statusPatched
  await expect(poSection).toContainText('Committed $0.00')

  // Scenario 3: PDF download (200 application/pdf) & supervisor 403
  await poSection.getByRole('button', { name: /^More actions for / }).first().click()
  const downloadLink = page.getByRole('menu').locator('a', { hasText: 'Download PDF' })
  const pdfHref = (await downloadLink.getAttribute('href'))!
  expect(pdfHref).toMatch(/^\/purchasing\/[0-9a-f-]+\/pdf$/)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    downloadLink.click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)

  const pdfRes = await page.request.get(pdfHref)
  expect(pdfRes.status()).toBe(200)
  expect(pdfRes.headers()['content-type']).toContain('application/pdf')
  expect((await pdfRes.body()).subarray(0, 5).toString('utf8')).toBe('%PDF-')

  const supCtx = await browser.newContext()
  const supPage = await supCtx.newPage()
  await supPage.goto('/login')
  await signInSupervisor(supPage)
  const supPdf = await supPage.request.get(pdfHref)
  expect(supPdf.status()).toBe(403)
  await supCtx.close()

  // Scenario 4: Email vendor mailto
  await poSection.getByRole('button', { name: /^More actions for / }).first().click()
  const emailBtn = page.getByRole('menuitem', { name: 'Email vendor' })
  const mailto = (await emailBtn.getAttribute('data-mailto'))!
  expect(mailto.startsWith('mailto:orders%40adi.test?subject=Purchase%20order%20')).toBe(true)
  await page.keyboard.press('Escape')

  // Scenario 2a: Generate POs for new material (change order)
  const { data: cat6 } = await db.from('items').select('id').eq('name', 'Cat6 plenum').single()
  const { error: matErr } = await db.from('job_materials').insert({
    job_id: jobId,
    item_id: cat6!.id,
    description: 'Cat6 plenum',
    unit: 'ft',
    quantity: 100,
    sort_order: 10,
  })
  expect(matErr).toBeNull()

  await poSection.getByRole('button', { name: 'Generate POs for new material' }).click()
  await expect(page.getByText('1 line added').first()).toBeVisible()
  await expect(poSection).toContainText('Cat6 plenum')
  await expect(poSection).toContainText('Waiting for PO')
  await expect(poSection).toContainText('$18.50')
  // New PO without number shows disabled "Add a PO number first" under its More
  const waitingCard = poSection.locator('div.rounded-md.border').filter({ hasText: 'Waiting for PO' }).last()
  await waitingCard.getByRole('button', { name: /^More actions for / }).click()
  await expect(page.getByRole('menuitem', { name: 'Add a PO number first' }).first()).toBeDisabled()
  await page.keyboard.press('Escape')

  // Pressing again says "Nothing new to order"
  await poSection.getByRole('button', { name: 'Generate POs for new material' }).click()
  await expect(page.getByText('Nothing new to order').first()).toBeVisible()

  // Scenario 4b (handoff): Job made with New job (no estimate) — Generate POs shows "Nothing new to order",
  // and a PO on it opens cleanly on Purchasing and renders a PDF.
  const { data: prop } = await db.from('properties').select('id, customer_id').limit(1).single()
  await page.goto(`/sites/${prop!.id}`)
  await page.getByRole('button', { name: 'New job', exact: true }).click()
  await dialog.getByLabel('Title').fill('No-estimate PO job')
  await dialog.getByRole('button', { name: 'Create job' }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const noEstJobId = new URL(page.url()).pathname.split('/').pop()!
  await expect(page.getByText('No estimate', { exact: true }).first()).toBeVisible()

  await page.goto(`/jobs/${noEstJobId}?tab=materials`)
  await poSection.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(page.getByText('Nothing new to order').first()).toBeVisible()

  // Add a material line and generate a PO on the no-estimate job
  const { data: domeItem } = await db.from('items').select('id').eq('name', 'Dome camera').single()
  expect((await db.from('job_materials').insert({
    job_id: noEstJobId,
    item_id: domeItem!.id,
    description: 'Dome camera',
    unit: 'ea',
    quantity: 1,
    sort_order: 1,
  })).error).toBeNull()

  await poSection.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(poSection).toContainText('ADI')
  const noEstPoInput = poSection.getByLabel('PO #')
  await noEstPoInput.fill('PO-NOEST-1')
  const noEstPatch = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('job_purchase_orders'))
  await noEstPoInput.blur()
  await noEstPatch

  await poSection.getByRole('button', { name: /^More actions for / }).first().click()
  const noEstPdfHref = (await page.getByRole('menu').locator('a', { hasText: 'Download PDF' }).getAttribute('href'))!
  await page.keyboard.press('Escape')
  const noEstPdf = await page.request.get(noEstPdfHref)
  expect(noEstPdf.status()).toBe(200)
  expect(noEstPdf.headers()['content-type']).toContain('application/pdf')

  // Purchasing queue opens cleanly for both jobs (including the no-estimate job) and shows Total
  await page.goto('/purchasing')
  await expect(page.getByRole('table').getByText('PO-NOEST-1')).toBeVisible()
  await expect(page.getByRole('table').getByText('PO-9001')).toBeVisible()

  // Scenario 5: Vendor prices on item form (ADI $135, Wesco $129, prefer ADI -> $135, prefer Wesco -> $129, edit cost $120 -> Wesco $120)
  await page.goto('/library/items')
  await page.getByRole('row', { name: /Dome camera/ }).getByRole('button', { name: 'Edit' }).click()

  // Add ADI $135
  await dialog.getByRole('button', { name: 'Add vendor price' }).click()
  await dialog.getByText('No vendor').last().click()
  await page.getByRole('option', { name: 'ADI', exact: true }).click()
  await dialog.getByLabel('New vendor price cost').fill('135')
  await dialog.getByRole('button', { name: 'Add price' }).click()

  // Add Wesco $129
  await dialog.getByRole('button', { name: 'Add vendor price' }).click()
  await dialog.getByText('No vendor').last().click()
  await page.getByRole('option', { name: 'Wesco', exact: true }).click()
  await dialog.getByLabel('New vendor price cost').fill('129')
  await dialog.getByRole('button', { name: 'Add price' }).click()

  // Prefer ADI and Save -> item cost $135.00
  await dialog.getByLabel('Preferred ADI').check()
  await expect(dialog.getByLabel('Unit cost')).toHaveValue('$135.00')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Item saved').first()).toBeVisible()
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('[col-id="unit_cost_cents"]')).toHaveText('$135.00')

  // Prefer Wesco and Save -> item cost $129.00
  await page.getByRole('row', { name: /Dome camera/ }).getByRole('button', { name: 'Edit' }).click()
  await dialog.getByLabel('Preferred Wesco').check()
  await expect(dialog.getByLabel('Unit cost')).toHaveValue('$129.00')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Item saved').first()).toBeVisible()
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('[col-id="unit_cost_cents"]')).toHaveText('$129.00')

  // Edit Unit cost to $120 and Save -> Wesco row shows $120.00
  await page.getByRole('row', { name: /Dome camera/ }).getByRole('button', { name: 'Edit' }).click()
  await dialog.getByLabel('Unit cost').fill('120')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Item saved').first()).toBeVisible()

  await page.getByRole('row', { name: /Dome camera/ }).getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Cost for Wesco')).toHaveValue('$120.00')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // Scenario 6: Import CSV price file for Wesco
  await page.goto('/settings?tab=vendors')
  const wescoRow = page.getByRole('tabpanel').getByRole('listitem').filter({ has: page.getByLabel('Rename Wesco') })
  await wescoRow.getByRole('button', { name: 'Import prices' }).click()
  await dialog.getByLabel('Price file (CSV)').setInputFiles(WESCO_CSV)
  await expect(dialog.getByRole('button', { name: 'Apply 1 price change and 1 MSRP', exact: true })).toBeVisible()
  await expect(dialog).toContainText('1 not in the catalogue')
  await expect(dialog).toContainText('1 bad row')
  await dialog.getByRole('button', { name: 'Apply 1 price change' }).click()
  await expect(dialog).toHaveCount(0)

  // Verify Dome camera Wesco price updated to $115.00
  await page.goto('/library/items')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('[col-id="unit_cost_cents"]')).toHaveText('$115.00')
  await page.getByRole('row', { name: /Dome camera/ }).getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Cost for Wesco')).toHaveValue('$115.00')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // Scenario 7: Tech Wall in the browser (no '$' anywhere on /my or J-1001 materials)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.waitForLoadState('networkidle')
  expect(await tech.locator('body').innerText()).not.toContain('$')

  await tech.goto(`/my/jobs/${jobId}`)
  await tech.waitForLoadState('networkidle')
  expect(await tech.locator('body').innerText()).not.toContain('$')
  const infoBtn = tech.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: /^Info/ })
  if (await infoBtn.isVisible()) {
    await infoBtn.click()
    await tech.waitForLoadState('networkidle')
    expect(await tech.locator('body').innerText()).not.toContain('$')
  }
  await phone.close()
})
