import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { newEstimate, signIn } from './helpers'
import { officeClient } from './takeoff-helpers'

// Catalog MSRP (spec 2026-12-06): reference only. Set on the Items page, read-only in an estimate line's catalog item
// dialog, never on the proposal. The smoke test expects to create estimate E-1001, so the estimate made here is wiped again.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

test('an item\'s MSRP shows in the estimate\'s catalog item dialog and not on the proposal', async ({ page }) => {
  const db = await officeClient()
  const { error } = await db.from('items').insert({ name: 'MSRP test camera', manufacturer: 'Axis', part_number: 'MSRP-1', unit_cost_cents: 90000 })
  if (error) throw error

  await page.goto('/login')
  await signIn(page)

  // Set it on the Items page.
  await page.goto('/library/items')
  await page.getByLabel('Search items').fill('MSRP-1')
  await page.getByRole('row', { name: /MSRP test camera/ }).getByRole('button', { name: 'Edit' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Reference only — never on proposals')).toBeVisible()
  await dialog.getByLabel('MSRP').fill('1,240')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Item saved')).toBeVisible()

  // Read-only by the cost in the estimate's catalog item dialog.
  await newEstimate(page, 'MSRP check')
  await page.getByPlaceholder('Add item, assembly or a free-text line…').fill('MSRP test camera')
  await page.keyboard.press('Enter')
  const row = page.getByRole('row', { name: /MSRP test camera/ })
  await row.getByRole('button', { name: 'Catalog item' }).click()
  await expect(dialog).toContainText('MSRP $1,240.00')
  await expect(dialog.getByLabel('MSRP')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // Never on the proposal.
  await page.getByRole('tab', { name: 'Proposal' }).click()
  await expect(page.getByRole('article', { name: 'Proposal' })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Proposal' })).not.toContainText('MSRP $')
  await expect(page.getByRole('article', { name: 'Proposal' })).not.toContainText('1,240')
})
