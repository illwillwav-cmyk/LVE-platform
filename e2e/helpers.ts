import { expect, type Locator, type Page } from '@playwright/test'

// On the login page already: fills the dev office login and lands on the office home.
export async function signIn(page: Page) {
  await page.getByLabel('Email').fill(process.env.SEED_OFFICE_EMAIL!)
  await page.getByLabel('Password').fill(process.env.SEED_OFFICE_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
}

// On the login page already: fills the dev tech login and lands on My jobs.
export async function signInTech(page: Page): Promise<void> {
  await page.getByLabel('Email').fill(process.env.SEED_TECH_EMAIL!)
  await page.getByLabel('Password').fill(process.env.SEED_TECH_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/my$/)
}

// On the login page already: fills the dev supervisor login and lands on the field app.
export async function signInSupervisor(page: Page): Promise<void> {
  await page.getByLabel('Email').fill(process.env.SEED_SUPERVISOR_EMAIL!)
  await page.getByLabel('Password').fill(process.env.SEED_SUPERVISOR_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/field$/)
}

// Creates a new estimate for the fixture customer (the fake Jobber sync runs when the picker opens).
export async function newEstimate(page: Page, title: string) {
  const homeLink = page.getByRole('link', { name: 'New estimate' })
  if (await homeLink.isVisible().catch(() => false)) {
    await homeLink.click()
  } else {
    if (!/\/estimates(\?|$)/.test(page.url())) await page.goto('/estimates')
    await page.getByRole('button', { name: 'New estimate' }).click()
  }
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill(title)
  // The list can re-render when the background sync lands, so retry the pick until Create is enabled.
  const create = dialog.getByRole('button', { name: 'Create' })
  await expect(async () => {
    await dialog.getByRole('option', { name: /Alex Sample/ }).click()
    await expect(create).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await create.click()
  await expect(page).toHaveURL(/\/estimates\//)
}

// Fails on ANY editor appearing during a full second, and on a typed value sticking.
export async function expectCellLocked(page: Page, cell: Locator) {
  const before = await cell.innerText()
  await cell.dblclick()
  for (let i = 0; i < 10; i++) {
    expect(await page.locator('.ag-cell-inline-editing').count()).toBe(0)
    await page.waitForTimeout(100)
  }
  await page.keyboard.type('99')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await expect(cell).toHaveText(before)
}

// The field guide lists published guides in folders, closed until opened; opens one (no folder = "Other") if closed.
export async function openGuideFolder(page: Page, folder = 'Other') {
  const details = page.locator(`details[data-folder="${folder}"]`)
  if (await details.evaluate((d: HTMLDetailsElement) => !d.open)) await details.locator('summary').click()
  await expect(details).toHaveAttribute('open', '')
}
