import { expect, test } from '@playwright/test'
import { expectCellLocked, newEstimate, signIn } from './helpers'

test("office prices an estimate, sends it, and the customer's view is tracked", async ({ page, request, browser }) => {
  // 1. Sign in (a failed invite or reset link lands here with ?error=invite and says so)
  await page.goto('/login?error=invite')
  await expect(page.getByText(/That link has expired or was already used/)).toBeVisible()
  await signIn(page)
  await page.evaluate(() => ((window as unknown as { __noReload?: boolean }).__noReload = true))

  // 2. New estimate for a fixture customer (the fake Jobber sync runs when the picker opens)
  await newEstimate(page, 'Smoke')
  await expect(page.locator('header').getByText('E-1001', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Version').locator('option:checked')).toContainText('v1')

  // 3. Add 12 domes
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  const row = page.getByRole('row', { name: /Dome camera/ })
  // Focus moves to the new line's Qty cell once the row is drawn; typing sooner would go to the add-line box.
  await expect(row.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect(row.getByRole('gridcell', { name: '$4,588.32' })).toBeVisible()
  const totals = page.getByLabel('Estimate totals')
  await expect(totals).toContainText('Total $4,856.60')

  // 4. Change the quantity to 10 with the keyboard only
  // With one row, Enter leaves focus on the Qty cell (it would move down if there were a row below).
  await expect(row.locator('.ag-cell-focus')).toHaveAttribute('col-id', 'quantity')
  await page.keyboard.type('10')
  await page.keyboard.press('Enter')
  await expect(row.getByRole('gridcell', { name: '$3,823.60' })).toBeVisible()
  await expect(totals).toContainText('Total $4,047.16')
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true)

  // 5. Send the proposal
  await page.getByRole('tab', { name: 'Proposal' }).click()
  await page.getByText('By section').click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Lock and download' }).click()
  expect((await download).suggestedFilename()).toMatch(/^Proposal .*\.pdf$/)
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  const link = await page.getByLabel('Link', { exact: true }).inputValue()
  expect(link).toContain('/p/')
  const estimateUrl = page.url()

  // 6. A scanner or link preview: plain GETs, no JavaScript. The estimate must stay Sent.
  expect((await request.get(link)).status()).toBe(200)
  expect((await request.get(`${link}/pdf`)).status()).toBe(200)
  await page.goto('/estimates')
  const pipelineRow = page.getByRole('row', { name: /E-1001/ })
  await expect(pipelineRow).toContainText(/sent/i)

  // 7. The customer: a fresh context with no session
  const customer = await browser.newContext()
  const view = await customer.newPage()
  // Wait for the view write itself, so closing the context cannot cut it off.
  const viewWrite = view.waitForResponse((r) => r.url().endsWith('/viewed') && r.request().method() === 'POST')
  await view.goto(link)
  expect((await viewWrite).status()).toBe(204)
  // The proposal's tax line is off by default (owner, Dec 1), so the customer sees the pre-tax total
  await expect(view.getByText('$3,823.60').first()).toBeVisible()
  await expect(view.getByText('$4,047.16')).toHaveCount(0)
  await expect(view.getByText('Total', { exact: false }).first()).toBeVisible()
  const html = await view.content()
  expect(html).not.toContain('189.50')
  expect(html).not.toContain('1,895.00')
  expect(await view.innerText('body')).not.toMatch(/margin|markup/i)
  const pdf = await customer.request.get(`${link}/pdf`)
  expect(pdf.headers()['content-type']).toContain('application/pdf')
  await customer.close()

  // 8. Back in the office: now Viewed (the view is recorded by a POST after the page loads)
  await expect(async () => {
    await page.goto('/estimates')
    await expect(pipelineRow).toContainText(/viewed/i, { timeout: 2000 })
  }).toPass()
  await expect(page.getByTestId('tile-Open value')).toHaveText('$3,823.60')

  // 9. Locked until revised
  await page.goto(estimateUrl)
  await expect(page.getByRole('gridcell', { name: '$3,823.60' })).toBeVisible()
  await page.getByRole('tab', { name: 'Lines' }).click()
  const qty = page.getByRole('row', { name: /Dome camera/ }).getByRole('gridcell', { name: '10', exact: true })
  await expectCellLocked(page, qty)
  await page.getByRole('button', { name: 'Revise' }).click()
  await expect(page.getByLabel('Version').locator('option:checked')).toContainText('v2')
  await page.getByRole('row', { name: /Dome camera/ }).getByRole('gridcell', { name: '10', exact: true }).dblclick()
  await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('11')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).getByRole('gridcell', { name: '11', exact: true })).toBeVisible()

  // A blank one-off line on the new draft: named in place, then saved to the catalog, which links it.
  await page.getByRole('button', { name: 'Add blank line' }).click()
  await expect(page.locator('.ag-cell-focus[col-id="description"]')).toBeVisible()
  await page.keyboard.type('Smoke bracket')
  await page.keyboard.press('Enter')
  const oneOff = page.getByRole('row', { name: /Smoke bracket/ })
  await oneOff.getByRole('button', { name: 'Add to catalog' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(oneOff.getByRole('button', { name: 'Catalog item' })).toBeVisible()
  // A difficulty the database would refuse is turned away in the cell, with the allowed range.
  const difficulty = oneOff.locator('[col-id="labour_difficulty"]')
  await difficulty.dblclick()
  await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('25')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Labor difficulty must be a number above 0, up to 5/)).toBeVisible()
  await expect(difficulty).toHaveText('1')
  await expect(page.getByText(/Couldn't save/)).toHaveCount(0)
  // The same for a waste outside 0 to 100%.
  const waste = oneOff.locator('[col-id="waste_bp"]')
  await waste.dblclick()
  await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('250')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Waste must be a percentage from 0 to 100')).toBeVisible()
  await expect(waste).toHaveText('0.00%')
  await expect(page.getByText(/Couldn't save/)).toHaveCount(0)
  // A new unit cost on the line: its catalog item shows the line's value and takes it when typed in.
  await oneOff.locator('[col-id="unit_cost_cents"]').dblclick()
  await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('12.50')
  await page.keyboard.press('Enter')
  await oneOff.getByRole('button', { name: 'Catalog item' }).click()
  await expect(page.getByRole('dialog')).toContainText('This line: $12.50')
  await page.getByRole('dialog').getByLabel('Unit cost').fill('12.50')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Catalog item saved')).toBeVisible()
  await page.getByRole('button', { name: 'Add line', exact: true }).click()
  await expect(page.getByPlaceholder(/Add item, assembly/)).toBeFocused()
  await page.keyboard.type('smoke br')
  // The result row shows the catalog item's unit cost after its name.
  await expect(page.getByRole('option', { name: /^Smoke bracket/ })).toContainText('$12.50')
  await page.keyboard.press('Escape')

  // 10. The BOM waits for acceptance, then downloads for the accepted version.
  const bomUrl = `${new URL(estimateUrl).pathname}/bom`
  await expect(page.getByRole('button', { name: 'Export BOM' })).toBeDisabled()
  expect((await page.request.get(bomUrl)).status()).toBe(409)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByLabel('Status')).toContainText(/accepted/i)
  await expect(page.locator('a', { hasText: 'Export BOM' })).toHaveAttribute('href', bomUrl)
  const bom = await page.request.get(bomUrl)
  expect(bom.status()).toBe(200)
  expect(bom.headers()['content-disposition']).toBe('attachment; filename="E-1001-v2-BOM.xlsx"')
  expect((await bom.body()).subarray(0, 2).toString()).toBe('PK')
})
