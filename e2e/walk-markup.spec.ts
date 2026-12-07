import { execSync } from 'node:child_process'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './helpers'

// Job walk markup and new items (design 2026-12-03): mark up a photo keeping the original, edit the marks later, add and
// edit an item that isn't in the catalog, and see it flagged in the estimate.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

// Drags on the markup canvas between two points given as fractions of its size.
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByLabel('Photo to mark up').boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 })
  await page.mouse.up()
}

test('a walker marks up a photo, edits the marks, and adds a new item that the estimate flags', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto('/walks')
  await page.getByRole('button', { name: 'New Job Walk' }).click()
  await expect(async () => {
    await page.getByRole('option', { name: /Alex Sample/ }).click()
    await expect(page.getByLabel('Site', { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.getByPlaceholder(/Walk title/).fill('Markup walk')
  await page.getByRole('button', { name: 'Start Walk & Capture' }).click()
  await expect(page).toHaveURL(/\/walks\/[0-9a-f-]+$/)

  // 1. The picked photo opens in Mark up: a box and a label, saved.
  await page.locator('section[aria-label="Site photos"] input[type=file]').nth(1).setInputFiles(path.join(__dirname, 'fixtures/blank.png'))
  const editor = page.getByRole('dialog', { name: 'Mark up photo' })
  await expect(editor.getByLabel('Photo to mark up')).toBeVisible()
  await editor.getByRole('button', { name: 'Box' }).click()
  await drag(page, [0.2, 0.2], [0.6, 0.6])
  await editor.getByRole('button', { name: 'Text' }).click()
  await editor.getByLabel('Text to place').fill('IDF here')
  await drag(page, [0.7, 0.75], [0.7, 0.75])
  await expect(editor.getByText('2 marks')).toBeVisible()
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(editor).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Site Photos (1)' })).toBeVisible()

  // 2. The walk shows the marked copy and can switch to the original.
  await page.getByRole('button', { name: 'Marked' }).click()
  await expect(page.getByRole('button', { name: 'Original' })).toBeVisible()

  // 3. Reopened, the marks are there to edit: select the box by its edge and delete it.
  await page.getByRole('button', { name: 'Mark up' }).click()
  await expect(editor.getByText('2 marks')).toBeVisible()
  await editor.getByRole('button', { name: 'Select' }).click()
  await drag(page, [0.2, 0.4], [0.2, 0.4])
  await editor.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.getByText('1 mark', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Markup saved')).toBeVisible()
  await page.getByRole('button', { name: 'Mark up' }).click()
  await expect(editor.getByText('1 mark', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Cancel' }).click()

  // 4. An item that isn't in the catalog: added, marked New, edited.
  await page.getByRole('button', { name: 'Not in catalog? Add a new item' }).click()
  await page.getByLabel('Maker').fill('Acme')
  await page.getByLabel('Part number').fill('MB-9')
  await page.getByLabel('Description').fill('Mystery bracket')
  await page.getByPlaceholder('Qty').fill('2')
  await page.getByRole('button', { name: 'Add to Walk' }).click()
  const item = page.getByRole('listitem').filter({ hasText: 'Mystery bracket' })
  await expect(item.getByText('New', { exact: true })).toBeVisible()
  await expect(item.getByText('× 2 ea')).toBeVisible()
  await item.getByRole('button', { name: 'Edit Mystery bracket' }).click()
  await expect(page.getByLabel('Description')).toHaveValue('Mystery bracket')
  await page.getByPlaceholder('Qty').fill('3')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(item.getByText('× 3 ea')).toBeVisible()

  // 5. In the estimate the line says it's new, beside Add to catalog, and keeps the maker and part number typed on the walk.
  await page.getByRole('button', { name: 'Convert to estimate' }).click()
  await expect(page).toHaveURL(/\/estimates\//)
  const row = page.getByRole('row', { name: /Mystery bracket \(Acme MB-9\)/ })
  await expect(row.getByText('New: not in catalog')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Add to catalog' })).toBeVisible()
})
