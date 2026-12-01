import { execSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { newEstimate, signIn } from './helpers'

test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

test('Escape closes the task dialog without dropping what was typed', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await newEstimate(page, 'Task dialog')
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  const jobHref = await page.locator('a[href^="/jobs/"]', { hasText: /^J-/ }).getAttribute('href')
  await page.goto(`${jobHref}?tab=tasks`)

  const quickAdd = page.locator('[data-quick-add]').first()
  await quickAdd.fill('Escape task')
  await quickAdd.press('Enter')
  const row = page.getByRole('listitem').filter({ hasText: 'Escape task' })
  const dialog = page.getByRole('dialog')

  // Closed with Escape while the caret is still in the box: no blur happens first.
  await row.getByRole('button', { name: 'Open' }).click()
  await dialog.getByLabel('Description').fill('Bring the long ladder')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await row.getByRole('button', { name: 'Open' }).click()
  await expect(dialog.getByLabel('Description')).toHaveValue('Bring the long ladder')

  await dialog.getByLabel('Title').fill('Escape task renamed')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'Escape task renamed' })).toBeVisible()
})
