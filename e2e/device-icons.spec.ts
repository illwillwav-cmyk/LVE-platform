import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { iconFor } from '@/lib/device-icons'
import type { Pt } from '@/lib/takeoff/geometry'
import { signIn, signInTech } from './helpers'
import { clickPage, E, officeClient, openTakeoff, seedTakeoff } from './takeoff-helpers'

// Device icons (spec 2026-12-05): the office picks an item's Style, the takeoff draws that line's marks as the style's icon,
// the job's Plans show the device numbered like the registry with a card that never shows money, a tech drops a PTZ camera
// from a phone, View as is read only, and a tech off the job sees nothing.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const ITEM = `E2E icon dome ${Math.random().toString(36).slice(2, 7)}`
const DOME: Pt = [1700, 1900]    // the takeoff's count mark on E-101
const PTZ: Pt = [1000, 1300]     // where the tech drops the PTZ camera (clear of the phone's + Pin)
const ids = { item: '', estimate: '', job: '', other: '' }

const viewer = (p: Page) => p.getByTestId('sheet-viewer')
async function showPlan(p: Page) {
  await expect(viewer(p).and(p.locator('[data-zoom]'))).toBeVisible()
  await viewer(p).evaluate((el) => el.scrollIntoView({ block: 'center' }))
}
// The glyph inside a marker equals the icon's markup, as the browser serialises it.
async function expectGlyph(p: Page, marker: Locator, style: 'dome' | 'ptz') {
  const want = await p.evaluate((s) => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    g.innerHTML = s
    return g.innerHTML
  }, iconFor('camera', style).svgInner)
  await expect(marker.locator('[data-device-marker] svg')).toHaveJSProperty('innerHTML', want)
}
async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const p = await ctx.newPage()
  await p.goto('/login')
  await signInTech(p)
  return p
}

test('the office sets an item’s Style to Dome', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto('/library/items')
  await page.getByRole('button', { name: 'New item' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Name').fill(ITEM)
  await form.getByLabel('Device type').selectOption({ label: 'Camera' })
  await form.getByLabel('Style').selectOption({ label: 'Dome' })
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: new RegExp(ITEM) })).toBeVisible()
  const db = await officeClient()
  const item = ok(await db.from('items').select('id, device_type, device_style').eq('name', ITEM).single())
  expect([item.device_type, item.device_style]).toEqual(['camera', 'dome'])
  ids.item = item.id
})

test('the estimate’s takeoff draws a mark on that item’s line as the dome icon', async ({ page }) => {
  const s = await seedTakeoff({ domes: [DOME] })
  ok(await s.db.from('estimate_lines').update({ item_id: ids.item }).eq('id', s.domeId).select())
  ids.estimate = s.estimateId
  await openTakeoff(page, s.estimateId)
  const mark = page.locator('[data-mark-id]')
  await expect(mark).toHaveCount(1)
  await expectGlyph(page, mark, 'dome')

  // As a job: Dev Tech is on it through one task. A second job with the same takeoff that Dev Tech is not on.
  const accept = async (estimateId: string, sectionId: string) => ok(await s.db.rpc('accept_estimate_to_job', {
    p_estimate_id: estimateId, p_alternate_ids: [], p_value_cents: 100_000, p_materials: [],
    p_baseline: [{ section_id: sectionId, material_cost_cents: 0, labour_cost_cents: 0, labour_hours: 0,
      overhead_cents: 0, material_sell_cents: 0, labour_sell_cents: 0, sell_cents: 100_000 }],
  }))
  ids.job = await accept(s.estimateId, s.sectionId)
  const tech = ok(await s.db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  const task = ok(await s.db.from('tasks').insert({ job_id: ids.job, title: 'Mount domes', sort_order: 10 }).select('id').single())
  ok(await s.db.from('task_assignees').insert({ task_id: task.id, job_id: ids.job, user_id: tech.id }).select())
  const o = await seedTakeoff({ domes: [DOME] })
  ok(await o.db.from('estimate_lines').update({ item_id: ids.item }).eq('id', o.domeId).select())
  ids.other = await accept(o.estimateId, o.sectionId)
  ok(await o.db.rpc('seed_job_sheets', { p_job: ids.other }))
})

test('the job’s Plans show the device as CAM-01 with the dome icon; its card shows no money', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.job}?tab=plans`)
  await showPlan(page)
  const device = page.locator('[data-device-id]').and(page.getByRole('button', { name: `CAM-01: Dome camera, ${ITEM}` }))
  await expect(device).toBeVisible()
  await expectGlyph(page, device, 'dome')
  await device.click()
  const card = page.getByRole('region', { name: new RegExp(ITEM) })   // the office's details panel
  await expect(card).toContainText('Dome')
  await expect(card).toContainText('CAM-01')
  await expect(card).not.toContainText('$')
})

test('a tech on a phone drops Device → Camera → PTZ as CAM-02, still there after a reload', async ({ browser }) => {
  test.setTimeout(120_000)
  const tech = await phone(browser)
  await tech.goto(`/my/jobs/${ids.job}?view=plans`)
  await showPlan(tech)
  await expect(tech.locator('[data-device-id]')).toHaveCount(1)
  await tech.getByRole('button', { name: 'Drop a pin' }).click()
  await tech.getByRole('dialog', { name: 'Drop a pin' }).getByRole('button', { name: /^Device/ }).click()
  await tech.getByRole('dialog', { name: 'Device type' }).getByRole('button', { name: /^Camera/ }).click()
  await tech.getByRole('dialog', { name: 'Camera style' }).getByRole('button', { name: 'PTZ' }).click()
  await expect(tech.getByRole('status').filter({ hasText: 'Tap the plan where the PTZ camera goes.' })).toBeVisible()
  await showPlan(tech)
  await clickPage(tech, PTZ, E)
  const form = tech.getByRole('dialog', { name: 'New device' })
  await expect(form.getByLabel('Label')).toHaveValue('CAM-02')
  await form.getByRole('button', { name: 'Save device' }).click()
  await expect(form).toBeHidden()
  const pin = tech.locator('[data-pin-id]').and(tech.getByRole('button', { name: 'Device CAM-02: PTZ camera, PTZ camera' }))
  await expect(pin).toBeVisible()

  const db = await officeClient()
  const row = ok(await db.from('plan_pins').select('x, y, device_type, device_style, label').eq('job_id', ids.job).eq('kind', 'device').single())
  expect([row.device_type, row.device_style, row.label]).toEqual(['camera', 'ptz', 'CAM-02'])
  expect(Math.abs(row.x - PTZ[0])).toBeLessThan(20)
  expect(Math.abs(row.y - PTZ[1])).toBeLessThan(20)

  await tech.reload()
  await showPlan(tech)
  await expect(pin).toBeVisible()
  await expectGlyph(tech, pin, 'ptz')
  await expect(tech.getByRole('button', { name: new RegExp(`^CAM-01: Dome camera`) })).toBeVisible()   // the takeoff's keeps its number
  await tech.context().close()
})

test('View as the tech shows the devices, without + Pin', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.getByRole('button', { name: 'Field mode' }).click()
  await expect(page).toHaveURL(/\/field$/)
  await page.getByLabel('View as').selectOption({ label: 'Dev Tech' })
  await expect(page).toHaveURL(/\/my$/)
  await page.goto(`/my/jobs/${ids.job}?view=plans`)
  await expect(page.getByRole('status').filter({ hasText: 'Viewing as Dev Tech — read only' })).toBeVisible()
  await showPlan(page)
  await expect(page.getByRole('button', { name: /^CAM-01: Dome camera/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Device CAM-02: PTZ camera/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Pin|Drop a pin)$/ })).toHaveCount(0)
})

test('a tech not on a job can’t see its devices', async ({ browser }) => {
  const tech = await phone(browser)
  await tech.goto(`/my/jobs/${ids.other}?view=plans`)
  await expect(tech.getByText('This job is not assigned to you.')).toBeVisible()
  await expect(tech.locator('[data-device-id]')).toHaveCount(0)
  await tech.context().close()
})
