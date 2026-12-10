import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn } from './helpers'

// The Studio office shell (plan 2026-12-05-lve-studio-shell): header crumb, ⌘K palette with pages and records,
// "/" outside text fields, the collapsed sidebar, and the phone bottom bar's full-screen Menu sheet.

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
  await expect(crumb).toContainText('Sales')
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

  // The sidebar's search box opens the same palette; every page is listed without a fold.
  await nav.getByRole('button', { name: 'Search pages, jobs, customers' }).click()
  await expect(palette(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(nav.getByRole('button', { name: 'Other pages' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Job costs', exact: true })).toBeVisible()
})

test('phone: bottom bar, the Menu sheet takes and gives back focus and filters pages; 44 px; no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  await signIn(page)
  await page.goto('/jobs')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  for (const control of [...await nav.getByRole('button').all(), ...await nav.getByRole('link').all()]) {
    expect((await control.boundingBox())!.height, await control.textContent() ?? 'control').toBeGreaterThanOrEqual(44)
  }
  await expect(nav.getByRole('link')).toHaveText(['Home', 'Jobs', 'Schedule', 'Estimates'])
  await expect(nav.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
  // Scrolled to the end, the page's content box (the grey canvas less its bottom padding) ends above the fixed bar.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const barTop = (await nav.boundingBox())!.y
  const contentBottom = await page.locator('[data-studio]').first().evaluate((s) => s.getBoundingClientRect().bottom - parseFloat(getComputedStyle(s).paddingBottom))
  expect(contentBottom).toBeLessThanOrEqual(barTop + 0.5)
  const menu = nav.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  const sheet = page.getByRole('dialog', { name: 'Navigation menu' })
  await expect(sheet.getByRole('button', { name: 'Close menu' })).toBeFocused()
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden')
  await page.keyboard.press('Shift+Tab')
  expect(await sheet.evaluate((d) => d.contains(document.activeElement))).toBe(true)
  await expect(sheet.getByRole('link', { name: 'Job costs', exact: true })).toBeAttached()
  await sheet.getByRole('searchbox', { name: 'Search pages' }).fill('ser')
  await expect(sheet.getByRole('link')).toHaveText(['Service calls'])
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(menu).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)


  // Job walks left the nav: a 44 px button on the Jobs page goes there, and Jobs stays lit on it.
  const walks = page.getByRole('main').getByRole('button', { name: 'Job walks' }) // a Button drawn as a link, like Time beside it
  expect((await walks.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await walks.click()
  await expect(page).toHaveURL(/\/walks$/)
  await expect(nav.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
})
