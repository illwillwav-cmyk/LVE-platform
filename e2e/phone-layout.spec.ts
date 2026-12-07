import { execSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, phoenixToday } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { createInventoryLocation, recordInventoryTransaction } from '@/lib/inventory'
import { publishGuideAsOffice } from './guide-fixture'
import { signIn, signInSupervisor, signInTech } from './helpers'

// AGENTS 4x: every main screen of every role on a phone. No sideways page scroll, nothing past the window's edges, and no
// text squeezed into a column under 80 px that wraps to 3+ lines. A screenshot of each lands in test-results/phone/.
// Default: 375 px. PHONE_WIDTHS=375,360 (or 1280,1920 for the desktop pass) picks the widths. Seeded per worker (a failed
// test restarts the worker, which seeds again), wiped after.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const widths = (process.env.PHONE_WIDTHS ?? '375').split(',').map(Number)
const heightOf: Record<number, number> = { 360: 740, 375: 812 }

type Db = SupabaseClient<Database>
const ok = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
  if (error) throw error
  return data as NonNullable<T>
}
const ids = { customer: crypto.randomUUID(), site: crypto.randomUUID(), estimate: '', job: '', guide: '' }
const at = (day: string, hour: number) => new Date(Date.parse(`${day}T00:00:00Z`) + (hour + 7) * 3_600_000).toISOString()

// A draft estimate with lines, a job with milestones, long tasks, a visit, materials, stock, a site note and device, a guide.
test.beforeAll(async () => {
  const db: Db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
  const signed = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (signed.error) throw signed.error
  const tech = ok(await db.from('profiles').select('id').eq('full_name', 'Dev Tech').single())
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Riverside Property Management Group' }).select())
  ok(await db.from('properties').insert({ id: ids.site, customer_id: ids.customer, street1: '1450 North Scottsdale Road, Building C', city: 'Scottsdale' }).select())
  const item = ok(await db.from('items').select('id').eq('name', 'Dome camera').single())

  // Two estimates with the same lines: one stays a draft, one is accepted into the job.
  const estimates: string[] = []
  for (const title of ['Head office camera and access control upgrade, phase two', 'Warehouse door controllers and card reader replacement, north building']) {
    const id = ok(await db.rpc('create_estimate', { p_title: title, p_customer_id: ids.customer, p_property_id: ids.site }))
    const est = ok(await db.from('estimates').select('current_version_id').eq('id', id).single())
    const general = ok(await db.from('estimate_sections').select('id').eq('version_id', est.current_version_id!).limit(1).single())
    const readers = ok(await db.from('estimate_sections').insert({ version_id: est.current_version_id!, name: 'Card readers and door hardware at every entrance', sort_order: 1 }).select('id').single())
    ok(await db.from('estimate_lines').insert([
      { version_id: est.current_version_id!, section_id: general.id, sort_order: 0, item_id: item.id, description: 'Dome camera', quantity: 6, unit_cost_cents: 18900, labour_hours_per_unit: 1.5 },
      { version_id: est.current_version_id!, section_id: readers.id, sort_order: 1, description: 'Multi-technology card reader with keypad, weatherproof', quantity: 4, unit_cost_cents: 32500, labour_hours_per_unit: 2 },
    ]).select())
    estimates.push(id)
    if (estimates.length === 2) {
      ids.job = ok(await db.rpc('accept_estimate_to_job', {
        p_estimate_id: id, p_alternate_ids: [], p_value_cents: 480_000, p_materials: [],
        p_baseline: [general, readers].map((sec) => ({ section_id: sec.id, material_cost_cents: 100_000, labour_cost_cents: 50_000, labour_hours: 12,
          overhead_cents: 0, material_sell_cents: 150_000, labour_sell_cents: 90_000, sell_cents: 240_000 })),
      }))
    }
  }
  ids.estimate = estimates[0]
  const job = ids.job
  const milestone = ok(await db.from('job_milestones').insert({ job_id: job, title: 'Rough-in for cameras and card readers on every floor' }).select('id').single())
  const sectionTasks = ok(await db.from('tasks').select('id').eq('job_id', job))
  ok(await db.from('tasks').update({ milestone_id: milestone.id }).in('id', sectionTasks.map((t) => t.id)).select())
  const long = ok(await db.from('tasks').insert([
    { job_id: job, title: 'Pull cable to every reader location on the north side of the building', milestone_id: milestone.id, sort_order: 10 },
    { job_id: job, title: 'Commission the controllers and enroll the badges', sort_order: 11 },
  ]).select('id'))
  ok(await db.from('task_assignees').insert(long.map((t) => ({ task_id: t.id, job_id: job, user_id: tech.id }))).select())
  const today = phoenixToday()
  const visit = ok(await db.from('job_schedules').insert({ job_id: job, starts_at: at(today, 7), ends_at: at(addCalendarDays(today, 1), 15), title: 'Rough-in visit' }).select('id').single())
  ok(await db.from('job_schedule_assignees').insert({ schedule_id: visit.id, job_id: job, user_id: tech.id }).select())
  ok(await db.from('job_schedule_tasks').insert({ schedule_id: visit.id, task_id: long[0].id, job_id: job }).select())
  ok(await db.from('job_materials').insert([
    { job_id: job, description: 'Dome camera', manufacturer: 'Axis Communications', part_number: 'P3265-LVE-22MM', quantity: 6, device_type: 'camera', sort_order: 1 },
    { job_id: job, description: 'Multi-technology card reader with keypad, weatherproof', manufacturer: 'HID', part_number: '921PTNNEK00000', quantity: 4, sort_order: 2 },
  ]).select())
  ok(await db.from('site_notes').insert({ property_id: ids.site, body: 'Gate code is 4471. The IDF closet key is with the building engineer on the second floor.' }).select())
  ok(await db.from('devices').insert({ property_id: ids.site, device_type: 'camera', label: 'CAM-01', location: 'North entrance vestibule, above the door', ip: '10.20.0.31' }).select())

  // Stock: the warehouse and a van, each with a long-named part.
  const warehouse = await createInventoryLocation(db, { name: 'Main warehouse, Tempe', location_type: 'warehouse', profile_id: null })
  const van = await createInventoryLocation(db, { name: 'Van 2 — Dev Tech', location_type: 'tech_van', profile_id: tech.id })
  await recordInventoryTransaction(db, { type: 'receive', itemId: item.id, quantity: 24, toLocationId: warehouse.id, binLocation: 'Aisle 2 / Shelf B', minQuantity: 30, note: 'PO 1042' })
  await recordInventoryTransaction(db, { type: 'transfer', itemId: item.id, quantity: 4, fromLocationId: warehouse.id, toLocationId: van.id, note: 'For the north building' })

  ids.guide = (await publishGuideAsOffice({ title: 'Terminating Cat6 keystone jacks at the patch panel and the wall plate', category: 'cabling',
    steps: ['Strip two inches of jacket and untwist no more than half an inch of each pair, keeping the pairs in T568B order', 'Punch down and test'] })).guideId
})

// What is wrong with the page as it is drawn now, as readable lines.
async function problems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const W = innerWidth
    const out: string[] = []
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`
    if (document.documentElement.scrollWidth > W) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}px in ${W}px`)
    // Clipped by an ancestor that scrolls or hides its overflow (and itself fits): not past the window.
    const clipped = (el: Element) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a)
        if (s.overflowX !== 'visible' || s.overflow !== 'visible') {
          const r = a.getBoundingClientRect()
          if (r.left >= -1 && r.right <= W + 1) return true
        }
      }
      return false
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 1 || r.height <= 1) continue   // sr-only
      if ((r.right > W + 1 || r.left < -1) && !clipped(el) && getComputedStyle(el).position !== 'fixed') {
        // report the outermost offender only
        const p = el.parentElement?.getBoundingClientRect()
        if (!p || (p.right <= W + 1 && p.left >= -1)) out.push(`past the edge (${Math.round(r.left)}–${Math.round(r.right)}px): ${name(el)}`)
      }
      if (r.width >= 80) continue
      const texts = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim())
      if (!texts.length) continue
      const tops = new Set<number>()
      for (const t of texts) {
        const range = document.createRange()
        range.selectNodeContents(t)
        for (const rect of range.getClientRects()) if (rect.width > 0) tops.add(Math.round(rect.top / 4))
      }
      if (tops.size >= 3) out.push(`squeezed: ${tops.size} lines in ${Math.round(r.width)}px: ${name(el)}`)
    }
    return out
  })
}

async function signedIn(browser: Browser, width: number, signInAs: (p: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width, height: heightOf[width] ?? 1000 }, hasTouch: width < 768 })
  const page = await context.newPage()
  await page.goto('/login')
  await signInAs(page)
  return page
}

function checker(page: Page, width: number, role: string) {
  return async (what: string, go?: string | (() => Promise<unknown>)) => {
    if (typeof go === 'string') await page.goto(go)
    else if (go) await go()
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(/^Loading/).first()).toBeHidden({ timeout: 20_000 }).catch(() => {})
    await page.waitForTimeout(300)
    const file = `${width}-${role}-${what}`.replace(/[^a-z0-9-]+/gi, '_')
    await page.screenshot({ path: `test-results/phone/${file}.png`, fullPage: true })
    expect.soft(await problems(page), `${role} at ${width}px: ${what}`).toEqual([])
  }
}

for (const width of widths) {
  test(`office at ${width}px`, async ({ browser }) => {
    test.setTimeout(600_000)
    const page = await signedIn(browser, width, signIn)
    const check = checker(page, width, 'office')
    await check('home', '/')
    await check('estimates', '/estimates')
    await page.goto(`/estimates/${ids.estimate}`)
    await expect(page.getByRole('row', { name: /Dome camera/ }).first()).toBeVisible()
    await check('estimate lines')
    for (const tab of ['Takeoff', 'Summary', 'Proposal']) await check(`estimate ${tab}`, () => page.getByRole('tab', { name: tab }).click())
    await check('jobs', '/jobs')
    for (const tab of ['overview', 'tasks', 'plan', 'scope', 'files', 'costs', 'change-orders', 'materials', 'field-log', 'roadblocks', 'closeout']) {
      await check(`job ${tab}`, `/jobs/${ids.job}?tab=${tab}`)
    }
    await check('schedule', '/schedule')
    await check('schedule gantt', '/schedule?view=gantt')
    await check('tasks', '/tasks')
    await check('time', '/time')
    await check('purchasing', '/purchasing')
    await check('stock', '/inventory')
    await check('stock vans', () => page.getByRole('button', { name: /Vans/ }).click())
    await check('stock activity', () => page.getByRole('button', { name: /Activity/ }).click())
    await check('sites', '/sites')
    for (const tab of ['history', 'jobber', 'notes', 'files', 'devices', 'logins']) await check(`site ${tab}`, `/sites/${ids.site}?tab=${tab}`)
    await check('site search', async () => {
      await page.getByRole('searchbox', { name: 'Search this site' }).fill('IDF closet')
      await page.getByRole('button', { name: 'Search this site' }).click()
      await expect(page.getByRole('list', { name: 'Search results' })).toBeVisible()
    })
    await check('customers', '/customers')
    await check('customer', `/customers/${ids.customer}`)
    await check('requests', '/requests')
    await check('walks', '/walks')
    await check('service', '/service')
    await check('roadblocks', '/roadblocks')
    await check('items', '/library/items')
    await check('assemblies', '/library/assemblies')
    await check('guides', '/guides')
    await check('guide', `/guides/${ids.guide}`)
    for (const section of ['', '/company', '/estimating', '/purchasing', '/documents', '/people', '/roles', '/field-rules', '/integrations', '/security']) {
      await check(`settings${section}`, `/settings${section}`)
    }
    await check('vault', '/vault')
    await page.context().close()
  })

  test(`supervisor at ${width}px`, async ({ browser }) => {
    test.setTimeout(300_000)
    const page = await signedIn(browser, width, signInSupervisor)
    const check = checker(page, width, 'supervisor')
    await check('field home', '/field')
    await check('field jobs', '/field/jobs')
    await check('field job', `/field/jobs/${ids.job}`)
    await check('field job board', `/field/jobs/${ids.job}?view=board`)
    await check('field schedule', '/field/schedule')
    await check('field schedule gantt', '/field/schedule?view=gantt')
    await check('field tasks', '/field/tasks')
    await check('field roadblocks', '/field/roadblocks')
    await check('field stock', '/field/inventory')
    await check('field walks', '/field/walks')
    await check('field settings', '/field/settings')
    await check('guides', '/guides')
    await check('guide', `/guides/${ids.guide}`)
    await page.context().close()
  })

  test(`tech at ${width}px`, async ({ browser }) => {
    test.setTimeout(300_000)
    const page = await signedIn(browser, width, signInTech)
    const check = checker(page, width, 'tech')
    await check('today', '/my')
    for (const view of ['tasks', 'devices', 'info', 'files', 'site']) await check(`job ${view}`, `/my/jobs/${ids.job}?view=${view}`)
    await check('check-out', `/my/jobs/${ids.job}?sheet=checkout`)
    await check('job plans', `/my/jobs/${ids.job}?view=plans`)
    await check('problem sheet', `/my/jobs/${ids.job}?sheet=problem`)
    await check('device wizard', `/my/jobs/${ids.job}?view=devices&sheet=wizard`)
    await check('schedule', '/my/schedule')
    await check('stock', '/my/inventory')
    await check('guides', '/guides')
    await check('guide', `/guides/${ids.guide}`)
    await page.context().close()
  })
}
