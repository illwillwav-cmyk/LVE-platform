import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('the office confirms guessed device types', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)

  // A new item gets no type until the office confirms one.
  await page.goto('/library/items')
  // Confirmed and Active are not among the default columns: shown here, and remembered for the rest of the test.
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Confirmed' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Active' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'New item' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Axis P3245 dome camera')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Axis P3245 dome camera/ })).toBeVisible()
  await expect(page.getByText(/Could not/)).toHaveCount(0)

  // The Unconfirmed view shows the guess; Confirm shown saves it for every shown row.
  await page.goto('/library/items?filter=unconfirmed')
  const row = page.getByRole('row', { name: /Axis P3245 dome camera/ })
  await expect(row.locator('[col-id="device_type"]')).toHaveText('Camera')
  await page.getByRole('button', { name: 'Confirm shown' }).click()
  await expect(page.getByRole('row').filter({ has: page.getByRole('gridcell') })).toHaveCount(0)
  await expect(page.getByText(/Could not/)).toHaveCount(0)

  // Confirmed and saved: the item keeps Camera after a reload.
  await page.goto('/library/items')
  await page.getByLabel('Search items').fill('Axis P3245')
  const saved = page.getByRole('row', { name: /Axis P3245 dome camera/ })
  await expect(saved.locator('[col-id="device_type"]')).toHaveText('Camera')
  await expect(saved.locator('[col-id="device_type"] .text-muted-foreground')).toHaveCount(0) // saved, not a grey guess
  await expect(saved.locator('[col-id="device_type_confirmed"] input')).toBeChecked()
  // Inactive from here on: later specs add "dome" from the add-line box and expect the seeded Dome camera.
  await saved.locator('[col-id="is_active"] input').click()
  await expect(saved.locator('[col-id="is_active"] input')).not.toBeChecked()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await page.getByLabel('Search items').fill('Axis P3245')
  await expect(page.getByRole('row', { name: /Axis P3245 dome camera/ }).locator('[col-id="is_active"] input')).not.toBeChecked()

  // An assembly's device type is picked on the Assemblies page.
  await page.goto('/library/assemblies')
  // Camera drop is the seeded assembly with the CCTV category.
  const pickCameraDrop = () => page.getByText('CCTV', { exact: true }).click()
  await pickCameraDrop()
  const type = page.getByLabel('Device type')
  await expect(type).toHaveValue('camera')
  await type.selectOption({ label: 'Mount' })
  await page.waitForLoadState('networkidle')
  await page.reload()
  await pickCameraDrop()
  await expect(type).toHaveValue('mount')
  // Back to Camera: later specs rely on the seeded type.
  await type.selectOption({ label: 'Camera' })
  await page.waitForLoadState('networkidle')
  await page.reload()
  await pickCameraDrop()
  await expect(type).toHaveValue('camera')
})
