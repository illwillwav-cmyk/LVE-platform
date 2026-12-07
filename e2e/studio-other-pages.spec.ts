import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signIn } from './helpers'

// Studio "other pages" (docs/superpowers/specs/2026-12-06-lve-studio-other-pages-design.md, batches A, B, C and D's
// settings): each page has one non-empty h1, never scrolls sideways, its own controls are 44 px on a touch screen
// (phones, tablets and the Surface at 1440x960), text in main is 16 px or more on a phone, and the phone bar covers nothing.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })
const ids = { customer: crypto.randomUUID(), site: crypto.randomUUID(), job: crypto.randomUUID(), walk: crypto.randomUUID() }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix' }).format(new Date())
let session: Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>

const pages = [
  '/customers', `/customers/${ids.customer}`, '/sites', '/sites?view=map', `/sites/${ids.site}`, `/sites/${ids.site}?tab=notes`,
  `/sites/${ids.site}?tab=files`, `/sites/${ids.site}?tab=devices`, `/sites/${ids.site}?tab=logins`, '/vault',
  '/roadblocks', '/requests', '/service', '/walks', `/walks/${ids.walk}`, '/tasks',
  '/settings', '/settings/company', '/settings/estimating', '/settings/purchasing', '/settings/documents', '/settings/people',
  '/settings/roles', '/settings/field-rules', '/settings/integrations', '/settings/security', '/settings/email-setup',
  '/purchasing', '/inventory', '/time', '/costs', '/costs?tab=profit', '/costs?tab=wip',
]
// The page's own controls; shared bodies (task views, the DataGrid) are checked by their own specs.
const OWN = '[data-page-head] :is(a, button, input), main [role="group"] button, main input[type="search"], main select, main section h2 ~ * :is(a, button)'
const sizes = [
  { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true },
  { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  { viewport: { width: 768, height: 1024 }, hasTouch: true },
  { viewport: { width: 1440, height: 900 }, hasTouch: false },
  { viewport: { width: 1440, height: 960 }, hasTouch: true }, // Surface Pro with touch
]

test.beforeAll(async ({ browser }) => {
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name, company_name) values ('${ids.customer}', 'Studio Other', 'Studio Other LLC');
    insert into public.properties (id, customer_id, street1, city) values ('${ids.site}', '${ids.customer}', '9 Other Way', 'Mesa');
    insert into public.jobs (id, job_number, customer_id, property_id, customer_name, title, status, kind, service_billing)
      values ('${ids.job}', 98301, '${ids.customer}', '${ids.site}', 'Studio Other', 'Studio other gate camera', 'active', 'service', 'to_invoice');
    insert into public.job_walks (id, title, customer_name, site_address, status, walk_date)
      values ('${ids.walk}', 'Studio other walk', 'Studio Other', '9 Other Way, Mesa', 'draft', '${today}');
    insert into public.customer_requests (contact_name, what_for, status) values ('Studio other caller', 'A camera', 'new');
  `)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await signIn(page)
  session = await context.storageState()
  await context.close()
})

async function check(page: Page, path: string, width: number, touch: boolean) {
  await page.goto(path)
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h1')).not.toBeEmpty()
  await page.waitForLoadState('networkidle')
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(over, `${path}: no sideways scroll at ${width} px`).toBeLessThanOrEqual(0)
  if (touch) {
    const short = await page.locator(OWN).evaluateAll((els) => els.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && e.checkVisibility() && (e as HTMLInputElement).type !== 'checkbox' && r.height < 44
    }).map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().height)}px`))
    expect.soft(short, `${path}: 44 px controls at ${width} px`).toEqual([])
  }
  if (width < 768) {
    const small = await page.locator('main').evaluate((main) => [...main.querySelectorAll('*')]
      .filter((el) => el.checkVisibility() && (el.matches('input:not([type=checkbox], [type=radio], [type=hidden]), select, textarea')
        || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${(el.textContent!.trim() || el.getAttribute('aria-label') || el.tagName).slice(0, 40)} (${getComputedStyle(el).fontSize})`))
    expect.soft(small, `${path}: text under 16 px at ${width} px`).toEqual([])
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    const hit = await page.locator('main').evaluate((main) => {
      const el = [...main.querySelectorAll('section, li, tr')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height > 0).at(-1)
      if (!el) return true
      const r = el.getBoundingClientRect()
      // a wide table row scrolls inside its card: aim at the part of it that is on screen
      const top = document.elementFromPoint((Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, Math.min(r.top + r.height / 2, innerHeight - 1))
      return !!top && (el === top || el.contains(top))
    })
    expect(hit, `${path}: the last item is not covered at ${width} px`).toBe(true)
  }
}

for (const size of sizes) {
  test(`other pages at ${size.viewport.width}x${size.viewport.height}${size.hasTouch ? ' touch' : ''}`, async ({ browser }) => {
    test.setTimeout(400_000)
    const ctx = await browser.newContext({ ...size, storageState: session })
    const page = await ctx.newPage()
    for (const path of pages) await check(page, path, size.viewport.width, size.hasTouch)
    await ctx.close()
  })
}
