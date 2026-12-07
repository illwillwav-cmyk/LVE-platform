import { expect, test, type Page } from '@playwright/test'
import { publishGuideAsOffice } from './guide-fixture'
import { signIn, signInTech } from './helpers'

const png = {
  name: 'bracket.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
}

const fits375 = async (p: Page) => {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content).toBeLessThanOrEqual(width)
}

test('a tech adds a photo to a guide step, the office approves it, it shows credited; Quick / Full is remembered', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const title = `Step photo guide ${Date.now()}`
  const { guideId } = await publishGuideAsOffice({ title, category: 'cabling', steps: ['Strip the jacket', 'Terminate the jack'] })

  // the tech, on a phone: Add photo on step 2
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await phone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/guides/${guideId}`)
  await expect(tech.getByRole('heading', { name: title })).toBeVisible()
  await tech.getByLabel('Add photo to step 2').setInputFiles(png)
  await expect(tech.getByRole('status').filter({ hasText: 'once the office approves it' })).toBeVisible()
  await expect(tech.getByText(/^Photo by/)).toHaveCount(0)   // pending: not on the guide yet
  await fits375(tech)

  // the office: From the field > Step photos > Approve
  await page.goto('/login')
  await signIn(page)
  await page.goto('/guides/field')
  const waiting = page.getByRole('list', { name: 'Step photos waiting' }).getByRole('listitem').filter({ hasText: title })
  await expect(waiting).toContainText('Step 2')
  await expect(waiting).toContainText('Dev Tech')
  await waiting.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('list', { name: 'Step photos waiting' }).getByRole('listitem').filter({ hasText: title })).toHaveCount(0)

  // on the guide, under step 2, credited
  await tech.reload()
  const step2 = tech.getByRole('listitem').filter({ hasText: 'Terminate the jack' })
  await expect(step2.getByText(/^Photo by Dev Tech, [A-Z][a-z]{2} \d{1,2}, \d{4}$/)).toBeVisible()
  await expect(step2.getByRole('img', { name: 'Photo bracket.png' })).toBeVisible()

  // Quick: the steps' words only, and it stays Quick after a reload; Full brings the rest back
  await tech.getByRole('button', { name: 'Quick', exact: true }).click()
  await expect(tech.getByText('Terminate the jack')).toBeVisible()
  await expect(tech.getByText(/^Photo by/)).toHaveCount(0)
  await expect(tech.getByRole('heading', { name: 'Tools and materials' })).toHaveCount(0)
  await tech.reload()
  await expect(tech.getByRole('button', { name: 'Quick', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(tech.getByText(/^Photo by/)).toHaveCount(0)
  await tech.getByRole('button', { name: 'Full' }).click()
  await expect(tech.getByText(/^Photo by Dev Tech/)).toBeVisible()
  await fits375(tech)
  await phone.close()
})
