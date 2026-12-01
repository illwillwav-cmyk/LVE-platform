import { renameSync, statSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openTakeoff, seedTakeoff } from './takeoff-helpers'

// Opt-in, skipped in the normal run. Make the inputs with scripts/make-big-pdf.mjs (never commit them):
//   node scripts/make-big-pdf.mjs "$TMPDIR/big.pdf" && node scripts/make-big-pdf.mjs "$TMPDIR/broken.pdf" 0.5 --broken
//   BIG_PDF="$TMPDIR/big.pdf" BROKEN_PDF="$TMPDIR/broken.pdf" npx playwright test e2e/takeoff-bigfile.spec.ts
test.skip(!process.env.BIG_PDF, 'set BIG_PDF to a file made by scripts/make-big-pdf.mjs')

// The sheet picker, on a fresh estimate with no drawings.
async function openPicker(page: Page) {
  await openTakeoff(page, (await seedTakeoff({ drawing: false })).estimateId)
}

test('a 5 GB drawing set opens from disk without being read whole', async ({ page }) => {
  test.setTimeout(300_000)
  const size = statSync(process.env.BIG_PDF!).size
  expect(size).toBeGreaterThan(5e9)
  await openPicker(page)
  await page.getByLabel('Add drawings').setInputFiles(process.env.BIG_PDF!)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('134 pages')).toBeVisible({ timeout: 60_000 })
  const read = async () => Number(await dialog.getAttribute('data-bytes-read'))
  expect(await read()).toBeLessThan(size * 0.02) // 134 scattered page dictionaries, 64 KiB each (~9 MB), and no image
  const last = dialog.getByRole('checkbox', { name: 'S-134' })
  await last.scrollIntoViewIfNeeded() // its objects sit past the 4 GiB offset
  await expect(dialog.locator('canvas[data-drawn="true"]').last()).toBeVisible({ timeout: 120_000 })
  expect(await read()).toBeLessThan(size * 0.1)
  await last.check()
  await dialog.getByRole('button', { name: 'Import 1 sheet' }).click()
  await expect(page.getByRole('button', { name: 'S-134', exact: true })).toBeVisible({ timeout: 180_000 })
})

test('a set that has moved on disk says so instead of hanging', async ({ page }) => {
  const big = process.env.BIG_PDF!
  await openPicker(page)
  await page.getByLabel('Add drawings').setInputFiles(big)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('134 pages')).toBeVisible({ timeout: 60_000 })
  renameSync(big, big + '.moved')
  try {
    await dialog.getByRole('checkbox', { name: 'S-134' }).scrollIntoViewIfNeeded()
    await expect(page.getByText('can no longer be read from disk. Choose the file again.').first()).toBeVisible({ timeout: 60_000 })
  } finally {
    renameSync(big + '.moved', big)
  }
})

test('a large set with a damaged index is refused, not read whole', async ({ page }) => {
  test.skip(!process.env.BROKEN_PDF, 'set BROKEN_PDF to a file made with --broken')
  await openPicker(page)
  await page.getByLabel('Add drawings').setInputFiles(process.env.BROKEN_PDF!)
  await expect(page.getByText('has a damaged index')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
