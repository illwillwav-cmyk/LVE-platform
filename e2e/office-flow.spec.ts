import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { signIn } from './helpers'

// Office flow part 1 (spec 2026-12-01-lve-office-flow-design.md §1): one next step with its reason, signed proposals on
// Home with one-click Accept, and the job's five groups. In order: one estimate becomes one job.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const ids = { customer: crypto.randomUUID(), estimate: '', job: '' }
let link = ''

async function office() {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.SEED_OFFICE_EMAIL!, password: process.env.SEED_OFFICE_PASSWORD! })
  if (error) throw error
  return db
}

const nextStep = (p: Page) => p.getByRole('group', { name: 'Next step' })
const reason = (p: Page) => nextStep(p).getByTestId('next-reason')
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test.beforeAll(async () => {
  const db = await office()
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull()
  ok(await db.from('customers').insert({ id: ids.customer, name: 'Flo Office', company_name: 'OF Holdings' }))
  const made = await db.rpc('create_estimate', { p_title: 'OF Lobby cameras', p_customer_id: ids.customer })
  ok(made)
  ids.estimate = made.data!
  const est = await db.from('estimates').select('current_version_id').eq('id', ids.estimate).single()
  const version = est.data!.current_version_id!
  const base = await db.from('estimate_sections').select('id').eq('version_id', version).single()
  ok(await db.from('estimate_lines').insert({ version_id: version, section_id: base.data!.id, sort_order: 1, description: 'OF Lobby camera kit',
    unit: 'ea', quantity: 2, unit_cost_cents: 30000 }, { defaultToNull: false }))
  ok(await db.from('proposals').insert({ version_id: version, terms: 'OF terms.' }))
})

test('a sent proposal: Follow up with customer is next, with Accept beside it', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}`)
  await expect(nextStep(page).getByRole('button', { name: 'Send proposal' })).toBeVisible()
  await expect(reason(page)).toHaveText('The customer hasn’t been sent this yet.')
  await nextStep(page).getByRole('button', { name: 'Send proposal' }).click()   // opens the Proposal tab
  await page.getByRole('button', { name: 'Create link' }).click()
  const anyway = page.getByRole('dialog').getByRole('button', { name: 'Send anyway' })
  if (await anyway.isVisible({ timeout: 3000 }).catch(() => false)) await anyway.click()
  await expect(page.getByLabel('Status')).toContainText(/sent/i)
  link = await page.getByLabel('Link', { exact: true }).inputValue()
  await expect(nextStep(page).getByRole('button', { name: 'Follow up with customer' })).toBeVisible()
  await expect(reason(page)).toHaveText('Sent. The customer hasn’t opened it yet.')
  await expect(nextStep(page).getByRole('button', { name: 'Accept and create job' })).toBeVisible()

  // the customer signs with a typed name
  const signed = await page.request.post(`${link}/sign`, { multipart: { name: 'Flo Office', typed: 'yes', agree: 'yes' } })
  expect(signed.status()).toBe(200)
  await page.reload()
  await expect(nextStep(page).getByRole('button', { name: 'Accept and create job' })).toBeVisible()
  await expect(reason(page)).toHaveText('Signed by Flo Office. Accept it to create the job.')
  await expect(nextStep(page).getByRole('button', { name: 'Follow up with customer' })).toHaveCount(0)
})

test('?accept=1 opens Accept, and the bell\'s Signed notice opens it again on the same page', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${ids.estimate}?accept=1`)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Signed by customer Flo Office')
  await expect(page).toHaveURL(new RegExp(`/estimates/${ids.estimate}$`))
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await page.getByRole('button', { name: /Signed by customer: Flo Office/ }).first().click()
  await expect(dialog).toContainText('Signed by customer Flo Office')
  await page.keyboard.press('Escape')
})

test('the signed proposal is on Home; Accept → the job walks Order material, Schedule first visit, Assign crew, Close out', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/login')
  await signIn(page)
  await page.goto('/')
  const row = page.getByRole('main').locator('div').filter({ hasText: /^○Signed, ready to accept/, has: page.getByRole('link', { name: 'Accept', exact: true }) }).last()
  await expect(row).toContainText('OF Lobby cameras')
  await expect(row).toContainText('signed by Flo Office')
  await row.getByRole('link', { name: 'Accept', exact: true }).click()

  // the Accept dialog opens at once on the estimate
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Signed by customer Flo Office')
  await expect(page).toHaveURL(new RegExp(`/estimates/${ids.estimate}$`))   // a reload won't open it again
  await dialog.getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(/Accepted\. Job J-\d+ created\./)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Accept', exact: true })).toHaveCount(0)
  await nextStep(page).getByRole('link', { name: /^Open job J-/ }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  ids.job = new URL(page.url()).pathname.split('/').pop()!

  // 1. Order material: the line isn't on a PO yet. The setup checklist has the same step.
  await expect(reason(page)).toHaveText('1 item not ordered.')
  const setup = page.getByRole('region', { name: 'Get this job ready' })
  await expect(setup.getByRole('button', { name: 'Order material' })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Schedule first visit' })).toBeVisible()
  // neither can trap the job: both can be marked Not needed
  for (const label of ['Material', 'First visit']) {
    await expect(setup.getByRole('listitem').filter({ hasText: label }).getByRole('button', { name: 'Not needed for this job' }), label).toBeVisible()
  }
  await nextStep(page).getByRole('link', { name: 'Order material' }).click()
  await expect(page).toHaveURL(/\?tab=materials$/)
  await expect(page.getByRole('tablist', { name: 'Job' }).getByRole('tab', { name: 'Money' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tablist', { name: 'Money' }).getByRole('tab', { name: 'Materials' })).toHaveAttribute('aria-selected', 'true')
  const poSection = page.locator('section[aria-label="Vendor POs & Material Fulfillment"]')
  await poSection.getByRole('button', { name: 'Generate Vendor POs from BOM' }).click()
  await expect(poSection).toContainText('OF Lobby camera kit')
  await expect(reason(page)).toHaveText('1 item not ordered.')   // a PO still Waiting for PO isn't ordered
  await poSection.getByLabel('PO #').fill('PO-OF1')
  await poSection.getByLabel('PO #').blur()
  await expect(poSection).toContainText('PO Issued')

  // 2. Schedule first visit opens the visit dialog; saved with no one on it
  await expect(reason(page)).toHaveText('Nothing is on the schedule yet.')
  await nextStep(page).getByRole('link', { name: 'Schedule first visit' }).click()
  const visit = page.getByRole('dialog')
  await expect(visit.getByRole('heading', { name: 'Schedule Job Visit' })).toBeVisible()
  await visit.getByRole('button', { name: 'Schedule visit' }).click()
  await expect(visit).toBeHidden()

  // 3. Assign crew opens Tasks
  await expect(reason(page)).toHaveText('No one is on this job yet.')
  await nextStep(page).getByRole('link', { name: 'Assign crew' }).click()
  await expect(page).toHaveURL(/\?tab=tasks$/)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.keyboard.press('Escape')

  // 4. In progress: Close out job
  await expect(nextStep(page).getByRole('link', { name: 'Close out job' })).toBeVisible()
  await expect(reason(page)).toHaveText('In progress. Close it out when the work is done.')
})

test('old ?tab= links land on their group and section', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  const cases: [string, string, string | null][] = [
    ['overview', 'Overview', null], ['devices', 'Work', 'Devices & cable'], ['tasks', 'Work', 'Tasks'], ['plan', 'Work', 'Timeline'], ['scope', 'Work', 'Scope'], ['files', 'Work', 'Files'],
    ['costs', 'Money', 'Costs'], ['change-orders', 'Money', 'Change orders'], ['materials', 'Money', 'Materials'],
    ['field-log', 'Field', 'Field log'], ['roadblocks', 'Field', 'Problems'], ['closeout', 'Closeout', null],
  ]
  for (const [tab, group, section] of cases) {
    await page.goto(`/jobs/${ids.job}?tab=${tab}`)
    await expect(page.getByRole('tablist', { name: 'Job' }).getByRole('tab', { name: group, exact: true }), tab).toHaveAttribute('aria-selected', 'true')
    if (section) await expect(page.getByRole('tablist', { name: group }).getByRole('tab', { name: section, exact: true }), tab).toHaveAttribute('aria-selected', 'true')
    else await expect(page.getByRole('tablist', { name: group }), tab).toHaveCount(0)   // one section: no second row
  }
  await expect(page.getByRole('button', { name: 'Complete job' })).toBeVisible()   // closeout landed on its content
  // a group opens its first section
  await page.goto(`/jobs/${ids.job}`)
  await page.getByRole('tablist', { name: 'Job' }).getByRole('tab', { name: 'Field' }).click()
  await expect(page).toHaveURL(/\?tab=field-log$/)
})

test('on a 375 px phone: the groups are a select, 44 px targets, no sideways scroll, Plan rows stack', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const page = await phone.newPage()
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${ids.job}`)
  const select = page.getByLabel('Section of the job')
  await expect(select).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Job' })).toBeHidden()
  expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect((await nextStep(page).getByRole('link', { name: 'Close out job' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page, 'job, overview')
  for (const [group, first] of [['Work', 'plans'], ['Money', 'costs'], ['Field', 'field-log'], ['Closeout', 'closeout']] as const) {
    await select.selectOption({ label: group })
    await expect(page).toHaveURL(new RegExp(`\\?tab=${first}$`))
    await noSideScroll(page, `job, ${group}`)
    const sections = page.getByRole('tablist', { name: group }).getByRole('tab')
    for (const tab of await sections.all()) expect((await tab.boundingBox())!.height, `${group} section`).toBeGreaterThanOrEqual(44)
  }

  // the Plan section's task rows: the name on its own full-width line, then status · visit, then the milestone select
  await page.goto(`/jobs/${ids.job}?tab=plan`)
  const name = page.getByTestId('plan-task-name').first()
  await expect(name).toHaveText('General')
  expect((await name.boundingBox())!.width).toBeGreaterThanOrEqual(200)
  const milestone = page.getByLabel('Milestone for General')
  const [n, m] = [(await name.boundingBox())!, (await milestone.boundingBox())!]
  expect(m.y).toBeGreaterThan(n.y + n.height)   // below the name, not beside it
  expect(m.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page, 'job, plan')

  // Home: the To do list fits too
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Needs you today' })).toBeVisible()
  await noSideScroll(page, 'home')
  await phone.close()
})

test('a stale Signed notice (the estimate revised and sent again since) opens nothing', async ({ page }) => {
  const db = await office()
  const made = await db.rpc('create_estimate', { p_title: 'OF Revised', p_customer_id: ids.customer })
  const estId = made.data!
  const publish = async (token: string) => {
    const v = (await db.from('estimates').select('current_version_id').eq('id', estId).single()).data!.current_version_id!
    await db.from('proposals').insert({ version_id: v })   // revise may have copied it already
    expect((await db.rpc('publish_proposal', { p_version_id: v, p_token: token, p_snapshot: { number: 'E-x', title: 'OF Revised', alternates: [],
      sections: [], totalCents: 0, subtotalCents: null, taxCents: null, company: { name: '', address: '', phone: '', email: '' },
      customer: { name: 'Flo Office', companyName: '', siteAddress: '' }, date: '2026-12-01', priceDisplay: 'lump_sum', scope: '', inclusions: '',
      exclusions: '', terms: '' } })).error).toBeNull()
  }
  await publish('s'.repeat(43))
  expect((await page.request.post(`/p/${'s'.repeat(43)}/sign`, { multipart: { name: 'Flo Office', typed: 'yes', agree: 'yes' } })).status()).toBe(200)
  expect((await db.rpc('revise_estimate', { p_estimate_id: estId })).error).toBeNull()
  await publish('t'.repeat(43))   // v2 is sent, and nobody signed it

  await page.goto('/login')
  await signIn(page)
  await page.goto(`/estimates/${estId}?accept=1`)
  await expect(nextStep(page).getByRole('button', { name: 'Follow up with customer' })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/estimates/${estId}$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a service call opened with ?tab=closeout lands on Overview, with its content', async ({ page }) => {
  const db = await office()
  const site = crypto.randomUUID()
  expect((await db.from('properties').insert({ id: site, customer_id: ids.customer, street1: '9 OF Way', city: 'Mesa' })).error).toBeNull()
  const call = await db.rpc('create_service_call', { p_customer_id: ids.customer, p_property_id: site, p_title: 'OF Gate camera down' })
  expect(call.error).toBeNull()
  await page.goto('/login')
  await signIn(page)
  await page.goto(`/jobs/${call.data}?tab=closeout`)
  await expect(page.getByRole('tablist', { name: 'Job' }).getByRole('tab', { name: 'Overview', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('OF Gate camera down')
})
