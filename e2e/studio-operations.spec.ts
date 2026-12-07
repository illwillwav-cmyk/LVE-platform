import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signIn, signInSupervisor, signInTech } from './helpers'

// Studio operations pages (rollout step 6): office Purchasing, Inventory, Requests, Tasks, Time, Job costs and Job walks,
// the field Inventory and Job walks, and the tech's Inventory. No page scrolls sideways, each has one h1, below 1024 px the
// page's own controls are 44 px tall, and on the crew's phone pages no text is under 16 px and the tab bar covers nothing.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })
const ids = { customer: crypto.randomUUID(), job: crypto.randomUUID(), walk: crypto.randomUUID(), wh: crypto.randomUUID() }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())
type Session = Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>
const sessions: Record<string, Session> = {}

const office = ['/purchasing', '/inventory', '/requests', '/tasks', '/time', '/costs', '/walks', `/walks/${ids.walk}`]
const crew = { supervisor: ['/field/inventory', '/field/walks', `/field/walks/${ids.walk}`], tech: ['/my/inventory'] }
// The page's own controls, plus the walk pages' customer search; shared bodies (task views, the FlowBar "Next step", time lines) are checked by their own specs.
const OWN = '[data-page-head] :is(a, button, input), main header :is(a, button), main [role="group"]:not([aria-label="Next step"]) button, main input[type="search"], '
  + 'main ul[aria-label="Requests"] button, main section[aria-label] :is(button, input, select), main table a, main ul[aria-label="Purchase orders"] a, main [cmdk-root] [data-slot=input-group]'

test.beforeAll(async ({ browser }) => {
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.customer}', 'Studio Ops');
    insert into public.jobs (id, job_number, customer_id, customer_name, title, status) values ('${ids.job}', 98201, '${ids.customer}', 'Studio Ops', 'Studio ops gate cameras', 'active');
    insert into public.job_walks (id, title, customer_name, site_address, status, walk_date)
      values ('${ids.walk}', 'Studio ops walk of the north gate', 'Studio Ops', '1 Gate Rd, Mesa, AZ', 'draft', '${today}');
    insert into public.job_purchase_orders (job_id, vendor_name, po_number, status) values ('${ids.job}', 'Anixter', 'PO-98201', 'ordered');
    insert into public.customer_requests (contact_name, what_for, status) values ('Studio caller', 'Two cameras', 'new');
    insert into public.inventory_locations (id, name, location_type) values ('${ids.wh}', 'Studio warehouse', 'warehouse');
    insert into public.inventory_stock (location_id, item_id, quantity, min_quantity) select '${ids.wh}', id, 1, 4 from public.items order by name limit 1;
  `)
  for (const [who, fn] of [['office', signIn], ['supervisor', signInSupervisor], ['tech', signInTech]] as const) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto('/login')
    await fn(page)
    sessions[who] = await context.storageState()
    await context.close()
  }
})

async function check(page: Page, path: string, width: number, phone: boolean) {
  await page.goto(path)
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h1')).not.toBeEmpty()
  await page.waitForLoadState('networkidle')
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(over, `${path}: no sideways scroll at ${width} px`).toBeLessThanOrEqual(0)
  if (width < 1024) {
    // /tasks: only its frame is this page's; the task views are the job Tasks tab's, checked by their own specs.
    const short = await page.locator(path === '/tasks' ? '[data-page-head] :is(a, button)' : OWN).evaluateAll((els) => els.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && e.checkVisibility() && (e as HTMLInputElement).type !== 'checkbox' && r.height < 44
    }).map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().height)}px`))
    expect(short, `${path}: 44 px controls at ${width} px`).toEqual([])
  }
  if (phone && width < 640) {
    const small = await page.locator('main').evaluate((main) => [...main.querySelectorAll('*')]
      // Fields count too: they hold no text node, and iOS zooms the page on any field under 16 px.
      .filter((el) => el.checkVisibility() && (el.matches('input:not([type=checkbox], [type=radio], [type=hidden]), select, textarea')
        || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${(el.textContent!.trim() || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName).slice(0, 40)} (${getComputedStyle(el).fontSize})`))
    expect(small, `${path}: text under 16 px at ${width} px`).toEqual([])
  }
  if (phone) {
    // The last card or row, scrolled to the end, is not under the tab bar or the red +.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    const hit = await page.locator('main').evaluate((main) => {
      const el = [...main.querySelectorAll('section, li, tr')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height > 0).at(-1)!
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, innerHeight - 1))
      return !!top && (el === top || el.contains(top))
    })
    expect(hit, `${path}: the last item is not covered at ${width} px`).toBe(true)
  }
}

for (const width of [375, 390, 768, 1440]) {
  test(`operations pages at ${width} px`, async ({ browser }) => {
    test.setTimeout(240_000)
    const touch = width < 1024
    const opts = { viewport: { width, height: width < 768 ? 812 : 1024 }, hasTouch: touch, isMobile: width < 768 }
    const ctx = await browser.newContext({ ...opts, storageState: sessions.office })
    const page = await ctx.newPage()
    for (const path of office) await check(page, path, width, false)
    // Status reads as a word, not colour alone.
    await page.goto('/purchasing')
    // A phone lists each PO as a card; the table starts at 640 px.
    await expect(page.getByRole(width < 640 ? 'listitem' : 'row').filter({ hasText: 'PO-98201' })).toContainText('Ordered / In Transit')
    await page.goto('/walks')
    await expect(page.getByRole('link', { name: /Studio ops walk/ })).toContainText('Walking Site')
    await ctx.close()
    if (width === 1440) return
    for (const [who, paths] of Object.entries(crew)) {
      const c = await browser.newContext({ ...opts, storageState: sessions[who] })
      const p = await c.newPage()
      for (const path of paths) await check(p, path, width, true)
      await c.close()
    }
  })
}
