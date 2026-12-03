import { expect, test, type Page } from '@playwright/test'
import { publishGuideAsOffice } from './guide-fixture'
import { openGuideFolder, signIn } from './helpers'

// Folders on the field guide: each folder a section with its count, closed until opened and remembered; a search is
// flat with each guide's folder; the editor moves a guide to a new folder through the normal publish.
const noSideScroll = async (p: Page) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content).toBeLessThanOrEqual(width)
}

for (const width of [1280, 375]) {
  test(`guides in folders at ${width} px: counts, order, remembered, flat search, and the editor's Folder`, async ({ browser }) => {
    test.setTimeout(120_000)
    const stamp = `${Date.now()}${width}`
    const alpha = `Aardvark ${stamp}`   // sorts before every other folder but Company
    const [a1, a2] = [`Folder guide one ${stamp}`, `Folder guide two ${stamp}`]
    const loose = `Loose guide ${stamp}`
    for (const title of [a1, a2]) await publishGuideAsOffice({ title, category: 'cabling', steps: ['Strip the jacket'], folder: alpha })
    const { guideId } = await publishGuideAsOffice({ title: loose, category: 'cameras', steps: ['Aim it'] })
    await publishGuideAsOffice({ title: `Company guide ${stamp}`, category: 'company', steps: ['Clock in'], folder: 'Company' })

    const context = await browser.newContext(width === 375 ? { viewport: { width: 375, height: 812 }, hasTouch: true } : {})
    const page = await context.newPage()
    await page.goto('/login')
    await signIn(page)
    await page.goto('/guides')

    // 1. Folders: Company first, Other last, ours with its count; closed until opened
    const folders = page.getByRole('group', { name: 'Folders' })
    const mine = page.locator(`details[data-folder="${alpha}"]`)
    await expect(mine).toBeAttached()
    const names = await folders.locator('details').evaluateAll((ds) => ds.map((d) => d.getAttribute('data-folder')))
    expect(names[0]).toBe('Company')
    expect(names.at(-1)).toBe('Other')
    expect(names.indexOf(alpha)).toBeGreaterThan(0)
    await expect(mine.locator('summary')).toHaveText(new RegExp(`${alpha}\\s*2 guides$`))
    await expect(page.getByRole('link', { name: a1, exact: true })).toBeHidden()
    await noSideScroll(page)

    // 2. Opened, it stays open after a reload; closed, it stays closed
    await openGuideFolder(page, alpha)
    await expect(page.getByRole('link', { name: a1, exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: a2, exact: true })).toBeVisible()
    await noSideScroll(page)
    await page.reload()
    await expect(mine).toHaveAttribute('open', '')
    await expect(page.getByRole('link', { name: a2, exact: true })).toBeVisible()
    await mine.locator('summary').click()
    await expect(mine).not.toHaveAttribute('open', '')
    await page.reload()
    await expect(page.getByRole('link', { name: a1, exact: true })).toBeHidden()
    await expect(mine).not.toHaveAttribute('open', '')

    // 3. A search is flat, each guide tagged with its folder
    await page.getByLabel('Search the field guide').fill(stamp)
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('link', { name: a1, exact: true })).toBeVisible()
    await expect(page.locator('details')).toHaveCount(0)
    await expect(page.getByRole('listitem').filter({ hasText: a1 })).toContainText(`${alpha} · Cabling`)
    await expect(page.getByRole('listitem').filter({ hasText: loose })).toContainText('Other · Cameras')
    await noSideScroll(page)

    // 4. The editor: the loose guide goes to a new folder, then to an existing one, through Publish
    const moved = `Moved ${stamp}`
    await page.goto(`/guides/${guideId}`)
    await page.getByRole('button', { name: 'Suggest an edit' }).click()
    await expect(page).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
    const folder = page.getByLabel('Folder', { exact: true })
    await expect(folder).toHaveValue('')
    await expect(folder.locator('option', { hasText: alpha })).toHaveCount(1)
    await folder.selectOption({ label: 'New folder…' })
    await page.getByLabel('New folder name').fill(`  ${moved}  `)
    await page.getByRole('button', { name: 'Use folder' }).click()
    await expect(folder).toHaveValue(moved)
    await noSideScroll(page)
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/guides/${guideId}$`))
    await page.goto('/guides')
    await expect(page.locator(`details[data-folder="${moved}"] summary`)).toHaveText(new RegExp(`${moved}\\s*1 guide$`))
    await openGuideFolder(page, moved)
    await expect(page.getByRole('link', { name: loose, exact: true })).toBeVisible()

    await page.goto(`/guides/${guideId}`)
    await page.getByRole('button', { name: 'Suggest an edit' }).click()
    await expect(page).toHaveURL(/\/guides\/edit\/[0-9a-f-]+$/)
    await expect(folder).toHaveValue(moved)   // the new version copied it
    await folder.selectOption({ label: alpha })
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/guides/${guideId}$`))
    await page.goto('/guides')
    await expect(mine.locator('summary')).toHaveText(new RegExp(`${alpha}\\s*3 guides$`))
    await expect(page.locator(`details[data-folder="${moved}"]`)).toHaveCount(0)
    await context.close()
  })
}

test('the approvals list the waiting guides in folders, open until closed, remembered', async ({ page }) => {
  const stamp = `${Date.now()}`
  const folder = `Waiting ${stamp}`
  for (const n of [1, 2]) await publishGuideAsOffice({ title: `Waiting guide ${n} ${stamp}`, category: 'cabling', steps: ['Do it'], folder, submitOnly: true })
  await page.goto('/login')
  await signIn(page)
  await page.goto('/guides/review')
  const mine = page.locator(`details[data-folder="${folder}"]`)
  await expect(mine.locator('summary')).toHaveText(new RegExp(`${folder}\\s*2 guides$`))
  await expect(mine).toHaveAttribute('open', '')
  await expect(page.getByRole('button', { name: new RegExp(`Waiting guide 1 ${stamp}`) })).toBeVisible()
  await mine.locator('summary').click()
  await page.reload()
  await expect(mine.locator('summary')).toBeVisible()
  await expect(mine).not.toHaveAttribute('open', '')
  await expect(page.getByRole('button', { name: new RegExp(`Waiting guide 1 ${stamp}`) })).toBeHidden()
})
