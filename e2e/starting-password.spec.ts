import { expect, test, type Page } from '@playwright/test'
import { signIn } from './helpers'

async function signInAs(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

// The dialog shows the password once; read it, then close.
async function readStartingPassword(page: Page, name: string): Promise<string> {
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Give this to ${name} in person. They choose their own password the first time they sign in.`)
  const password = (await dialog.getByLabel('Starting password').innerText()).trim()
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()
  return password
}

test('office adds a person with a starting password, they choose their own, and a reset retires the old one', async ({ browser }) => {
  const email = `starter-${Date.now()}@example.test`
  const name = 'Sam Starter'
  const office = await (await browser.newContext()).newPage()
  await office.goto('/login')
  await signIn(office)
  await office.goto('/settings?tab=users')   // an old link: lands on People
  await expect(office).toHaveURL(/\/settings\/people$/)
  await office.getByLabel('Name').fill(name)
  await office.getByLabel('Email').fill(email)
  await office.getByLabel('Role', { exact: true }).selectOption({ label: 'Tech' })   // role names, grouped by app
  await office.getByRole('button', { name: 'Add person' }).click()
  const starting = await readStartingPassword(office, name)
  await expect(office.getByRole('link', { name: new RegExp(name) })).toBeVisible()

  // Adding the same email again says to use Reset password instead.
  await office.getByLabel('Name').fill(name)
  await office.getByLabel('Email').fill(email)
  await office.getByRole('button', { name: 'Add person' }).click()
  await expect(office.getByText(`${email} already has a login. Use Reset password on their page.`)).toBeVisible()

  // The office signs out; the new person signs in on the same browser with the starting password.
  await office.getByRole('button', { name: 'Sign out' }).click()
  await expect(office).toHaveURL(/\/login$/)
  const page = office
  await signInAs(page, email, starting)
  await expect(page).toHaveURL(/\/auth\/set-password$/)
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible()
  await expect(page.getByText('Your starting password only works once.')).toBeVisible()

  // Typing another address still lands on Choose your password, and an action route refuses them.
  for (const path of ['/my', '/estimates', '/settings?tab=users', '/login']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/auth\/set-password$/)
  }
  const api = await page.request.get('/api/jobber/status', { maxRedirects: 0 })
  expect(api.status()).toBeGreaterThanOrEqual(300)

  // Keeping the starting password is refused; mismatched entries are caught.
  await page.getByLabel('New password (at least 10 characters)').fill(starting)
  await page.getByLabel('Type it again').fill(starting)
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.locator('p[role="alert"]')).toHaveText('Choose a password different from your starting one.')
  await page.getByLabel('New password (at least 10 characters)').fill('my-own-password-1')
  await page.getByLabel('Type it again').fill('my-own-password-2')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.locator('p[role="alert"]')).toHaveText('The two passwords do not match.')

  await page.getByLabel('Type it again').fill('my-own-password-1')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page).toHaveURL(/\/my$/)
  await page.goto('/my') // a full load: the proxy now lets them through
  await expect(page).toHaveURL(/\/my$/)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await signInAs(page, email, starting)
  await expect(page.locator('p[role="alert"]')).toBeVisible() // the starting password only works once
  await signInAs(page, email, 'my-own-password-1')
  await expect(page).toHaveURL(/\/my$/)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)

  // The office resets it: the chosen password stops working and the new starting one leads to Choose your password.
  await signIn(page)
  await page.goto('/settings/people')
  await page.getByRole('link', { name: new RegExp(name) }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await page.getByRole('button', { name: 'Reset password' }).click()
  const reset = await readStartingPassword(page, name)
  expect(reset).not.toBe(starting)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await signInAs(page, email, 'my-own-password-1')
  await expect(page.locator('p[role="alert"]')).toBeVisible()
  await signInAs(page, email, reset)
  await expect(page).toHaveURL(/\/auth\/set-password$/)
})
