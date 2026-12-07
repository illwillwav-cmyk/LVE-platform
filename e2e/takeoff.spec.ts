import { expect, test, type Page } from '@playwright/test'
import { fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { formatCents } from '@/lib/money'
import { priceEstimate } from '@/lib/pricing'
import { fitView, pageToScreen, screenToPage, type Pt } from '@/lib/takeoff/geometry'
import { importPlan } from '@/lib/takeoff/render-plan'
import { expectCellLocked } from './helpers'
import { clickPage, E, expectSaved, importFixture, O, openTakeoff, P2, seedTakeoff, settledView } from './takeoff-helpers'

test('picks sheets out of a drawing set, imports them, and deletes the drawing again', async ({ page }) => {
  test.setTimeout(180_000); const s = await seedTakeoff({ drawing: false }); await openTakeoff(page, s.estimateId)
  await expect(page.getByText('No drawings yet.')).toBeVisible()
  await page.getByLabel('Add drawings').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await expect(page.getByText('notes.txt is not a PDF.')).toBeVisible()
  await page.getByLabel('Add drawings').setInputFiles('e2e/fixtures/takeoff-set.pdf')
  const dialog = page.getByRole('dialog'); await expect(dialog.getByText('3 pages')).toBeVisible()
  await dialog.getByLabel('Find sheets').fill('e-103'); await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await dialog.getByLabel('Find sheets').fill(''); const importButton = (n: string) => dialog.getByRole('button', { name: `Import ${n}` })
  await dialog.getByRole('button', { name: 'Select all' }).click(); await expect(importButton('3 sheets')).toBeVisible()
  await dialog.getByRole('button', { name: 'Clear' }).click(); await dialog.getByRole('checkbox', { name: 'E-101' }).click()
  await dialog.getByRole('checkbox', { name: 'E-103' }).click({ modifiers: ['Shift'] }); await expect(importButton('3 sheets')).toBeVisible()   // range select
  await dialog.getByRole('button', { name: 'Clear' }).click(); await dialog.getByRole('checkbox', { name: 'E-101' }).check()
  await importButton('1 sheet').click(); await expect(dialog.getByText(/of 114 images/)).toBeVisible(); await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(async () => (await s.db.storage.from('drawings').list(s.estimateId)).data).toEqual([])        // a cancelled sheet leaves nothing behind
  await dialog.getByRole('button', { name: 'Clear' }).click(); await dialog.getByRole('checkbox', { name: 'E-102' }).check(); await dialog.getByRole('checkbox', { name: 'E-103' }).check()
  await dialog.getByRole('button', { name: 'Import 2 sheets' }).click(); await expect(dialog).toBeHidden({ timeout: 150_000 })
  await expect(page.getByRole('button', { name: 'E-102', exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'E-103', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'E-101', exact: true })).toHaveCount(0)                          // not ticked, not imported
  const { data: sheets } = await s.db.from('takeoff_sheets').select('*, takeoff_drawings!inner(estimate_id, file_name, page_count)').eq('takeoff_drawings.estimate_id', s.estimateId).order('page_no')
  expect(sheets!.map((r) => [r.page_no, r.name, r.page_rotate, r.page_box])).toEqual([[2, 'E-102', 90, [0, 0, 3456, 2592]], [3, 'E-103', 0, [100, 100, 1324, 892]]])
  expect(sheets![0].images).toEqual(importPlan(P2)); expect(sheets![0].takeoff_drawings.page_count).toBe(3)
  expect((await s.db.storage.from('drawings').list(`${s.estimateId}/${sheets![0].id}/2`)).data).toHaveLength(88)   // the turned E-size page: 8 x 11 tiles at the top level
  await page.getByLabel('Add drawings').setInputFiles('e2e/fixtures/takeoff-set.pdf')                              // the same file again: adding a sheet later
  await expect(dialog.getByRole('checkbox', { name: 'E-102' })).toBeDisabled(); await expect(dialog.getByRole('checkbox', { name: 'E-101' })).toBeEnabled()
  await page.keyboard.press('Escape')
  page.once('dialog', (d) => { expect(d.message()).toContain('Its 2 sheets and 0 marks'); d.accept() })
  await page.getByRole('button', { name: 'takeoff-set.pdf options' }).click(); await page.getByRole('menuitem', { name: 'Delete drawing' }).click()
  await expect(page.getByText('No drawings yet.')).toBeVisible()
  await expect.poll(async () => (await s.db.storage.from('drawings').list(s.estimateId)).data).toEqual([])
})

test('a sheet opens fitted, zoom keeps the point under the cursor, and PDF.js is never loaded to view it', async ({ page }) => {
  const requests: string[] = []; page.on('request', (r) => requests.push(r.url()))
  const s = await seedTakeoff(); const viewer = await openTakeoff(page, s.estimateId)
  const box = (await viewer.boundingBox())!
  const fit = fitView(E, 0, box.width, box.height)
  await expect.poll(async () => (await settledView(page)).zoom).toBeCloseTo(fit.zoom, 4)
  await expect(page.getByText('100%')).toBeVisible()
  const before = screenToPage([400, 300], E, await settledView(page))
  await page.mouse.move(box.x + 400, box.y + 300); await page.mouse.wheel(0, -600)
  await expect.poll(async () => (await settledView(page)).zoom).toBeGreaterThan(fit.zoom * 2)
  const after = screenToPage([400, 300], E, await settledView(page))
  expect(Math.abs(after[0] - before[0])).toBeLessThan(1); expect(Math.abs(after[1] - before[1])).toBeLessThan(1)
  await page.getByRole('button', { name: 'Fit' }).click(); await expect.poll(async () => (await settledView(page)).zoom).toBeCloseTo(fit.zoom, 4)
  expect(requests.filter((u) => /pdf\.worker|\.pdf(\?|$)/.test(u))).toEqual([]) })
test('the second sheet keeps its own quarter turn out of the view, and Rotate is remembered', async ({ page }) => {
  const s = await seedTakeoff(); await openTakeoff(page, s.estimateId)
  await page.getByRole('button', { name: 'E-102', exact: true }).click(); await expect.poll(async () => (await settledView(page)).rotation).toBe(0)   // its own /Rotate 90 is in P2, not in the view
  await page.getByRole('button', { name: 'Rotate' }).click(); await expect.poll(async () => (await settledView(page)).rotation).toBe(90)
  await expectSaved(page); await page.reload(); await page.getByRole('tab', { name: 'Takeoff' }).click()
  await page.getByRole('button', { name: 'E-102', exact: true }).click(); await expect.poll(async () => (await settledView(page)).rotation).toBe(90) })
test('an imported sheet is drawn where page space says it is, turned page and tiles included', async ({ page }) => {   // Review Focus 1 and 6
  test.setTimeout(180_000); const s = await seedTakeoff({ drawing: false }); const viewer = await openTakeoff(page, s.estimateId)
  const fetched: string[] = []; page.on('request', (r) => { if (r.url().includes('/object/sign/drawings/')) fetched.push(new URL(r.url()).pathname) })
  await importFixture(page, ['E-102']); const box = (await viewer.boundingBox())!
  const shot = async (p: Pt) => { const [x, y] = pageToScreen(p, P2, await settledView(page))                     // a 10 px square of the screen around page point p
    return (await page.screenshot({ clip: { x: Math.round(box.x + x) - 5, y: Math.round(box.y + y) - 5, width: 10, height: 10 } })).toString('base64') }
  expect(await shot([500, 500])).not.toBe(await shot([600, 900]))                                                  // the fixture's cross against empty paper, at fit zoom (overview)
  expect(await shot([900, 900])).not.toBe(await shot([600, 900]))                                                  // the Bluebeam-style markup (an annotation) was drawn into the stored image
  expect(fetched.filter((u) => !u.endsWith('/thumb'))).toEqual([expect.stringMatching(/\/0\/0_0$/)])                 // at fit the sheet costs one overview and no tiles
  await page.getByRole('button', { name: 'Rotate' }).click(); await expect.poll(async () => (await settledView(page)).rotation).toBe(90)
  const at = pageToScreen([500, 500], P2, await settledView(page)); await page.mouse.move(box.x + at[0], box.y + at[1])
  while ((await settledView(page)).zoom < 1.6) { await page.mouse.wheel(0, -200); await page.waitForTimeout(250) }   // past 1.5 px per unit: the top tile level, the cross still under the cursor
  await expect(viewer.locator('img[data-tile]').first()).toBeVisible(); await page.waitForLoadState('networkidle')
  expect(await shot([500, 500])).not.toBe(await shot([530, 530])); expect(await shot([470, 530])).toBe(await shot([530, 530])) })   // 30 units off the cross is empty paper
test('sets a sheet scale from the standard list and from two points', async ({ page }) => {
  const s = await seedTakeoff(); await openTakeoff(page, s.estimateId); const dialog = page.getByRole('dialog')
  const scaleOf = async (sheetId: string) => (await s.db.from('takeoff_sheet_states').select('ft_per_pt').eq('version_id', s.versionId).eq('sheet_id', sheetId).maybeSingle()).data?.ft_per_pt
  await page.getByRole('button', { name: 'No scale' }).click()
  await dialog.getByLabel('Standard scale').selectOption({ label: '1/8" = 1\'-0"' }); await dialog.getByRole('button', { name: 'Save scale' }).click()
  await expect(page.getByRole('button', { name: '1/8" = 1\'-0"' })).toBeVisible(); await expectSaved(page)
  expect(await scaleOf(s.sheetIds[0])).toBe(0.11111111)
  await page.getByRole('button', { name: 'E-103', exact: true }).click()                // media box not at the origin; a scale is per sheet
  await page.getByRole('button', { name: 'No scale' }).click(); await dialog.getByRole('button', { name: 'Pick two points' }).click()
  await clickPage(page, [400, 400], O); await clickPage(page, [1300, 400], O)           // the fixture's 100 ft line on page 3
  await dialog.getByLabel('Distance').fill('ten'); await dialog.getByRole('button', { name: 'Save scale' }).click()
  await expect(dialog.getByText(/Enter feet/)).toBeVisible()
  await dialog.getByLabel('Distance').fill("100'"); await dialog.getByRole('button', { name: 'Save scale' }).click(); await expectSaved(page)
  const got = (await scaleOf(s.sheetIds[2]))!; expect(got).toBeGreaterThan(0.1105); expect(got).toBeLessThan(0.1117) })   // a click lands within a pixel of the point

const domeRowOf = (page: Page) => page.getByRole('option', { name: /^Dome camera/ })
// The centre of the n-th marker on screen.
const markCentreOf = async (page: Page, n: number) => {
  const b = (await page.locator('[data-mark-id]').nth(n).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
test('counts devices on two sheets without losing the active item', async ({ page }) => {
  const domeRow = domeRowOf(page), markCentre = (n: number) => markCentreOf(page, n)
  const s = await seedTakeoff(); const viewer = await openTakeoff(page, s.estimateId); const box = (await viewer.boundingBox())!
  await page.keyboard.press('1'); await expect(domeRow).toHaveAttribute('aria-selected', 'true')    // no click on the viewer first: keys are window-level
  await clickPage(page, [500, 500]); await clickPage(page, [700, 500])
  await expect(domeRow).toContainText('2 ea'); await expectSaved(page)
  const { sections, settings } = toPricingInput(await fetchEstimateData(s.db, s.estimateId))        // the totals bar follows every click
  await expect(page.getByLabel('Estimate totals')).toContainText(`Total ${formatCents(priceEstimate(sections, settings).totalCents)}`)
  const want = pageToScreen([500, 500], E, await settledView(page)); const got = await markCentre(0)               // Review Focus 1
  expect(Math.abs(got.x - box.x - want[0])).toBeLessThan(1.5); expect(Math.abs(got.y - box.y - want[1])).toBeLessThan(1.5)
  await expect(page.getByLabel('Dome camera marker')).toHaveCount(2)
  await page.getByRole('button', { name: 'E-102', exact: true }).click()                                             // the rotated sheet
  await expect(domeRow).toHaveAttribute('aria-selected', 'true')
  await clickPage(page, [500, 500], P2); await expect(domeRow).toContainText('3 ea'); await expect(domeRow).toContainText('on this sheet: 1')
  const want2 = pageToScreen([500, 500], P2, await settledView(page)); const got2 = await markCentre(0)
  expect(Math.abs(got2.x - box.x - want2[0])).toBeLessThan(1.5); expect(Math.abs(got2.y - box.y - want2[1])).toBeLessThan(1.5)
  const z0 = (await settledView(page)).zoom; await page.mouse.move(box.x + 300, box.y + 300); await page.mouse.wheel(0, -400)   // zoomed in: still on its point
  await expect.poll(async () => (await settledView(page)).zoom).toBeGreaterThan(z0 * 1.5)
  // Against the point the click stored: the click itself lands on a whole pixel, up to a pixel off [500, 500] at fit zoom, and zooming in would magnify that.
  const stored = (await s.db.from('takeoff_marks').select('points').eq('sheet_id', s.sheetIds[1]).single()).data!.points as Pt[]
  const want3 = pageToScreen(stored[0], P2, await settledView(page)); const got3 = await markCentre(0)
  expect(Math.abs(got3.x - box.x - want3[0])).toBeLessThan(1.5); expect(Math.abs(got3.y - box.y - want3[1])).toBeLessThan(1.5)
  await page.keyboard.press('ControlOrMeta+z'); await expect(domeRow).toContainText('2 ea')                          // undo
  await page.getByRole('button', { name: 'E-101', exact: true }).click(); await page.locator('[data-mark-id]').first().click(); await page.keyboard.press('Delete')
  await expect(domeRow).toContainText('1 ea'); await page.keyboard.press('ControlOrMeta+z'); await expect(domeRow).toContainText('2 ea')
  await expectSaved(page); await page.reload(); await page.getByRole('tab', { name: 'Takeoff' }).click(); await expect(page.locator('[data-mark-id]')).toHaveCount(2) })
test('adds a line from the catalogue in the palette and counts on it', async ({ page }) => {
  const s = await seedTakeoff(); await openTakeoff(page, s.estimateId)
  await page.getByRole('listbox').locator('..').getByRole('button', { name: 'Add line' }).click()
  await page.getByPlaceholder(/Add item, assembly/).fill('dome'); await page.keyboard.press('Enter')
  const added = page.getByRole('option', { name: /^Dome camera/ }).nth(1)
  await expect(added).toHaveAttribute('aria-selected', 'true'); await expect(added).toContainText('0 ea')
  await clickPage(page, [900, 900]); await expect(added).toContainText('1 ea') })
test('a dragged marker moves and Ctrl+Z puts it back; a failed save is skipped by undo; a second window keeps both sets', async ({ page, browser }) => {
  const s = await seedTakeoff({ domes: [[500, 500]] }); const viewer = await openTakeoff(page, s.estimateId); const box = (await viewer.boundingBox())!
  const stored = async () => (await s.db.from('takeoff_marks').select('points').eq('version_id', s.versionId).order('created_at')).data!.map((r) => r.points as Pt[])
  const marker = page.locator('[data-mark-id]'); await expect(marker).toHaveCount(1)
  await marker.click(); await expect(domeRowOf(page)).toHaveAttribute('aria-selected', 'true')                      // selected, and its line made active
  const from = await markCentreOf(page, 0), to = pageToScreen([800, 800], E, await settledView(page))
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 8 }); await page.mouse.up()
  await expectSaved(page)
  await expect.poll(async () => { const [[p]] = await stored(); return Math.hypot(p[0] - 800, p[1] - 800) }).toBeLessThan(5)
  await page.keyboard.press('ControlOrMeta+z'); await expect.poll(stored).toEqual([[[500, 500]]])                    // the move undone, to the exact point
  await clickPage(page, [1500, 1500]); await expect(marker).toHaveCount(2); await expectSaved(page)
  await page.route('**/rest/v1/takeoff_marks*', (route) => route.fulfill({ status: 500, json: { message: 'the test broke this' } }))   // the database is down
  await clickPage(page, [2000, 1500]); await expect(page.getByText('Couldn’t save — your change was undone')).toBeVisible()
  await expect(marker).toHaveCount(2); await page.unroute('**/rest/v1/takeoff_marks*')
  await page.keyboard.press('ControlOrMeta+z'); await expect(marker).toHaveCount(1)                                   // undoes the marker before the failed one
  await expectSaved(page); expect(await stored()).toEqual([[[500, 500]]])
  // Another window on the same sheet (the one seeded office login, signed in again): each places one; on reload both see all three.
  const other = await browser.newContext(); const page2 = await other.newPage(); await openTakeoff(page2, s.estimateId)
  await page2.keyboard.press('1'); await clickPage(page2, [1000, 2000]); await expect(page2.locator('[data-mark-id]')).toHaveCount(2); await expectSaved(page2)
  await clickPage(page, [2500, 1500]); await expect(marker).toHaveCount(2); await expectSaved(page)
  for (const p of [page, page2]) { await p.reload(); await p.getByRole('tab', { name: 'Takeoff' }).click(); await expect(p.locator('[data-mark-id]')).toHaveCount(3) }
  await other.close() })
test('measures a cable run in feet, and refuses to measure on a sheet with no scale', async ({ page }) => {
  const cableRow = page.getByRole('option', { name: /^Cat6 plenum/ })
  const s = await seedTakeoff({ scale: true }); await openTakeoff(page, s.estimateId)     // sheet 1 at 1/8" = 1'-0"
  await page.keyboard.press('2'); await expect(cableRow).toHaveAttribute('aria-selected', 'true')
  await clickPage(page, [300, 400]); await clickPage(page, [1200, 400]); await page.keyboard.press('Enter')   // 900 units is 100 ft
  await expect(cableRow).toContainText('1 runs'); await expect(page.locator('polyline[data-mark-id]')).toHaveCount(1); await expectSaved(page)
  const feet = (await s.db.from('estimate_lines').select('quantity').eq('id', s.cableId).single()).data!.quantity
  expect(Math.abs(feet - 100)).toBeLessThan(1)                                             // a click lands within a pixel
  await expect(page.getByLabel(/^Cat6 plenum run, \d+(\.\d+)? ft$/)).toHaveCount(1)
  await page.getByRole('button', { name: 'E-102', exact: true }).click(); await expect(page.getByRole('button', { name: 'No scale' })).toBeVisible()
  await clickPage(page, [300, 400], P2); await expect(page.getByText("Set this sheet's scale before measuring on it.")).toBeVisible()
  await clickPage(page, [1200, 400], P2); await page.keyboard.press('Enter'); await expect(page.locator('polyline[data-mark-id]')).toHaveCount(0)
  await expect(cableRow).toContainText('1 runs') })
test('a run can end on a device already counted, keeping the run and the active line', async ({ page }) => {
  const cableRow = page.getByRole('option', { name: /^Cat6 plenum/ })
  const s = await seedTakeoff({ scale: true, domes: [[1200, 400]] }); await openTakeoff(page, s.estimateId)
  await page.keyboard.press('2'); await clickPage(page, [300, 400]); await clickPage(page, [1200, 400])   // the last click is on the dome
  await expect(cableRow).toHaveAttribute('aria-selected', 'true'); await page.keyboard.press('Enter')
  await expect(page.locator('polyline[data-mark-id]')).toHaveCount(1); await expect(cableRow).toContainText('1 runs'); await expectSaved(page) })
test('the Lines tab shows takeoff quantities and will not let them be typed over', async ({ page }) => {   // Review Focus 5
  const s = await seedTakeoff({ domes: [[500, 500], [700, 500]] }); await openTakeoff(page, s.estimateId)
  await page.getByRole('tab', { name: 'Lines' }).click()
  const dome = page.getByRole('row', { name: /Dome camera/ })
  await expectCellLocked(page, dome.locator('[col-id="quantity"]'))
  await expect(dome.getByRole('button', { name: /From takeoff: 2 marks on 1 sheet/ })).toBeVisible()
  await page.getByRole('row', { name: /Cat6/ }).locator('[col-id="run_count"]').dblclick(); await expect(page.locator('.ag-cell-inline-editing')).toHaveCount(1)
  await page.keyboard.press('Escape')
  page.once('dialog', (d) => { expect(d.message()).toContain('Their 2 marks on the drawings are removed too.'); d.dismiss() })
  await page.getByRole('button', { name: 'Delete section' }).click()                                // dismissed, nothing is deleted
  await expect(dome).toBeVisible()
  page.once('dialog', (d) => { expect(d.message()).toContain('This line has 2 marks on the drawings.'); d.dismiss() })
  await dome.getByRole('button', { name: 'Delete line' }).click()                                    // dismissed, the line stays
  await expect(dome).toBeVisible()
  await dome.getByRole('button', { name: /From takeoff/ }).click()
  await expect(domeRowOf(page)).toHaveAttribute('aria-selected', 'true') })
test('a sent version keeps its takeoff, and the revision carries it on', async ({ page }) => {             // Review Focus 4
  const domeRow = domeRowOf(page)
  const s = await seedTakeoff({ domes: [[500, 500], [700, 500]] }); await openTakeoff(page, s.estimateId)
  await page.getByRole('tab', { name: 'Proposal' }).click(); await page.getByRole('button', { name: 'Lock and download' }).click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  await page.getByRole('tab', { name: 'Takeoff' }).click(); await expect(page.locator('[data-mark-id]')).toHaveCount(2)
  await page.keyboard.press('1'); await clickPage(page, [900, 900]); await page.waitForTimeout(500)
  await expect(page.locator('[data-mark-id]')).toHaveCount(2)                                       // nothing placed on a locked version
  await expect(page.getByLabel('Add drawings')).toHaveCount(0)
  await page.getByRole('button', { name: 'Revise' }).click(); await expect(page.getByLabel('Version').locator('option:checked')).toContainText('v2')
  await page.getByRole('tab', { name: 'Takeoff' }).click(); await page.keyboard.press('1'); await clickPage(page, [900, 900])
  await expect(domeRow).toContainText('3 ea'); await expectSaved(page)
  await page.getByLabel('Version').selectOption({ index: 1 }); await page.getByRole('tab', { name: 'Takeoff' }).click()   // newest first, so index 1 is v1
  await expect(domeRow).toContainText('2 ea') })

test('a marker dropped before the last move has drawn is saved where it was dropped', async ({ page }) => {
  const s = await seedTakeoff({ domes: [[500, 500]] }); await openTakeoff(page, s.estimateId)
  const marker = page.locator('[data-mark-id]'); await marker.click(); await expect(domeRowOf(page)).toHaveAttribute('aria-selected', 'true')
  const from = await markCentreOf(page, 0)
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 })
  const to = pageToScreen([900, 900], E, await settledView(page)), box = (await page.getByTestId('sheet-viewer').boundingBox())!
  // The last move and the release in one task, so React has not drawn the move when the release comes.
  await marker.evaluate((el, [x, y]) => {
    const o = { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y }
    el.dispatchEvent(new PointerEvent('pointermove', { ...o, buttons: 1 })); el.dispatchEvent(new PointerEvent('pointerup', o))
  }, [box.x + to[0], box.y + to[1]])
  await page.mouse.up(); await expectSaved(page)
  await expect.poll(async () => {
    const [p] = (await s.db.from('takeoff_marks').select('points').eq('version_id', s.versionId).single()).data!.points as Pt[]
    return Math.hypot(p[0] - 900, p[1] - 900)
  }).toBeLessThan(5) })

test('Delete leaves a selected marker alone once Show only the active item hides it', async ({ page }) => {
  const s = await seedTakeoff({ domes: [[500, 500]] }); await openTakeoff(page, s.estimateId)
  await page.locator('[data-mark-id]').click(); await expect(domeRowOf(page)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('2'); await page.getByLabel('Show only the active item').check(); await expect(page.locator('[data-mark-id]')).toHaveCount(0)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())   // keys typed into the checkbox are not the tab's
  await page.keyboard.press('Backspace'); await page.getByLabel('Show only the active item').uncheck()
  await expect(page.locator('[data-mark-id]')).toHaveCount(1); await expect(domeRowOf(page)).toContainText('1 ea') })

test('a scale chosen on one sheet is not offered as the next sheet\'s', async ({ page }) => {
  const s = await seedTakeoff(); await openTakeoff(page, s.estimateId); const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'No scale' }).click()
  await dialog.getByLabel('Standard scale').selectOption({ label: '1/8" = 1\'-0"' }); await dialog.getByRole('button', { name: 'Save scale' }).click()
  await expect(page.getByRole('button', { name: '1/8" = 1\'-0"' })).toBeVisible()
  await page.getByRole('button', { name: 'E-102', exact: true }).click(); await page.getByRole('button', { name: 'No scale' }).click()
  await expect(dialog.getByLabel('Standard scale')).toHaveValue('') })

test('on a phone, the viewer toolbar fits and picking points and drawing a run can be finished or cancelled by touch', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }); const page = await ctx.newPage()
  const s = await seedTakeoff({ scale: true }); const viewer = await openTakeoff(page, s.estimateId); const box = (await viewer.boundingBox())!
  const inside = async (name: string) => { const b = (await page.getByText(name, { exact: true }).boundingBox({ timeout: 5000 }))!; expect(b.x).toBeGreaterThanOrEqual(box.x); expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width) }
  await inside('Sheet done')
  await page.getByRole('button', { name: '1/8" = 1\'-0"' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Pick two points' }).click()
  await expect(page.getByText(/Pick point 1 of 2/)).toBeVisible(); await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText(/Pick point 1 of 2/)).toBeHidden(); await expect(page.getByRole('button', { name: '1/8" = 1\'-0"' })).toBeVisible()
  await page.getByRole('option', { name: /^Cat6 plenum/ }).click(); await viewer.scrollIntoViewIfNeeded(); const at = (await viewer.boundingBox())!
  for (const p of [[300, 400], [1200, 400], [1200, 900]] as Pt[]) { const [x, y] = pageToScreen(p, E, await settledView(page)); await page.touchscreen.tap(at.x + x, at.y + y) }
  await inside('Finish run'); await page.getByRole('button', { name: 'Remove point' }).click(); await page.getByRole('button', { name: 'Finish run' }).click()
  await expect(page.locator('polyline[data-mark-id]')).toHaveCount(1); await expectSaved(page)
  const pts = (await s.db.from('takeoff_marks').select('points').eq('line_id', s.cableId).single()).data!.points as Pt[]; expect(pts).toHaveLength(2)
  await ctx.close() })
