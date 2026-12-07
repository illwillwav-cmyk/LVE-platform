import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { newEstimate, signIn, signInSupervisor, signInTech } from './helpers'

test.describe.configure({ mode: 'serial' })

// The estimates and jobs made here are wiped again, so the smoke test still gets E-1001.
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const section = (p: Page, title: string) => p.locator('section').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
const jobView = (p: Page, name: 'Tasks' | 'Info' | 'Files' | 'Site') =>
  p.getByRole('navigation', { name: 'This job' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
const png = (name: string) => ({
  name, mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
})
const pdf = { name: 'as-built-floor-1.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') }
const noSideScroll = async (p: Page, what: string) => {
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: the page is ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}
// A stroke across the signature box with the mouse.
async function sign(p: Page) {
  const box = (await p.getByRole('img', { name: 'Customer signature' }).boundingBox())!
  await p.mouse.move(box.x + 30, box.y + 60)
  await p.mouse.down()
  for (const [dx, dy] of [[60, 40], [120, 20], [180, 70], [240, 30]]) await p.mouse.move(box.x + dx, box.y + dy, { steps: 4 })
  await p.mouse.up()
}
// The browser's Supabase session, read from its auth cookie (chunked, "base64-" + base64url JSON).
async function accessToken(p: Page): Promise<string> {
  const parts = (await p.context().cookies()).filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  const raw = parts.map((c) => c.value).join('')
  const json = raw.startsWith('base64-') ? Buffer.from(raw.slice(7), 'base64url').toString() : decodeURIComponent(raw)
  return JSON.parse(json).access_token
}
// Arizona's today, and a year on (Feb 29 becomes Feb 28), as the Closeout tab prints them.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const shown = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
  .format(new Date(`${day}T00:00:00Z`))
const yearOn = (() => {
  const [y, m, d] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
})()

// The office accepts an estimate into a job and puts Dev Tech on its General task; the page ends on the job.
async function acceptJob(page: Page, title: string, number: string): Promise<string> {
  await newEstimate(page, title)
  await page.getByPlaceholder(/Add item, assembly/).fill('dome')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /Dome camera/ }).locator('.ag-cell-focus')).toBeVisible()
  await page.getByLabel('Status').click()
  await page.getByRole('menuitem', { name: 'accepted' }).click()
  await expect(page.getByRole('dialog').getByLabel('Job number')).toHaveValue(number)
  await page.getByRole('dialog').getByRole('button', { name: 'Mark accepted' }).click()
  await expect(page.getByText(`Accepted. Job ${number} created.`)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: number, exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/)
  const url = page.url()
  await page.goto(`${url}?tab=tasks`)
  await page.getByRole('listitem').filter({ hasText: 'General' }).getByRole('button', { name: /^Assignees/ }).click()
  await page.getByRole('checkbox', { name: /Dev Tech/ }).check()
  await expect(page.getByRole('button', { name: 'Assignees: Dev Tech' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  return url
}

test('a job is closed out: punch list, as-builts, test and aim, the customer signs, then Complete job', async ({ page, browser }) => {
  test.setTimeout(300_000)
  await page.goto('/login')
  await signIn(page)
  const jobUrl = await acceptJob(page, 'Closeout job', 'J-1001')
  const jobPath = new URL(jobUrl).pathname

  // 1. With the dome camera not ordered yet the flow bar says Order material (lib/flow.test.ts covers the steps after it;
  // e2e/office-flow.spec.ts walks them). The Closeout tab: four open rows, and Complete job is disabled
  await page.goto(jobUrl)
  await expect(page.getByRole('link', { name: 'Order material' })).toBeVisible()
  await expect(page.getByTestId('next-reason')).toHaveText('1 item not ordered.')
  await page.goto(`${jobUrl}?tab=closeout`)
  await expect(page).toHaveURL(/\?tab=closeout$/)
  const checklist = page.getByRole('main').getByRole('list').filter({ hasText: 'Customer walkthrough' }).first()
  const row = (label: string) => checklist.getByRole('listitem').filter({ hasText: label })
  await expect(row('Punch list clear')).toContainText('No punch items')   // an empty punch list is clear
  for (const label of ['As-builts uploaded', 'Cameras tested and aimed', 'Customer walkthrough']) await expect(row(label)).toContainText('Open')
  await expect(page.getByRole('button', { name: 'Complete job' })).toBeDisabled()
  await expect(page.getByText('Finish the checklist first')).toBeVisible()

  // 2. The office adds a punch item for Dev Tech
  await page.getByLabel('What needs fixing').fill('Patch ceiling tile by IDF')
  await page.getByLabel('Who fixes it').selectOption({ label: 'Dev Tech' })
  await page.getByRole('button', { name: 'Add punch item' }).click()
  await expect(row('Punch list clear')).toContainText('1 open of 1')
  await expect(section(page, 'Punch list').getByRole('listitem').filter({ hasText: 'Patch ceiling tile by IDF' })).toContainText('Dev Tech')

  // The tech, on a phone: the item carries Punch; Finished waits for a photo, then sends it to Ready for review
  const techPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const tech = await techPhone.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await section(tech, 'Your other jobs').getByRole('link', { name: /J-1001/ }).click()
  const punchCard = section(tech, 'My tasks').getByRole('listitem').filter({ hasText: 'Patch ceiling tile by IDF' }).first()
  await expect(punchCard.getByText('Punch', { exact: true })).toBeVisible()
  const finished = punchCard.getByRole('button', { name: 'Finished', exact: true })
  await expect(finished).toBeDisabled()
  await expect(punchCard.getByText('Add a photo first')).toBeVisible()
  await punchCard.getByRole('group', { name: 'Add photo' }).locator('input[type=file]').last().setInputFiles(png('tile.png'))
  await expect(punchCard.getByText('1 photo on this task')).toBeVisible()
  await expect(finished).toBeEnabled()
  await finished.click()
  // it leaves My tasks for the folded Ready for review list
  const finishedList = tech.locator('details').filter({ hasText: 'Ready for review & done' })
  await expect(finishedList.locator('summary')).toHaveText(/Ready for review & done: 1 done/)
  await finishedList.locator('summary').click()
  await expect(finishedList.getByRole('listitem').filter({ hasText: 'Patch ceiling tile by IDF' })
    .getByRole('button', { name: 'Finished', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // The supervisor, on a phone, moves it to Done, and the Punch row ticks
  const supPhone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
  const sup = await supPhone.newPage()
  await sup.goto('/login')
  await signInSupervisor(sup)
  await sup.goto(`/field${jobPath}`)
  const supTile = section(sup, 'Tasks').getByRole('listitem').filter({ hasText: 'Patch ceiling tile by IDF' }).first()
  await expect(supTile.getByText('Punch', { exact: true })).toBeVisible()
  await supTile.getByLabel('Status').selectOption('done')
  const supClose = section(sup, 'Closeout')
  await expect(supClose.getByRole('listitem').filter({ hasText: 'Punch list clear' })).toContainText('All 1 done')
  await page.reload()
  await expect(row('Punch list clear')).toContainText('All 1 done')

  // 3. As-builts: the office uploads a PDF with As-built ticked; the row ticks, and the tech opens it from Prints
  await page.goto(`${jobUrl}?tab=files`)
  await page.getByRole('checkbox', { name: 'As-built' }).check()
  await page.getByLabel('Upload to Prints and crew files').setInputFiles(pdf)
  await expect(page.getByRole('listitem').filter({ hasText: pdf.name })).toContainText('As-built')
  await page.goto(`${jobUrl}?tab=closeout`)
  await expect(row('As-builts uploaded')).toContainText('1 file')
  await tech.reload()
  await tech.getByRole('button', { name: /^Prints/ }).first().click()
  await expect(tech.getByRole('dialog', { name: 'Prints' }).getByRole('link', { name: new RegExp(pdf.name) })).toHaveAttribute('href', /^https?:\/\//)
  await tech.keyboard.press('Escape')

  // 4. Test and aim: the supervisor signs it; the row shows who
  await sup.reload()
  await supClose.getByRole('button', { name: 'Sign test and aim' }).click()
  const supSheet = sup.getByRole('dialog', { name: 'Sign test and aim' })
  await expect(supSheet).toContainText('I tested every camera and aimed it as agreed')
  await supSheet.getByRole('button', { name: 'Sign test and aim' }).click()
  await expect(supClose.getByRole('listitem').filter({ hasText: 'Cameras tested and aimed' })).toContainText('Signed by Dev Supervisor')
  await expect(supClose.getByRole('button', { name: /Not needed/ })).toHaveCount(0)
  await expect(sup.getByRole('button', { name: 'Complete job' })).toHaveCount(0)
  await page.reload()
  await expect(row('Cameras tested and aimed')).toContainText('Signed by Dev Supervisor')

  // 5. The walkthrough, on the tech's phone: the Closeout sheet from Info; Save signature needs a name and a stroke
  await jobView(tech, 'Info')
  await tech.getByRole('button', { name: 'Closeout', exact: true }).click()
  await expect(tech).toHaveURL(/sheet=closeout/)
  const techSheet = tech.getByRole('dialog', { name: 'Closeout' })
  await expect(techSheet.getByRole('listitem').filter({ hasText: 'Punch list clear' })).toContainText('All 1 done')
  await expect(techSheet.getByRole('button', { name: /Not needed|Complete job|Add punch item/ })).toHaveCount(0)
  await techSheet.getByRole('button', { name: 'Get customer signature' }).click()
  const pad = tech.getByRole('dialog', { name: 'Get customer signature' })
  await pad.getByLabel('Customer’s name').fill('Pat Lee')
  const save = pad.getByRole('button', { name: 'Save signature' })
  await expect(save).toBeDisabled()
  await sign(tech)
  await expect(save).toBeEnabled()
  await noSideScroll(tech, 'the signature pad')
  await save.click()
  await expect(pad).toHaveCount(0)
  await expect(techSheet.getByRole('listitem').filter({ hasText: 'Customer walkthrough' })).toContainText('Pat Lee (customer)')

  // The office sees the signature image and the name
  await page.reload()
  const signature = page.getByRole('img', { name: 'Signature of Pat Lee' })
  await expect(signature).toBeVisible()
  await expect.poll(() => signature.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(row('Customer walkthrough')).toContainText('Signed by Pat Lee (customer) · taken by Dev Tech')

  // 6. The database refuses Complete: the office removes the walkthrough and sends the update straight to the API
  await section(page, 'Sign-offs').getByRole('button', { name: 'Remove sign-off' }).last().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove sign-off' }).click()
  await expect(row('Customer walkthrough')).toContainText('Open')
  const jobId = jobPath.split('/').pop()!
  const refused = await page.evaluate(async ({ url, key, token, id, day }) => {
    const res = await fetch(`${url}/rest/v1/jobs?id=eq.${id}`, {
      method: 'PATCH',
      headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'complete', warranty_start: day, warranty_months: 12 }),
    })
    return { status: res.status, body: await res.text() }
  }, { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, token: await accessToken(page), id: jobId, day: today })
  expect(refused.status).toBeGreaterThanOrEqual(400)
  expect(refused.body).toContain('finish the closeout checklist first')
  await page.reload()
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0)   // no "Completed …" line: still active
  // the office takes the signature again
  await section(page, 'Sign-offs').getByRole('button', { name: 'Get customer signature' }).click()
  const officePad = page.getByRole('dialog', { name: 'Get customer signature' })
  await officePad.getByLabel('Customer’s name').fill('Pat Lee')
  await sign(page)
  await officePad.getByRole('button', { name: 'Save signature' }).click()
  await expect(officePad).toHaveCount(0)
  await expect(row('Customer walkthrough')).toContainText('Signed by Pat Lee (customer)')

  // 7. Complete job: the warranty starts today, 12 months, and ends a year on
  await page.getByRole('button', { name: 'Complete job' }).click()
  const done = page.getByRole('dialog', { name: 'Complete job' })
  await expect(done.getByLabel('Warranty starts')).toHaveValue(today)
  await expect(done.getByLabel('Warranty length (months)')).toHaveValue('12')
  await expect(done).toContainText(`Warranty ends ${shown(yearOn)}`)
  await done.getByRole('button', { name: 'Complete job' }).click()
  await expect(done).toHaveCount(0)
  await expect(page.getByText(`Completed ${shown(today)} by Office Admin · Warranty ${shown(today)} to ${shown(yearOn)}`)).toBeVisible()
  const header = page.getByRole('main').locator('header').first()
  await expect(header).toContainText('Complete')
  await expect(header).toContainText(`Warranty to ${shown(yearOn)}`)
  await expect(page.getByRole('link', { name: 'Invoice in Jobber' })).toBeVisible()
  await page.goto(`${jobUrl}?tab=overview`)
  await expect(page.getByLabel('Status').locator('option')).toHaveText(['Active (reopen)', 'Complete'])

  await techPhone.close()
  await supPhone.close()
})

test('the office marks As-builts Not needed on a second job', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/login')
  await signIn(page)
  const jobUrl = await acceptJob(page, 'Service call job', 'J-1002')
  await page.goto(`${jobUrl}?tab=closeout`)
  await section(page, 'As-builts').getByRole('button', { name: 'Not needed…' }).click()
  const skip = page.getByRole('dialog')
  await skip.getByLabel('Reason').fill('Service call, no prints')
  await skip.getByRole('button', { name: 'Mark not needed' }).click()
  await expect(skip).toHaveCount(0)
  const asBuilts = page.getByRole('main').getByRole('listitem').filter({ hasText: 'As-builts uploaded' })
  await expect(asBuilts).toContainText('Not needed: Service call, no prints · Office Admin')
})
