import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn } from './helpers'

// An assembly's parts show as sub-lines under it, open, editable in place (spec 2026-12-05-lve-assembly-sublines).
test('an assembly added with Add line shows its parts under it; a part edit reprices the assembly', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Assembly sublines')
  await page.getByPlaceholder(/Add item, assembly/).fill('Camera drop')
  await page.keyboard.press('Enter')
  const drop = page.getByRole('row', { name: /Camera drop/ })
  await expect(drop.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await expect(drop.locator('[col-id="quantity"]')).toHaveText('2')

  // The seed's Camera drop: 1 Dome camera and 15 ft of Cat6 plenum per drop.
  const dome = page.getByRole('row', { name: /Dome camera/ })
  const cable = page.getByRole('row', { name: /Cat6 plenum/ })
  await expect(dome.locator('[col-id="quantity"]')).toHaveText('2')
  await expect(cable.locator('[col-id="quantity"]')).toHaveText('30')
  await expect(cable.locator('[col-id="quantity_per"]')).toHaveText('15')
  await expect(cable.locator('[col-id="unit"]')).toHaveText('ft')
  await expect(dome.locator('svg')).toHaveCount(1) // the camera icon
  // Parts can't be moved, deleted or ticked from the grid.
  await expect(cable.getByRole('button')).toHaveCount(0)
  await expect(cable.locator('.ag-selection-checkbox input:visible')).toHaveCount(0) // AG Grid keeps a hidden one in the DOM

  // qty per 15 → 20: the assembly's unit cost is 189.50 + 20 × 0.185, and the total moves.
  const totals = page.getByLabel('Estimate totals')
  const before = await totals.innerText()
  await cable.locator('[col-id="quantity_per"]').dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('20')
  await page.keyboard.press('Enter')
  await expect(cable.locator('[col-id="quantity"]')).toHaveText('40')
  await expect(drop.locator('[col-id="unit_cost_cents"]')).toHaveText('$193.20')
  await expect(totals).not.toHaveText(before)
  await expect(page.getByText(/Couldn't save|Could not/)).toHaveCount(0)
  // Saved: still there after a reload.
  await page.reload()
  await expect(page.getByRole('row', { name: /Cat6 plenum/ }).locator('[col-id="quantity_per"]')).toHaveText('20')

  // Collapse and expand.
  await page.getByRole('button', { name: 'Hide parts of Camera drop' }).click()
  await expect(page.getByRole('row', { name: /Dome camera|Cat6 plenum/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Show parts of Camera drop' }).click()
  await expect(page.getByRole('row', { name: /Dome camera|Cat6 plenum/ })).toHaveCount(2)
})

// The section's descriptions top to bottom, parts included.
const order = (page: Page) => page.locator('.ag-row:has([col-id="description"])').evaluateAll((rows) => rows
  .sort((a, b) => Number(a.getAttribute('row-index')) - Number(b.getAttribute('row-index')))
  .map((r) => r.querySelector('[col-id="description"] .truncate')?.textContent?.trim() ?? ''))

test('Alt+↑ moves a line past an open assembly and keeps the cursor on that line', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Assembly sublines move')
  for (const search of ['Zed top', 'Camera drop', 'Zed bottom']) {
    await page.getByPlaceholder(/Add item, assembly/).fill(search)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('row', { name: new RegExp(search) }).locator('.ag-cell-focus')).toBeVisible()
  }
  await expect.poll(() => order(page)).toEqual(['Zed top', 'Camera drop', 'Dome camera', 'Cat6 plenum', 'Zed bottom'])

  await page.getByRole('row', { name: /Zed bottom/ }).locator('[col-id="unit"]').click()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => order(page)).toEqual(['Zed top', 'Zed bottom', 'Camera drop', 'Dome camera', 'Cat6 plenum'])
  await expect(page.getByRole('row', { name: /Zed bottom/ }).locator('.ag-cell-focus')).toHaveAttribute('col-id', 'unit')
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => order(page)).toEqual(['Zed bottom', 'Zed top', 'Camera drop', 'Dome camera', 'Cat6 plenum'])
})
