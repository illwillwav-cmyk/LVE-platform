import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Several people on one walk (design 2026-12-09-lve-walk-multi-assignee): the office ticks a tech and a supervisor, both
// see it on their home, what one adds appears on the other's open page without a reload, and the schedule shows the
// walk in both lanes.
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { autoRefreshToken: false, persistSession: false } })
const title = `Two-person walk ${Date.now()}`
const site = `${Date.now() % 100000} Live Rd`
let walkId = ''

async function person(email: string) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const id = data.users.find((u) => u.email === email)!.id
  const { data: p } = await admin.from('profiles').select('full_name').eq('id', id).single()
  return { id, name: p!.full_name as string }
}

test.beforeAll(async () => {
  const start = new Date()
  const { data, error } = await admin.from('job_walks').insert({
    title, site_address: site, visit_starts_at: start.toISOString(), visit_ends_at: new Date(start.getTime() + 30 * 60_000).toISOString(),
  }).select('id').single()
  if (error) throw error
  walkId = data.id
})
test.afterAll(async () => {
  if (walkId) await admin.from('job_walks').delete().eq('id', walkId)
})

const noReload = (page: Page) => page.evaluate(() => ((window as unknown as { __noReload?: boolean }).__noReload = true))
const stillNoReload = (page: Page) => page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)

test('a tech and a supervisor on one walk work it together, live, and both lanes show it', async ({ page, browser }) => {
  const tech = await person(process.env.SEED_TECH_EMAIL!)
  const sup = await person(process.env.SEED_SUPERVISOR_EMAIL!)

  // ---- the office ticks both
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/walks/${walkId}`)
  await page.getByRole('button', { name: /^Assigned to:/ }).click()
  for (const p of [tech, sup]) {
    await page.getByLabel('Search people').fill(p.name)
    const box = page.getByRole('checkbox', { name: p.name, exact: true })
    await box.click()
    await expect(box).toBeChecked()
    await expect(page.getByText(`${p.name} added to the walk`)).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: `Assigned to: ${tech.name}, ${sup.name}` })).toBeVisible()
  const { data: told } = await admin.from('notifications').select('recipient_id').eq('walk_id', walkId).eq('kind', 'walk_assigned')
  expect(told!.map((n) => n.recipient_id).sort()).toEqual([tech.id, sup.id].sort())

  // ---- both see it on their home, and open it
  const techCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const techPage = await techCtx.newPage()
  await techPage.goto('/login')
  await signInTech(techPage)
  await techPage.getByRole('link', { name: new RegExp(site) }).click()
  await expect(techPage).toHaveURL(new RegExp(`/my/walks/${walkId}$`))

  const supCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const supPage = await supCtx.newPage()
  await supPage.goto('/login')
  await signInSupervisor(supPage)
  await supPage.getByRole('link', { name: new RegExp(site) }).click()
  await expect(supPage).toHaveURL(new RegExp(`/field/walks/${walkId}$`))
  await expect(supPage.getByRole('heading', { name: 'Site Photos (0)' })).toBeVisible()
  await noReload(supPage)

  // ---- the tech adds a device; it appears on the supervisor's open page, no reload
  await techPage.getByLabel('Description').fill('Gate camera live')
  await techPage.getByRole('button', { name: 'Add to Walk' }).click()
  await expect(techPage.getByText('Added to job walk')).toBeVisible()
  const devices = supPage.getByRole('region', { name: 'Devices and materials' })
  await expect(devices.getByText('Gate camera live')).toBeVisible({ timeout: 10_000 })

  // ---- the supervisor's note lands on the tech's page while the tech is typing elsewhere, and the typing stays
  await techPage.getByLabel('Site Conditions / Access / Lift').fill('Lift needed')
  await supPage.getByLabel('Scope of Work Notes').fill('Two gates and the barn')
  await supPage.getByLabel('Scope of Work Notes').blur()
  await expect(techPage.getByLabel('Scope of Work Notes')).toHaveValue('Two gates and the barn', { timeout: 10_000 })
  await expect(techPage.getByLabel('Site Conditions / Access / Lift')).toHaveValue('Lift needed')
  await techPage.getByLabel('Site Conditions / Access / Lift').blur()
  await expect(supPage.getByLabel('Site Conditions / Access / Lift')).toHaveValue('Lift needed', { timeout: 10_000 })
  expect(await stillNoReload(supPage)).toBe(true)
  const { data: row } = await admin.from('job_walks').select('scope_notes, site_conditions').eq('id', walkId).single()
  expect(row).toEqual({ scope_notes: 'Two gates and the barn', site_conditions: 'Lift needed' })
  await techCtx.close()
  await supCtx.close()

  // ---- the schedule: the walk in both lanes, same block
  await page.goto('/schedule?view=day')
  for (const p of [tech, sup]) {
    const lane = page.locator('div.grid').filter({ has: page.getByText(p.name, { exact: true }) }).last()
    await expect(lane.getByRole('link', { name: new RegExp(`Walk: ${site}`) })).toBeVisible()
  }
})
