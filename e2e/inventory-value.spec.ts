import { execSync } from 'node:child_process'
import { expect, test, type Browser } from '@playwright/test'
import { signIn, signInTech } from './helpers'

// Inventory value and Receive items (docs/superpowers/specs/2026-12-07-lve-inventory-value-bulk-receive-design.md):
// the office receives three typed lines and pasted ones (one created in the catalog on the spot) into one warehouse in one
// save, sees unit cost, value and the Value on hand card; a tech sees the same stock with no dollar amount anywhere.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })
const wh = crypto.randomUUID()

test.beforeAll(() => sql(`
  insert into public.items (name, manufacturer, part_number, unit_cost_cents) values
    ('IVX dome camera', 'Axis', 'IVX-CAM-1', 12500),
    ('IVX Cat6 jack', 'Leviton', 'IVX-JACK', 250),
    ('IVX loose bracket', '', 'IVX-NOCOST', 0),
    ('IVX patch cord', 'Panduit', 'IVX-PASTE', 1000);
  insert into public.inventory_locations (id, name, location_type) values ('${wh}', 'IVX warehouse', 'warehouse');
`))

async function office(browser: Browser, width: number) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 960 }, hasTouch: width !== 768, isMobile: width < 768 })
  const page = await ctx.newPage()
  await page.goto('/login')
  await signIn(page)
  return { ctx, page }
}

test('the office receives many lines in one save and sees what the stock is worth', async ({ browser }) => {
  test.setTimeout(120_000)
  const { ctx, page } = await office(browser, 1440)
  await page.goto('/inventory')
  await page.getByRole('button', { name: 'Receive items' }).click()
  const sheet = page.getByRole('dialog', { name: 'Receive items' })
  await sheet.getByLabel('Receive into').selectOption({ label: 'IVX warehouse (Warehouse)' })

  // Typed or scanned part numbers: Enter in the item goes to Qty, Enter in Qty adds the next line.
  await sheet.getByLabel('Item, line 1').fill('ivx-cam-1')
  await sheet.getByLabel('Item, line 1').press('Enter')
  await expect(sheet.getByLabel('Quantity, line 1')).toBeFocused()
  await sheet.getByLabel('Quantity, line 1').fill('3')
  await sheet.getByLabel('Bin, line 1').fill('A1')
  await sheet.getByLabel('Quantity, line 1').press('Enter')
  await expect(sheet.getByLabel('Item, line 2')).toBeFocused()
  await expect(sheet.getByText('IVX dome camera · Axis · IVX-CAM-1')).toBeVisible()
  await sheet.getByLabel('Item, line 2').fill('IVX JACK')
  await sheet.getByLabel('Quantity, line 2').fill('10')
  await sheet.getByLabel('Quantity, line 2').press('Enter')
  await sheet.getByLabel('Item, line 3').fill('IVX-NOCOST')
  await sheet.getByLabel('Quantity, line 3').fill('2')

  // Pasted from a spreadsheet (header row and all); the unknown part is flagged and added to the catalog here.
  await sheet.getByText('Paste from a spreadsheet or packing slip').click()
  await sheet.getByLabel('Pasted lines').fill('Part #\tQty\nIVX-PASTE\t4\nIVX-NEW, 1')
  await sheet.getByRole('button', { name: 'Add pasted lines' }).click()
  await expect(sheet.getByLabel('Item, line 4')).toHaveValue('IVX-PASTE')
  await expect(sheet.getByLabel('Quantity, line 4')).toHaveValue('4')
  await expect(sheet.getByLabel('Item, line 5')).toHaveAttribute('aria-invalid', 'true')
  await expect(sheet.getByText('Not in the catalog')).toBeVisible()
  await sheet.getByRole('button', { name: 'Create item' }).click()
  await sheet.getByLabel('New item name').fill('IVX wall plate')
  await sheet.getByLabel('New item manufacturer').fill('Leviton')
  await expect(sheet.getByLabel('New item part #')).toHaveValue('IVX-NEW')
  await sheet.getByLabel('New item cost').fill('5')
  await sheet.getByRole('button', { name: 'Add to catalog' }).click()
  await expect(sheet.getByLabel('Item, line 5')).not.toHaveAttribute('aria-invalid', 'true')

  await sheet.getByRole('button', { name: 'Receive', exact: true }).click()
  await expect(page.getByText('Received 5 lines')).toBeVisible()
  await expect(sheet).toHaveCount(0)

  // Rows: name, manufacturer and part number; unit cost and value (office only).
  const cam = page.getByRole('row', { name: /IVX dome camera/ })
  await expect(cam).toContainText('Axis · IVX-CAM-1')
  await expect(cam).toContainText('A1')
  await expect(cam).toContainText('$125.00')
  await expect(cam).toContainText('$375.00')
  // 3 × $125 + 10 × $2.50 + 2 × $0 + 4 × $10 + 1 × $5
  const card = page.getByRole('region', { name: 'Value on hand' })
  await expect(card.getByRole('list', { name: 'Value per location' }).getByRole('listitem').filter({ hasText: 'IVX warehouse' })).toContainText('$445.00')
  await card.getByText(/no cost \(counted as \$0\)/).click()
  await expect(card.getByText('IVX loose bracket')).toBeVisible()
  await ctx.close()
})

test('a tech sees the received stock and no dollar amount', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto('/my/inventory')
  const card = tech.getByRole('region', { name: 'IVX warehouse' })
  const cam = card.getByRole('listitem').filter({ hasText: 'IVX dome camera' })   // the phone's row
  await expect(cam).toBeVisible()
  await expect(cam).toContainText('Axis · IVX-CAM-1 · A1')
  await expect(tech.getByRole('button', { name: 'Receive items' })).toHaveCount(0)
  await expect(tech.locator('body')).not.toContainText('$')
  await expect(tech.getByRole('region', { name: 'Value on hand' })).toHaveCount(0)
  await ctx.close()
})

for (const width of [390, 768, 1440]) {
  test(`/inventory and Receive items at ${width} px: no sideways scroll, 44 px controls, 16 px phone text`, async ({ browser }) => {
    const { ctx, page } = await office(browser, width)
    await page.goto('/inventory')
    await expect(page.getByRole('region', { name: 'Value on hand' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Receive items' }).click()
    const sheet = page.getByRole('dialog', { name: 'Receive items' })
    await sheet.getByLabel('Item, line 1').fill('NOPE-404')
    await sheet.getByText('Paste from a spreadsheet or packing slip').click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    // Touch screens (phones and the Surface): every control in the sheet is a 44 px target.
    if (width !== 768) {
      const short = await sheet.locator('button, input, select, summary').evaluateAll((els) => els
        .filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44)
        .map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().height)}px`))
      expect(short).toEqual([])
    }
    if (width < 640) {
      const small = await sheet.evaluate((root) => [...root.querySelectorAll('*')]
        .filter((el) => el.checkVisibility() && (el.matches('input, select, textarea')
          || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${(el.textContent!.trim() || el.getAttribute('aria-label') || el.tagName).slice(0, 30)} (${getComputedStyle(el).fontSize})`))
      expect(small).toEqual([])
      const box = (await sheet.boundingBox())!
      expect(box.width).toBeLessThanOrEqual(390)
    }
    await ctx.close()
  })
}
