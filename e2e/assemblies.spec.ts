import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('office builds an assembly from an item created on the spot and prices it in place', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/library/assemblies')

  await page.getByRole('button', { name: 'Add assembly' }).click()
  const card = page.locator('[aria-current="true"]')
  await expect(card).toContainText('$0.00 · 0 h')
  await expect(page.getByText('Add items from the catalogue, or type a new name to create one.')).toBeVisible()

  // A blank name is not offered; a typed one is, as the last row.
  const search = page.getByPlaceholder('Add item…')
  await search.fill('   ')
  await expect(page.getByRole('option', { name: /^Create/ })).toHaveCount(0)
  await search.fill('Zed custom bracket')
  await expect(page.getByRole('option').last()).toHaveText('Create “Zed custom bracket”')
  await page.getByRole('option', { name: 'Create “Zed custom bracket”' }).click()

  // The cursor lands in the new part's Unit cost cell: cost, then hours, by keyboard.
  const row = page.getByRole('row', { name: /Zed custom bracket/ })
  await expect(row.locator('.ag-cell-focus')).toHaveAttribute('col-id', 'unit_cost_cents')
  await page.keyboard.type('12.50')
  await page.keyboard.press('Enter')
  await expect(card).toContainText('$12.50 · 0 h')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('0.25')
  await page.keyboard.press('Enter')
  await expect(card).toContainText('$12.50 · 0.25 h')
  await expect(page.getByText(/Couldn't save|Could not/)).toHaveCount(0)

  // The item is a real catalogue item, with the values set from the assembly.
  await page.goto('/library/items')
  // Labour hours is not a default column.
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Labor/unit' }).click()
  await page.keyboard.press('Escape')
  await page.getByLabel('Search items').fill('Zed custom bracket')
  const item = page.getByRole('row', { name: /Zed custom bracket/ })
  await expect(item.locator('[col-id="unit_cost_cents"]')).toHaveText('$12.50')
  await expect(item.locator('[col-id="labour_hours_per_unit"]')).toHaveText('15 min')
})

test('double-clicking Create adds only the new item, not the catalogue item that moves under the pointer', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/library/assemblies')
  await page.getByRole('button', { name: 'Add assembly' }).click()
  const search = page.getByPlaceholder('Add item…')
  const parts = page.locator('.ag-row') // one per part: nothing is pinned at this width

  // Make sure the catalogue has an item to re-flow into the Create row's place.
  await search.fill('Zed double first')
  await page.getByRole('option', { name: 'Create “Zed double first”' }).click()
  await expect(parts).toHaveCount(1)
  await search.fill('Zed double first')
  await expect(page.getByRole('option', { name: 'Zed double first', exact: true })).toBeVisible()

  await search.fill('Zed double second')
  await page.getByRole('option', { name: 'Create “Zed double second”' }).dblclick()
  await expect(page.getByRole('row', { name: /Zed double second/ }).locator('.ag-cell-focus')).toHaveAttribute('col-id', 'unit_cost_cents')
  await expect(parts).toHaveCount(2)
  await expect(page.getByText(/Couldn't save|Could not/)).toHaveCount(0)
})
