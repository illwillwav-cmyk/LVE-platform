import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { newEstimate, signIn } from './helpers'
import { officeClient } from './takeoff-helpers'

// The smoke test expects to create estimate E-1001, so the estimate made here is wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

test('a line adds itself to the catalog, changes its catalog item, and a locked version changes only the catalog', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Catalog popup')
  const estimateUrl = page.url()
  const dialog = page.getByRole('dialog')
  const rows = page.getByRole('row').filter({ has: page.getByRole('gridcell') })
  const addBlankLine = async (name: string) => {
    await page.getByRole('button', { name: 'Add blank line' }).click()
    await expect(page.locator('.ag-cell-focus[col-id="description"]')).toBeVisible()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
  }

  // (a) A one-off line becomes a catalog item and is linked to it. The type picked here is confirmed.
  await addBlankLine('Catalog popup test lens')
  const row = page.getByRole('row', { name: /Catalog popup test lens/ })
  await row.getByRole('button', { name: 'Add to catalog' }).click()
  await expect(dialog.getByRole('heading', { name: 'Add “Catalog popup test lens” to the catalog' })).toBeVisible()
  await dialog.getByLabel('Manufacturer').fill('Axis')
  await dialog.getByLabel('Part number').fill('CP-TEST-1')
  await dialog.getByLabel('Unit cost').fill('12.50')
  await dialog.getByLabel('Device type').selectOption({ label: 'Camera' })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Added to the catalog').first()).toBeVisible()
  await expect(row.getByRole('button', { name: 'Catalog item' })).toBeVisible()
  // A second one-off line, added to the catalog only once the version is locked, in (c).
  await addBlankLine('Catalog popup locked lens')
  await page.goto('/library/items')
  await page.getByLabel('Search items').fill('CP-TEST-1')
  await expect(page.getByRole('gridcell', { name: 'CP-TEST-1' })).toBeVisible()
  await page.getByRole('button', { name: 'Unconfirmed' }).click()
  await expect(rows).toHaveCount(0)

  // (b) The catalog item's new unit cost goes onto the line too, with the tick left on.
  await page.goto(estimateUrl)
  await row.getByRole('button', { name: 'Catalog item' }).click()
  await expect(dialog.getByRole('heading', { name: 'Catalog item “Catalog popup test lens”' })).toBeVisible()
  await expect(dialog).toContainText('Other estimates are not repriced. Lines added from now on use these values.')
  await dialog.getByLabel('Unit cost').fill('15')
  await expect(dialog.getByLabel('Also use these values on this line')).toBeChecked()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Catalog item saved').first()).toBeVisible()
  await expect(row.locator('[col-id="unit_cost_cents"]')).toHaveText('$15.00')

  // (b2) With the popup open, someone else changes the item's manufacturer. Saving here sends only what changed here, and
  // with the tick off the line keeps its cost.
  await row.getByRole('button', { name: 'Catalog item' }).click()
  await expect(dialog.getByLabel('Manufacturer')).toHaveValue('Axis')
  const other = await page.context().newPage()
  await other.goto('/library/items')
  await other.getByLabel('Search items').fill('CP-TEST-1')
  await other.getByRole('row', { name: /Catalog popup test lens/ }).getByRole('button', { name: 'Edit' }).click()
  await other.getByRole('dialog').getByLabel('Manufacturer').fill('Axis Communications')
  await other.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(other.getByText('Item saved')).toBeVisible()
  // Coming back to the tab reloads the items under the open popup.
  const refetched = page.waitForResponse((r) => r.url().includes('/rest/v1/items') && r.request().method() === 'GET')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refetched
  await dialog.getByLabel('Part number').fill('CP-TEST-2')
  await dialog.getByLabel('Unit cost').fill('18')
  await dialog.getByLabel('Also use these values on this line').uncheck()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Catalog item saved').first()).toBeVisible()
  await expect(row.locator('[col-id="unit_cost_cents"]')).toHaveText('$15.00')
  await other.reload()
  await other.getByLabel('Search items').fill('CP-TEST-2')
  const otherRow = other.getByRole('row', { name: /Catalog popup test lens/ })
  await expect(otherRow.locator('[col-id="manufacturer"]')).toHaveText('Axis Communications')
  await expect(otherRow.locator('[col-id="unit_cost_cents"]')).toHaveText('$18.00')
  await other.close()

  // (b3) "Use this line's values" brings the line's cost back into the form.
  await row.getByRole('button', { name: 'Catalog item' }).click()
  await expect(dialog).toContainText('This line: $15.00')
  await expect(dialog.getByLabel('Unit cost')).toHaveValue('$18.00')
  await dialog.getByRole('button', { name: 'Use this line’s values' }).click()
  await expect(dialog.getByLabel('Unit cost')).toHaveValue('$15.00')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Catalog item saved').first()).toBeVisible()

  // (c) Accepted, the version is locked: the catalog can change, the line cannot, and no line edit is even sent.
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByLabel('Status')).toContainText(/accepted/i)
  let lineEdits = 0
  page.on('request', (r) => {
    if (r.url().includes('/rest/v1/estimate_lines') && r.method() !== 'GET') lineEdits++
  })
  await row.getByRole('button', { name: 'Catalog item' }).click()
  await expect(dialog).toContainText('This version is locked, so the line stays as it is.')
  await expect(dialog.getByLabel('Also use these values on this line')).toHaveCount(0)
  // Made inactive so other specs' item searches do not find it; the locked line keeps its cost.
  await dialog.getByLabel('Active').uncheck()
  await dialog.getByLabel('Unit cost').fill('20')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Catalog item saved').first()).toBeVisible()
  await expect(row.locator('[col-id="unit_cost_cents"]')).toHaveText('$15.00')

  // A one-off line on the locked version: the item is added, the line is not linked, and opening it again edits that item.
  const locked = page.getByRole('row', { name: /Catalog popup locked lens/ })
  await locked.getByRole('button', { name: 'Add to catalog' }).click()
  await expect(dialog).toContainText('This version is locked, so the line stays as it is.')
  await dialog.getByLabel('Active').uncheck()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Added to the catalog').first()).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(locked.getByRole('button', { name: 'Add to catalog' })).toBeVisible()
  await locked.getByRole('button', { name: 'Add to catalog' }).click()
  await expect(dialog.getByRole('heading', { name: 'Catalog item “Catalog popup locked lens”' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText(/Couldn't save|Could not/)).toHaveCount(0)
  expect(lineEdits).toBe(0)
  await page.goto('/library/items')
  await page.getByLabel('Search items').fill('Catalog popup locked lens')
  await expect(rows).toHaveCount(1)
})

test('labor per unit can be typed in minutes and shows as minutes, while the line total stays in hours', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Labor minutes')
  await page.getByRole('button', { name: 'Add blank line' }).click()
  await expect(page.locator('.ag-cell-focus[col-id="description"]')).toBeVisible()
  await page.keyboard.type('Labor minutes test patch')
  await page.keyboard.press('Enter')
  const row = page.getByRole('row', { name: /Labor minutes test patch/ })
  const type = async (col: string, value: string) => {
    await row.locator(`[col-id="${col}"]`).dblclick()
    await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
  }
  await type('quantity', '3')
  await type('labour_hours_per_unit', '10m')
  await expect(row.locator('[col-id="labour_hours_per_unit"]')).toHaveText('10 min')
  await expect(row.locator('[col-id="line_hours"]')).toHaveText(String(Number((3 * 0.1667).toFixed(4))))
  // An entry that is neither hours nor minutes is refused with the reason, and the line keeps its value.
  await type('labour_hours_per_unit', 'abc')
  await expect(page.getByText('Labor per unit must be 0 or more, in hours like 1.5 or minutes like 15m, not “abc”')).toBeVisible()
  await expect(row.locator('[col-id="labour_hours_per_unit"]')).toHaveText('10 min')
})

test('the add-line search filters by vendor and sorts by lowest cost', async ({ page }) => {
  const db = await officeClient()
  const vendor = async (name: string) => {
    const { data, error } = await db.from('suppliers').insert({ name }).select().single()
    if (error) throw error
    return data.id
  }
  const [a, b] = [await vendor('Filter Vendor Acme'), await vendor('Filter Vendor Bolt')]
  const { error } = await db.from('items').insert([
    { name: 'Filter test dome', manufacturer: 'Axis', part_number: 'FT-A', supplier_id: a, unit_cost_cents: 10000 },
    { name: 'Filter test dome', manufacturer: 'Axis', part_number: 'FT-B', supplier_id: b, unit_cost_cents: 9000 },
  ])
  if (error) throw error
  const kit = await db.from('assemblies').insert({ name: 'Filter kit assembly' })
  if (kit.error) throw kit.error

  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Add-line filters')
  // Assemblies match on every typed word, and drop out while a vendor filter is set.
  await page.getByPlaceholder('Add item, assembly or a free-text line…').fill('kit filter')
  const kitOption = page.getByRole('option', { name: 'Filter kit assembly' })
  await expect(kitOption).toBeVisible()
  await page.getByLabel('Vendor', { exact: true }).selectOption({ label: 'Filter Vendor Acme' })
  await expect(kitOption).toHaveCount(0)
  await page.getByLabel('Vendor', { exact: true }).selectOption({ label: 'All' })

  await page.getByPlaceholder('Add item, assembly or a free-text line…').fill('filter test dome')
  const options = page.getByRole('option', { name: /Filter test dome/ })
  await expect(options).toHaveCount(2)
  // Each row tells the two apart: manufacturer · part number, vendor and unit cost.
  await expect(options.filter({ hasText: 'Axis · FT-A' })).toContainText('Filter Vendor Acme')
  await expect(options.filter({ hasText: 'Axis · FT-A' })).toContainText('$100.00')

  // Sorted by vendor, Acme comes first; lowest cost with no filter puts the $90 one first.
  const sort = page.getByLabel('Sort', { exact: true })
  await sort.selectOption({ label: 'Vendor' })
  await expect(options.first()).toContainText('Filter Vendor Acme')
  await sort.selectOption({ label: 'Lowest cost' })
  await expect(options.first()).toContainText('$90.00')
  await expect(options.first()).toContainText('Filter Vendor Bolt')

  // Vendor Bolt shows only the $90 one.
  await page.getByLabel('Vendor', { exact: true }).selectOption({ label: 'Filter Vendor Bolt' })
  await expect(options).toHaveCount(1)
  await expect(options).toContainText('$90.00')
  // The pick holds when the estimate switches to another view and back.
  await page.getByRole('tab', { name: 'Summary' }).click()
  await page.getByRole('tab', { name: 'Lines' }).click()
  await expect(page.getByLabel('Vendor', { exact: true })).toHaveValue(b)

  // The vendor name alone finds its items, and Enter adds the first match.
  await page.getByLabel('Vendor', { exact: true }).selectOption({ label: 'All' })
  await page.getByPlaceholder('Add item, assembly or a free-text line…').fill('acme')
  await expect(options).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Filter test dome/ }).locator('[col-id="unit_cost_cents"]')).toHaveText('$100.00')
})
