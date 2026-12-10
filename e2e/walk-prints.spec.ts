import path from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { pageToScreen, type PageGeom, type Pt } from '@/lib/takeoff/geometry'
import { signIn, signInTech } from './helpers'
import { officeClient, settledView } from './takeoff-helpers'

// Design 2026-12-09-lve-walk-prints: the office starts a walk from a request for Dev Tech and uploads the customer's PDF;
// Dev Tech, on a phone, drops a camera, a question with a photo (and draws an arrow on it) and a cable run; the office
// sees the drawing, turns the request into an estimate, and the takeoff shows the sheet with the walk's markup.
test.describe.configure({ mode: 'serial' })

const run = crypto.randomUUID().slice(0, 6)
const QUESTION = `Where is the IDF? ${run}`
let requestId = '', walkId = '', geom: PageGeom

async function phone(browser: Browser): Promise<Page> {
  const p = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage()
  await p.goto('/login')
  await signInTech(p)
  return p
}
const prints = (p: Page) => p.getByRole('region', { name: 'Prints' })
// Taps page point `at` (fractions of the sheet) on the print on screen.
async function tapPrint(p: Page, at: Pt) {
  const viewer = p.getByTestId('sheet-viewer')
  await expect(viewer.and(p.locator('[data-zoom]'))).toBeVisible()
  await viewer.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const [x0, y0, x1, y1] = geom.view, box = (await viewer.boundingBox())!
  const [x, y] = pageToScreen([x0 + (x1 - x0) * at[0], y0 + (y1 - y0) * at[1]], geom, await settledView(p))
  await p.mouse.click(box.x + x, box.y + y)
}
const noSideScroll = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

test('the office starts a walk from a request for Dev Tech and uploads the customer’s PDF', async ({ page }) => {
  test.setTimeout(150_000)
  const db = await officeClient()
  const customer = crypto.randomUUID()
  expect((await db.from('customers').insert({ id: customer, name: `Prints Co ${run}` })).error).toBeNull()
  const { data: req, error } = await db.from('customer_requests').insert({ customer_id: customer, what_for: `Cameras ${run}` }).select('id').single()
  expect(error).toBeNull()
  requestId = req!.id

  await page.goto('/login')
  await signIn(page)
  await page.goto('/requests')
  await page.getByRole('listitem').filter({ hasText: `Cameras ${run}` }).getByRole('button', { name: 'Start walk' }).click()
  const dialog = page.getByRole('dialog', { name: 'Start walk' })
  await dialog.getByRole('button', { name: /^Assigned to:/ }).click()
  await page.getByRole('checkbox', { name: 'Dev Tech', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Dev Tech', exact: true })).toBeChecked()
  await page.keyboard.press('Escape')
  await dialog.getByLabel('Book it on the schedule').uncheck()
  await dialog.getByRole('button', { name: 'Start walk' }).click()
  await expect(page).toHaveURL(/\/walks\/[0-9a-f-]{36}$/)
  walkId = page.url().split('/').pop()!

  await prints(page).getByLabel('Upload PDF').setInputFiles('e2e/fixtures/site-search.pdf')
  const pick = page.getByRole('dialog')
  await pick.getByRole('checkbox', { name: 'site-search p1' }).check()
  await pick.getByRole('button', { name: 'Import 1 sheet' }).click()
  await expect(pick).toBeHidden({ timeout: 120_000 })
  await expect(prints(page).getByRole('heading', { name: 'Prints (1)' })).toBeVisible()
  await expect(page.getByTestId('sheet-viewer')).toBeVisible()
  const { data: print } = await db.from('job_walk_prints').select('page_box, page_rotate, user_unit').eq('walk_id', walkId).single()
  geom = { view: print!.page_box.map(Number) as PageGeom['view'], rotate: print!.page_rotate as 0, userUnit: Number(print!.user_unit) }
})

test('Dev Tech on a phone drops a camera, a question with a photo drawn on, and a cable run', async ({ browser }) => {
  test.setTimeout(150_000)
  const tech = await phone(browser)
  await tech.goto(`/my/walks/${walkId}`)
  const tools = prints(tech).getByRole('toolbar', { name: 'Markup tools' })

  await tools.getByRole('button', { name: 'Device' }).click()
  await tech.getByRole('dialog', { name: 'Which device?' }).getByRole('button', { name: /^Camera/ }).click()
  await tech.getByRole('dialog', { name: 'Which style?' }).getByRole('button', { name: 'Bullet' }).click()
  await expect(tech.getByRole('dialog')).toBeHidden()   // its closing backdrop would catch the tap
  await tapPrint(tech, [0.3, 0.6])
  const card = tech.getByTestId('walk-mark-card')
  await expect(card.getByRole('heading', { name: 'CAM-01 · Bullet camera' })).toBeVisible()
  await expect(tech.locator('[data-cone]')).toHaveCount(1)   // its view cone, 99° until a model or angle is set
  await card.getByLabel('Location').fill('Gate post')
  await card.getByLabel('Location').blur()
  await card.getByRole('button', { name: 'Close' }).click()

  await tools.getByRole('button', { name: 'Question' }).click()
  await tapPrint(tech, [0.6, 0.4])
  await card.getByLabel('Question for the office').fill(QUESTION)
  await card.getByLabel('Question for the office').blur()
  await card.getByLabel('Take a photo for this pin').setInputFiles(path.join(__dirname, 'fixtures/blank.png'))
  await expect(card.locator('[data-photo-id]')).toHaveCount(1)
  await card.getByRole('button', { name: 'Draw' }).click()
  const markup = tech.getByRole('dialog', { name: 'Mark up photo' })
  await markup.getByRole('button', { name: 'Arrow' }).click()
  const canvas = markup.getByLabel('Photo to mark up'), box = (await canvas.boundingBox())!
  await tech.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
  await tech.mouse.down()
  await tech.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 5 })
  await tech.mouse.up()
  await markup.getByRole('button', { name: 'Save' }).click()
  await expect(markup).toBeHidden()
  await expect(card.locator('[data-photo-id][data-marked]')).toHaveCount(1)
  await card.getByRole('button', { name: 'Close' }).click()

  await tools.getByRole('button', { name: 'Cable' }).click()
  await tapPrint(tech, [0.3, 0.6])
  await tapPrint(tech, [0.3, 0.2])
  await tapPrint(tech, [0.7, 0.2])
  await prints(tech).getByRole('button', { name: 'Finish run' }).click()
  await expect(tech.locator('[data-kind="cable"]')).toHaveCount(1)
  await noSideScroll(tech)

  const db = await officeClient()
  await expect.poll(async () => (await db.from('job_walk_print_marks').select('kind, label, note').eq('walk_id', walkId).order('created_at')).data)
    .toEqual([{ kind: 'device', label: 'Gate post', note: '' }, { kind: 'question', label: '', note: QUESTION }, { kind: 'cable', label: '', note: '' }])
  const { data: photo } = await db.from('job_walk_photos').select('original_path, markup').eq('walk_id', walkId).not('print_mark_id', 'is', null).single()
  expect(photo!.original_path).not.toBeNull()   // the original kept, the drawing saved as shapes
  expect((photo!.markup as { kind: string }[]).map((m) => m.kind)).toEqual(['arrow'])
})

// QA (LVE mobile and Surface rules): no sideways scroll, 44 px controls, 16 px text on phones, pinch zooms the print.
for (const size of [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 960 }]) {
  test(`the tech's Prints at ${size.width}×${size.height} touch`, async ({ browser }) => {
    const p = await (await browser.newContext({ viewport: size, hasTouch: true })).newPage()
    await p.goto('/login')
    await signInTech(p)
    await p.goto(`/my/walks/${walkId}`)
    const region = prints(p)
    await expect(p.getByTestId('sheet-viewer').and(p.locator('[data-zoom]'))).toBeVisible()
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
    const small = await region.locator('button:visible, select:visible, input:visible:not([type=file]):not([type=checkbox]), [role=tab]:visible')
      .evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { n: e.getAttribute('aria-label') ?? e.textContent?.trim(), h: r.height, w: r.width } })
        .filter((r) => r.h < 44 || r.w < 44))
    expect(small).toEqual([])
    // no button's words spill out of it into the next control ("Set scale" over "Camera views" on phones)
    expect(await region.locator('button:visible').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent?.trim()))).toEqual([])
    if (size.width < 768) {
      const tiny = await region.locator('button:visible, [role=tab]:visible, p:visible').evaluateAll((els) =>
        els.filter((e) => e.textContent?.trim() && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.textContent?.trim()))
      expect(tiny).toEqual([])
    }
    // two fingers on the print zoom it (CDP touch events: Playwright has no pinch)
    const viewer = p.getByTestId('sheet-viewer'), before = Number(await viewer.getAttribute('data-zoom'))
    await viewer.scrollIntoViewIfNeeded()
    const b = (await viewer.boundingBox())!, cx = b.x + b.width / 2, cy = b.y + b.height / 2
    const cdp = await p.context().newCDPSession(p)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number) => cdp.send('Input.dispatchTouchEvent', { type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] })
    await touch('touchStart', 30)
    for (const d of [50, 80, 110, 140]) await touch('touchMove', d)
    await touch('touchEnd', 140)
    await expect.poll(async () => Number(await viewer.getAttribute('data-zoom'))).toBeGreaterThan(before * 1.5)
    await p.context().close()
  })
}

test('the office sees the drawing, starts the estimate, and the takeoff shows the sheet with the walk markup', async ({ page }) => {
  test.setTimeout(150_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/walks/${walkId}`)
  await prints(page).locator('[data-kind="question"]').click()
  const card = page.getByTestId('walk-mark-card')
  await expect(card.getByLabel('Question for the office')).toHaveValue(QUESTION)
  await expect(card.getByRole('img', { name: 'Pin photo, marked up' })).toBeVisible()
  await card.getByRole('button', { name: 'Show original' }).click()
  await expect(card.getByRole('img', { name: 'Pin photo' })).toBeVisible()

  // a customer request's Start estimate converts the walk
  await page.goto('/requests')
  await page.getByRole('listitem').filter({ hasText: `Cameras ${run}` }).getByRole('button', { name: 'Start estimate' }).click()
  const db = await officeClient()
  await expect.poll(async () => (await db.from('customer_requests').select('estimate_id').eq('id', requestId).single()).data?.estimate_id).not.toBeNull()
  const { data: req } = await db.from('customer_requests').select('estimate_id').eq('id', requestId).single()
  await page.goto(`/estimates/${req!.estimate_id}`)
  await page.getByRole('tab', { name: 'Takeoff' }).click()
  await expect(page.getByTestId('sheet-viewer').and(page.locator('[data-zoom]'))).toBeVisible()
  await expect(page.getByLabel(/Walk markup \(3\)/)).toBeChecked()
  const layer = page.locator('[data-walk-reference]')
  await expect(layer.locator('[data-kind="device"]')).toHaveCount(1)
  await expect(layer.locator('[data-kind="question"]')).toHaveCount(1)
  await expect(layer.locator('[data-kind="cable"]')).toHaveCount(1)
  await expect(layer.locator('[data-cone]')).toHaveCount(1)
  await page.getByLabel(/Walk markup/).uncheck()
  await expect(layer).toHaveCount(0)
  const { count } = await db.from('takeoff_marks').select('id', { count: 'exact', head: true })
    .eq('version_id', (await db.from('estimates').select('current_version_id').eq('id', req!.estimate_id!).single()).data!.current_version_id!)
  expect(count).toBe(0)   // a reference, not a count
})
