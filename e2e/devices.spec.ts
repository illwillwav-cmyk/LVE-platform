import { execSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import ExcelJS from 'exceljs'
import type { Database } from '@/lib/database.types'
import { importPlan } from '@/lib/takeoff/render-plan'
import { sheetPath } from '@/lib/takeoff/sheet-images'
import { signIn, signInTech } from './helpers'

// Slice 7: the device registry, from the tech's phone to the office's schedule. One serial file, wiped afterwards.
test.describe.configure({ mode: 'serial' })
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}
// Arizona's today plus 36 months, clamped to the month's end, as warrantyEnds works it out.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const in36Months = (() => {
  const [y, m, d] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y + 3, m, 0)).getUTCDate()
  return `${y + 3}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
})()

// A draft estimate at the site with one Dome camera line; with `sheet`, its markers on a sheet of that name.
async function seedEstimate(db: Db, a: { title: string; customerId: string; siteId: string; itemId: string; quantity: number; sheet?: { name: string; points: [number, number][] } }) {
  const estimateId = ok(await db.rpc('create_estimate', { p_title: a.title, p_customer_id: a.customerId, p_property_id: a.siteId }))
  const versionId = ok(await db.from('estimates').select('current_version_id').eq('id', estimateId).single()).current_version_id!
  const sectionId = ok(await db.from('estimate_sections').select('id').eq('version_id', versionId).order('sort_order').limit(1).single()).id
  const line = ok(await db.from('estimate_lines').insert({
    version_id: versionId, section_id: sectionId, item_id: a.itemId, device_type: 'camera', description: 'Dome camera', unit: 'ea',
    measure: 'count', quantity: a.quantity, unit_cost_cents: 18950, labour_hours_per_unit: 1.5, sort_order: 1,
  }).select('id').single())
  if (a.sheet) {
    const blank = readFileSync('e2e/fixtures/blank.png')
    const g = { view: [0, 0, 3456, 2592] as [number, number, number, number], rotate: 0 as const, userUnit: 1 }
    const id = crypto.randomUUID()
    for (const level of [0, 'thumb'] as const) ok(await db.storage.from('drawings').upload(sheetPath(estimateId, id, level), blank, { contentType: 'image/png' }))
    const sheetId = ok(await db.rpc('add_sheet', {
      p_id: id, p_estimate_id: estimateId, p_file_name: 'takeoff-set.pdf', p_size_bytes: statSync('e2e/fixtures/takeoff-set.pdf').size, p_page_count: 1,
      p_page_no: 1, p_name: a.sheet.name, p_page_box: g.view, p_page_rotate: 0, p_user_unit: 1, p_images: { tile: 1024, levels: [importPlan(g).levels[0]] } as never,
    }))
    for (const p of a.sheet.points) ok(await db.from('takeoff_marks').insert({ version_id: versionId, line_id: line.id, sheet_id: sheetId, points: [p] }).select())
  }
  return estimateId
}

// The office accepts the estimate into a job and puts Dev Tech on its General task. Returns the job's path and number.
async function accept(page: Page, estimateId: string): Promise<{ path: string; number: string }> {
  await page.goto(`/estimates/${estimateId}`)
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue(/^J-\d+$/)
  const number = await page.getByRole('dialog').getByLabel('Job number').inputValue()
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(`Accepted. Job ${number} created.`)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: number, exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const path = new URL(page.url()).pathname
  await page.goto(`${path}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  return { path, number }
}

test('devices: the tech records cameras by scan and by hand, the office keeps their history and downloads the schedule', async ({ page, browser }) => {
  test.setTimeout(420_000)
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const signed = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signed.error) throw signed.error
  const customerId = crypto.randomUUID(), siteId = crypto.randomUUID()
  ok(await db.from('customers').insert({ id: customerId, name: 'Device Dental' }).select())
  ok(await db.from('properties').insert({ id: siteId, customer_id: customerId, street1: '7 Device Way' }).select())
  const item = ok(await db.from('items').update({ warranty_months: 36 }).eq('name', 'Dome camera').select('id').single())
  const estA = await seedEstimate(db, { title: 'Lobby cameras', customerId, siteId, itemId: item.id, quantity: 2 })
  const estB = await seedEstimate(db, { title: 'Level 2 cameras', customerId, siteId, itemId: item.id, quantity: 2,
    sheet: { name: 'E-201 Level 2', points: [[400, 2000], [1200, 900]] } })

  await page.goto('/login')
  await signIn(page)
  const jobA = await accept(page, estA)

  // The office records the site's PoE switch: Add device suggests SW-01
  await page.goto(`/sites/${siteId}?tab=devices`)
  await expect(page.getByText('No devices are recorded at this site yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Add device' }).click()
  const add = page.getByRole('dialog')
  await add.getByLabel('Type').selectOption({ label: 'PoE switch' })
  await expect(add.getByLabel('Label')).toHaveValue('SW-01')
  await add.getByLabel('Location').fill('IDF 1')
  await add.getByRole('button', { name: 'Save device' }).click()
  await expect(add).toBeHidden()
  await expect(page.locator('tr[data-device="SW-01"]')).toContainText('IDF 1')

  // The tech, on a phone with a camera; every network answer is kept for the money check at the end
  const api = new URL('/rest/v1/', process.env.NEXT_PUBLIC_SUPABASE_URL!).href
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, permissions: ['camera'] })
  // the stub stands in for the browser's own detector: every frame reads as one label with both codes on it
  await phone.addInitScript(() => {
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
      async detect() { return [{ rawValue: 'SN=ACCC8E0001 MAC=00408C000001' }] }
    }
  })
  const tech = await phone.newPage()
  const seen: { table: string; body: string }[] = []
  tech.on('response', async (res) => {
    if (!res.url().startsWith(api) || res.request().method() === 'OPTIONS') return
    seen.push({ table: new URL(res.url()).pathname.slice('/rest/v1/'.length), body: await res.text().catch(() => '') })
  })
  await tech.goto('/login')
  await signInTech(tech)

  // 1. Expected list
  await tech.goto(`/my${jobA.path}`)
  await tech.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: /^Devices/ }).click()
  await expect(tech).toHaveURL(/view=devices/)
  await expect(tech.getByText('0 of 2 recorded')).toBeVisible()
  await expect(tech.getByRole('heading', { name: /Dome camera · 0 of 2/ })).toBeVisible()
  await expect(tech.getByRole('button', { name: 'Record device' })).toHaveCount(2)
  await noSideScroll(tech, 'Devices tab')

  // 2. Scan path
  await tech.getByRole('button', { name: 'Record device' }).first().click()
  let sheet = tech.getByRole('dialog', { name: 'Record device' })
  await expect(sheet.getByLabel('Label')).toHaveValue('CAM-01')
  await sheet.getByRole('button', { name: 'Scan serial' }).click()
  await expect(sheet.getByLabel('Serial', { exact: true })).toHaveValue('ACCC8E0001')
  await sheet.getByRole('button', { name: 'Scan MAC' }).click()
  await expect(sheet.getByLabel('MAC', { exact: true })).toHaveValue('00:40:8C:00:00:01')
  await sheet.getByLabel('Location').fill('Lobby')
  await sheet.getByLabel('Switch').selectOption({ label: 'SW-01' })
  await sheet.getByLabel('Port', { exact: true }).fill('14')
  await sheet.getByLabel('VLAN').fill('20')
  await noSideScroll(tech, 'device sheet')
  await sheet.getByRole('button', { name: 'Save and record next' }).click()
  sheet = tech.getByRole('dialog', { name: 'Record device' })
  await expect(sheet.getByLabel('Label')).toHaveValue('CAM-02')
  await expect(sheet.getByLabel('Switch')).toHaveValue(/[0-9a-f-]{36}/)
  await expect(sheet.getByLabel('Switch').locator('option:checked')).toHaveText('SW-01')
  await expect(sheet.getByLabel('Port', { exact: true })).toHaveValue('15')
  await expect(sheet.getByLabel('VLAN')).toHaveValue('20')

  // 3. Typed path: the same serial in another case is refused in plain words; a bad MAC too
  await sheet.getByLabel('Location').fill('Reception')
  await sheet.getByLabel('Serial', { exact: true }).fill('accc8e0001')
  await sheet.getByRole('button', { name: 'Save device' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('This serial is already recorded on another device. Check the label, or ask the office.')
  await sheet.getByLabel('Serial', { exact: true }).fill('ACCC8E0002')
  await sheet.getByLabel('MAC', { exact: true }).fill('zz')
  await sheet.getByLabel('Location').click()   // leaves the MAC box
  await expect(sheet.getByText('That MAC address isn\'t valid. Use 12 letters and numbers, like 00:40:8C:12:34:56.')).toBeVisible()
  await sheet.getByLabel('MAC', { exact: true }).fill('00408c000002')
  await sheet.getByRole('button', { name: 'Save device' }).click()
  await expect(sheet).toBeHidden()
  await expect(tech.getByText('2 of 2 recorded')).toBeVisible()
  await expect(tech.getByRole('button', { name: 'Record device' })).toHaveCount(0)
  await expect(tech.getByRole('button', { name: /^Edit CAM-01/ })).toContainText('…0001 · SW-01 · 14')
  await expect(tech.getByRole('button', { name: /^Edit CAM-02/ })).toContainText('…0002 · SW-01 · 15')

  // The polyfill's ZXing file comes from LVE itself, never a CDN, when the browser has no detector of its own
  const bare = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, permissions: ['camera'] })
  await bare.addInitScript(() => { delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector })
  const scan = await bare.newPage()
  const outside: string[] = []
  scan.on('request', (r) => { if (/jsdelivr|unpkg/.test(r.url())) outside.push(r.url()) })
  await scan.goto('/login')
  await signInTech(scan)
  await scan.goto(`/my${jobA.path}?view=devices&sheet=device`)
  const wasm = scan.waitForResponse((r) => new URL(r.url()).pathname === '/zxing_reader-3.1.8.wasm')
  await scan.getByRole('dialog', { name: 'Record device' }).getByRole('button', { name: 'Scan serial' }).click()
  expect((await wasm).status()).toBe(200)
  expect(new URL((await wasm).url()).origin).toBe(new URL(scan.url()).origin)
  expect(outside).toEqual([])
  await bare.close()

  // 4. Office: the site's devices, warranty, history, a replacement
  await page.goto(`/sites/${siteId}?tab=devices`)
  for (const [label, port] of [['CAM-01', '14'], ['CAM-02', '15']]) {
    const row = page.locator(`tr[data-device="${label}"]`)
    await expect(row).toContainText(`SW-01 / ${port}`)
    await expect(row).toContainText(in36Months)
    await expect(row).toContainText(jobA.number)
  }
  await page.locator('tr[data-device="CAM-01"]').getByRole('button', { name: 'CAM-01' }).click()
  let dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'CAM-01' })).toBeVisible()
  await expect(dialog.getByText(new RegExp(`Installed ${today} by Dev Tech on ${jobA.number}`))).toBeVisible()
  await dialog.getByLabel('Kind').selectOption({ label: 'Serviced' })
  await dialog.getByLabel('What happened').fill('cleaned lens')
  await dialog.getByRole('button', { name: 'Add entry' }).click()
  await expect(dialog.getByText('Serviced · cleaned lens')).toBeVisible()
  await dialog.getByRole('button', { name: 'Mark replaced' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Replace CAM-01' })).toBeVisible()
  await expect(dialog.getByLabel('Port', { exact: true })).toHaveValue('14')
  await expect(dialog.getByLabel('Serial', { exact: true })).toHaveValue('')
  await dialog.getByLabel('Serial', { exact: true }).fill('ACCC8E0009')
  await dialog.getByRole('button', { name: 'Save device' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('tr[data-device="CAM-01"]')).toHaveCount(1)
  await expect(page.locator('tr[data-device="CAM-01"]')).toContainText('ACCC8E0009')
  await page.getByRole('button', { name: 'Show removed (1)' }).click()
  await expect(page.locator('tr[data-device="CAM-01"]').filter({ hasText: 'replaced' })).toContainText('ACCC8E0001')
  // the old one's history says what replaced it
  await page.locator('tr[data-device="CAM-01"]').filter({ hasText: 'replaced' }).getByRole('button', { name: 'CAM-01' }).click()
  await expect(page.getByRole('dialog').getByText('Replaced · Replaced by CAM-01')).toBeVisible()
  await page.keyboard.press('Escape')

  // The job page's line, and its link filters the tab to the job
  await page.goto(jobA.path)
  await page.getByRole('link', { name: 'Devices: 2 of 2 recorded' }).click()
  await expect(page).toHaveURL(new RegExp(`/sites/${siteId}\\?tab=devices&job=`))
  await expect(page.getByText(`Showing ${jobA.number} only`)).toBeVisible()
  await expect(page.locator('tr[data-device="SW-01"]')).toHaveCount(0)
  await noSideScroll(page, 'office site devices')

  // 5. The schedule: Excel with both cameras on the Cameras sheet, a PDF, and a tech gets 403
  await page.goto(`/sites/${siteId}?tab=devices`)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download schedule (Excel)' }).click()
  const file = await (await download).path()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(file)
  const cams = wb.getWorksheet('Cameras')!
  expect(cams).toBeTruthy()
  const rows = cams.getSheetValues().slice(2).map((r) => (r as unknown[]).slice(1).map((v) => String(v ?? '')))
  const header = (cams.getRow(1).values as unknown[]).slice(1)
  const at = (h: string) => header.indexOf(h)
  expect(rows.map((r) => [r[at('Label')], r[at('Switch')], r[at('Port')]])).toEqual([['CAM-01', 'SW-01', '14'], ['CAM-02', 'SW-01', '15']])
  expect(wb.getWorksheet('PoE switches')).toBeTruthy()
  const pdfHref = await page.getByRole('link', { name: 'Download schedule (PDF)' }).getAttribute('href')
  const pdf = await page.request.get(pdfHref!)
  expect(pdf.status()).toBe(200)
  expect(pdf.headers()['content-type']).toBe('application/pdf')
  expect(pdf.headers()['content-disposition']).toBe('attachment; filename="Device schedule 7 Device Way.pdf"')
  expect((await tech.request.get(pdfHref!)).status()).toBe(403)

  // 6. From the prints: a second job at the site, its two markers on "E-201 Level 2"
  const jobB = await accept(page, estB)
  await page.goto(jobB.path)
  await page.getByRole('button', { name: 'Load devices from the prints' }).click()
  await expect(page.getByRole('link', { name: 'Devices: 0 of 2 recorded · from the prints' })).toBeVisible()
  await tech.goto(`/my${jobB.path}?view=devices`)
  await expect(tech.getByText('0 of 2 recorded')).toBeVisible()
  // CAM-01 and CAM-02 are taken at the site; the marker higher on the sheet comes first
  await expect(tech.getByText('CAM-03 · E-201 Level 2')).toBeVisible()
  await expect(tech.getByText('CAM-04 · E-201 Level 2')).toBeVisible()
  await tech.getByRole('button', { name: 'Record device' }).first().click()
  sheet = tech.getByRole('dialog', { name: 'Record device' })
  await expect(sheet.getByLabel('Label')).toHaveValue('CAM-03')
  await expect(sheet.getByLabel('Location')).toHaveValue('E-201 Level 2')
  await sheet.getByRole('button', { name: 'Close' }).first().click()
  await expect(sheet).toBeHidden()
  // the earlier job's cameras are under Already at this site
  await tech.getByText(/^Already at this site \(\d+\)$/).click()
  await expect(tech.getByText('CAM-02 · Reception')).toBeVisible()
  await noSideScroll(tech, 'Devices tab from the prints')

  // 7. The wall: nothing the tech loaded names money
  const moneyKey = /(^|_)(cost|price|cents|markup|margin|sell|rate|budget|total)(_|$)/
  const keysOf = (v: unknown): string[] => Array.isArray(v) ? v.flatMap(keysOf)
    : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []
  expect(seen.some((s) => s.table === 'devices')).toBe(true)
  for (const { table, body } of seen) {
    expect.soft(table, `a tech request went to ${table}`).not.toMatch(/^(estimate\w*|job_baseline|items|assemblies|proposals|takeoff\w*)$/)
    let json: unknown = null
    try { json = JSON.parse(body) } catch { /* not JSON */ }
    expect.soft(keysOf(json).filter((k) => moneyKey.test(k) && !(table === 'tasks' && k === 'progress_total')), `money keys from ${table}`).toEqual([])
  }
  await phone.close()
})
