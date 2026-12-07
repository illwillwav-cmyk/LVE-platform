import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn } from './helpers'

// The Studio office shell (plan 2026-12-05-lve-studio-shell): header crumb, ⌘K palette with pages and records,
// "/" outside text fields, the collapsed sidebar, and the phone Menu drawer's focus.

const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })

// Retried until the page has hydrated and its shortcut is listening.
async function openWith(page: Page, key: string) {
  await expect(async () => {
    await page.keyboard.press(key)
    await expect(palette(page)).toBeVisible({ timeout: 1000 })
  }).toPass()
}

test('desktop: crumb, ⌘K to a page and to an estimate, "/" only outside fields, collapsed sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/login')
  await signIn(page)

  await page.goto('/estimates')
  const crumb = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(crumb).toContainText('Sell')
  await expect(crumb.locator('[aria-current="page"]')).toHaveText('Estimates')

  // A page by name: blank text lists pages, typing narrows them, Enter goes there and closes the palette.
  await openWith(page, 'ControlOrMeta+k')
  await expect(palette(page).getByRole('option', { name: 'From the field' })).toBeVisible()
  await palette(page).getByLabel('Search LVE').fill('sched')
  await expect(palette(page).getByRole('option')).toHaveText(['Schedule'])
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/schedule$/)
  await expect(palette(page)).toHaveCount(0)

  // "/" opens it on a plain page, and the text is cleared from last time.
  await page.goto('/jobs')
  await openWith(page, '/')
  await expect(palette(page).getByLabel('Search LVE')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)

  // In an estimate, "/" typed in the add box or on a grid cell stays text.
  await newEstimate(page, 'Shell slash check')
  const estimateUrl = page.url()
  const add = page.getByPlaceholder(/Add item, assembly/)
  await add.fill('dome')
  await page.keyboard.press('Enter')
  const camera = page.getByRole('row', { name: /Dome camera/ })
  await expect(camera.locator('.ag-cell-focus')).toBeVisible()
  await page.keyboard.press('/')
  await page.waitForTimeout(300)
  await expect(palette(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await add.click()
  await add.pressSequentially('a/b')
  await expect(add).toHaveValue('a/b')
  await expect(palette(page)).toHaveCount(0)
  await add.fill('')

  // A record: the estimate by its title, under Estimates.
  await page.goto('/jobs')
  await openWith(page, 'ControlOrMeta+k')
  await palette(page).getByLabel('Search LVE').fill('Shell slash')
  const hit = palette(page).getByRole('group', { name: 'Estimates' }).getByRole('option', { name: /Shell slash check/ })
  await hit.click()
  await expect(page).toHaveURL(estimateUrl)

  // Collapsed: labels hidden from the eye, still the links' names; the choice survives a reload.
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await nav.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(nav.getByText('Estimates', { exact: true })).toHaveClass(/sr-only/)
  await expect(nav.getByRole('link', { name: 'Estimates', exact: true })).toBeVisible()
  await page.reload()
  await nav.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(nav.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible()
})

test('phone: the Menu drawer takes and gives back focus; shell controls are 44 px; no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  for (const button of await nav.getByRole('button').all()) {
    expect((await button.boundingBox())!.height, await button.getAttribute('aria-label') ?? 'button').toBeGreaterThanOrEqual(44)
  }
  const menu = nav.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  const sheet = page.getByRole('dialog', { name: 'Navigation menu' })
  await expect(sheet.getByRole('button', { name: 'Close menu' })).toBeFocused()
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden')
  await page.keyboard.press('Shift+Tab')
  expect(await sheet.evaluate((d) => d.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(menu).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
