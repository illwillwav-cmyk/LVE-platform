import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { signIn, signInTech } from './helpers'

// The app's origin: a lane (scripts/lane.sh) runs it on its own port.
const ORIGIN = `http://localhost:${process.env.E2E_PORT ?? '3000'}`

// Credential vault (spec 2026-12-01-lve-credential-vault-design.md). Chrome's virtual authenticator stands in for
// Face ID; the server's vault key is a throwaway one playwright.config.ts makes for this run. Every value is made up.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A`, { input: q }).toString()
const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } })

const PHONE = { width: 375, height: 812 }
const id = () => crypto.randomUUID()
const ids = { cust: id(), prop: id(), job: id(), task: id(), device: id(), note: id() }
const SECRET = 'MadeUp-Vault-7xQ!'
const NOTES = 'Made-up note: reset button behind the rack'
const GATE = 'Gate code 4321'

async function fits375(p: Page, what: string) {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

async function faceId(ctx: BrowserContext, page: Page) {
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
}

test.beforeAll(() => {
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.cust}', 'VT Customer');
    insert into public.properties (id, customer_id, name, street1, city) values ('${ids.prop}', '${ids.cust}', 'VT Site', '1 Vault Way', 'Phoenix');
    insert into public.jobs (id, job_number, customer_id, property_id, customer_name, title, status, site_address)
      values ('${ids.job}', 97201, '${ids.cust}', '${ids.prop}', 'VT Customer', 'VT Lobby cameras', 'active', '1 Vault Way, Phoenix, AZ');
    insert into public.tasks (id, job_id, title, status) values ('${ids.task}', '${ids.job}', 'VT Mount domes', 'todo');
    insert into public.task_assignees (task_id, job_id, user_id) select '${ids.task}', '${ids.job}', id from public.profiles where role = 'tech' limit 1;
    insert into public.devices (id, property_id, job_id, device_type, label, location, installed_by)
      select '${ids.device}', '${ids.prop}', '${ids.job}', 'nvr', 'VT NVR', 'Lobby closet', id from public.profiles where role = 'office' limit 1;
    insert into public.site_notes (id, property_id, author_id, author_name, body)
      select '${ids.note}', '${ids.prop}', id, 'Office Admin', E'Park in back\\n${GATE}' from public.profiles where role = 'office' limit 1;
  `)
})

test('a tech sets up Face ID, adds a login, reveals it for 30 s, and copies it, on a phone', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN })
  const tech = await ctx.newPage()
  await faceId(ctx, tech)
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/my/jobs/${ids.job}?view=site&device=${ids.device}`)
  const logins = tech.getByRole('region', { name: 'Logins' })
  // even the list needs the check; on a new device that is set-up (LVE password, then the biometric)
  await logins.getByRole('button', { name: 'Show logins' }).click()
  const check = tech.getByRole('dialog', { name: 'Set up Face ID / fingerprint for LVE' })
  await check.getByLabel('Your LVE password').fill(process.env.SEED_TECH_PASSWORD!)
  await check.getByRole('button', { name: 'Set up Face ID / fingerprint' }).click()
  await expect(logins).toContainText('No login for this device yet.')

  // Add login: the device is filled in
  await logins.getByRole('button', { name: 'Add login' }).click()
  const form = tech.getByRole('dialog', { name: 'Add login' })
  await expect(form.getByLabel('Device')).toHaveValue(ids.device)
  await form.getByLabel('Name', { exact: true }).fill('VT NVR admin')
  await form.getByLabel('Username').fill('admin')
  await form.getByLabel('Password or code').fill(SECRET)
  await form.getByLabel('Notes').fill(NOTES)
  await form.getByRole('button', { name: 'Generate password' }).click()
  await expect(form.getByLabel('Password or code')).not.toHaveValue(SECRET)
  await form.getByLabel('Password or code').fill(SECRET)
  await form.getByRole('button', { name: 'Save login' }).click()
  await expect(tech.getByText('Saved', { exact: true })).toBeVisible()
  const row = logins.getByRole('listitem', { name: 'VT NVR admin' })
  await expect(row).toContainText('••••••••')
  await expect(row).toContainText('VT NVR')
  await expect(row).not.toContainText(SECRET)

  // Lock again (the 10 minutes are over): Reveal asks for Face ID, then shows the password and notes
  await ctx.clearCookies({ name: 'lve_vault_unlock' })
  await tech.reload()
  await logins.getByRole('button', { name: 'Show logins' }).click()
  const again = tech.getByRole('dialog', { name: 'Check it’s you' })
  // Face ID is set up on this phone, so the password is not offered (the office hasn't allowed it)
  await expect(again.getByRole('button', { name: 'Use my LVE password instead' })).toHaveCount(0)
  await again.getByRole('button', { name: 'Use Face ID / fingerprint' }).click()
  await row.getByRole('button', { name: 'Reveal password for VT NVR admin' }).click()
  await expect(row).toContainText(SECRET)
  await expect(row).toContainText(NOTES)
  await expect(row).toContainText(/hides in \d+ s/)
  await fits375(tech, 'Tech Site tab with a revealed login')
  for (const b of await logins.getByRole('button').all()) {
    expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(44)
  }

  // Copy
  await row.getByRole('button', { name: 'Copy password for VT NVR admin' }).click()
  await expect(tech.getByText(/Copied\. LVE can’t clear your clipboard/)).toBeVisible()
  expect(await tech.evaluate(() => navigator.clipboard.readText())).toBe(SECRET)

  // Never in the offline cache
  const stored = await tech.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))))
  expect(stored).not.toContain(SECRET)
  expect(stored).not.toContain(NOTES)
  await ctx.close()
})

test('the database holds no plaintext password or note', () => {
  const dump = sql(`
    select t::text from public.site_credentials t union all select t::text from public.site_credential_versions t
    union all select t::text from public.credential_events t union all select t::text from public.webauthn_credentials t
    union all select t::text from public.vault_note_reviews t;
    select count(*) from public.site_credentials where position(convert_to('${SECRET}', 'UTF8') in secret_ciphertext) > 0
      or position(convert_to('Made-up note', 'UTF8') in coalesce(notes_ciphertext, ''::bytea)) > 0;
  `)
  expect(dump).toContain('VT NVR admin')   // the row is there, so the scan is real
  expect(dump).not.toContain(SECRET)
  expect(dump).not.toContain(Buffer.from(SECRET).toString('hex'))
  expect(dump).not.toContain(NOTES)
  expect(dump.trim().split('\n').at(-1)).toBe('0')
})

test('the office sees the reveal in Settings → Vault, and the tech under Someone leaving', async ({ page }) => {
  await page.goto('/login')
  await signIn(page)
  // the device the tech added rang the office's bell, naming them and the device
  await expect(async () => {
    await page.getByRole('button', { name: /Notifications/ }).click()
    await expect(page.getByText(/Dev Tech set up Face ID \/ fingerprint for the vault on a new device: \w/)).toBeVisible({ timeout: 2000 })
  }).toPass()
  await page.goto('/settings?tab=vault')
  const log = page.getByRole('list', { name: 'Vault activity' })
  await expect(log).toContainText('Dev Tech · Revealed · VT NVR admin')
  await expect(log).toContainText('Dev Tech · Copied · VT NVR admin')
  await expect(log).toContainText('Set up Face ID / fingerprint')
  await expect(log).not.toContainText(SECRET)
  await page.getByLabel('Logins this person revealed in the last 90 days').selectOption({ label: 'Dev Tech' })
  const left = page.getByRole('list', { name: 'Logins they revealed' })
  await expect(left).toContainText('VT NVR admin')
  await left.getByRole('button', { name: 'Mark changed' }).click()
  await expect(left).toContainText('Changed since')
})

test('a removed person is refused at once, and a browser without the check is refused', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  const loginId = sql(`select id from public.site_credentials where name = 'VT NVR admin'`).trim()
  const reveal = () => tech.request.post('/api/vault/reveal', {
    data: { id: loginId, action: 'reveal' }, headers: { origin: ORIGIN },
  })
  // signed in, but not checked on this browser
  const locked = await reveal()
  expect(locked.status()).toBe(401)
  expect(await locked.json()).toMatchObject({ locked: true })
  expect(locked.headers()['cache-control']).toContain('no-store')
  // A second browser with only the password: the check offers neither the password nor setting this device up
  await tech.goto(`/my/jobs/${ids.job}?view=site`)
  await tech.getByRole('region', { name: 'Logins' }).getByRole('button', { name: 'Show logins' }).click()
  const dialog = tech.getByRole('dialog', { name: 'Check it’s you' })
  await expect(dialog).toContainText('Set up this device from a phone you already use for LVE, or ask the office to remove your old devices.')
  await expect(dialog.getByLabel('Your LVE password')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /Set up this device|Use my LVE password/ })).toHaveCount(0)
  await tech.keyboard.press('Escape')

  // They have Face ID set up, so their password alone doesn't unlock (review 3)...
  const byPassword = (password: string | undefined) => tech.request.post('/api/vault/unlock', {
    data: { step: 'password', password }, headers: { origin: ORIGIN },
  })
  const refusedPw = await byPassword(process.env.SEED_TECH_PASSWORD)
  expect(refusedPw.status()).toBe(403)
  // ...nor does adding this browser as a new device with the password alone (it would need an unlock from their phone)
  const addDevice = await tech.request.post('/api/vault/passkey', {
    data: { step: 'options', password: process.env.SEED_TECH_PASSWORD }, headers: { origin: ORIGIN },
  })
  expect(addDevice.status()).toBe(403)
  expect((await addDevice.json()).message).toBe('Set up this device from a phone you already use for LVE, or ask the office to remove your old devices.')
  expect(sql(`select count(*) from public.webauthn_credentials`).trim()).toBe('1')
  expect((await reveal()).status()).toBe(401)
  // ...until the office allows it in Settings → Vault; then it unlocks, logged as a password check
  sql(`update public.company_settings set vault_allow_password = true`)
  expect((await byPassword(process.env.SEED_TECH_PASSWORD)).status()).toBe(200)
  const ok = await reveal()
  expect(ok.status()).toBe(200)
  expect(ok.headers()['cache-control']).toContain('no-store')
  // the unlock is bound to this sign-in: the same cookie in another signed-in browser of the same person does nothing
  const unlockCookie = (await ctx.cookies()).find((c) => c.name === 'lve_vault_unlock')!
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await otherPage.goto('/login')
  await signInTech(otherPage)
  await other.addCookies([unlockCookie])
  const replayed = await otherPage.request.post('/api/vault/reveal', { data: { id: loginId }, headers: { origin: ORIGIN } })
  expect(replayed.status()).toBe(401)
  await other.close()

  // another site's page can't post here
  expect((await tech.request.post('/api/vault/reveal', { data: { id: loginId }, headers: { origin: 'https://example.com' } })).status()).toBe(403)

  // Review 1: 40 reveals at once. The limit (30 per 10 minutes) holds exactly: the count and the log row are one locked step.
  const used = Number(sql(`select count(*) from public.credential_events e join public.profiles p on p.id = e.user_id
    where p.role = 'tech' and e.action in ('reveal', 'copy') and e.at > now() - interval '10 minutes'`).trim())
  const burst = await Promise.all(Array.from({ length: 40 }, () => reveal()))
  expect(burst.filter((r) => r.status() === 200)).toHaveLength(30 - used)
  expect(burst.filter((r) => r.status() === 429)).toHaveLength(10 + used)
  // Review 2: 10 password tries at once. Each try is written before Supabase is asked, so at most 5 in 10 minutes reach it.
  const tried = Number(sql(`select count(*) from public.credential_events e join public.profiles p on p.id = e.user_id
    where p.role = 'tech' and e.action = 'password_attempt' and e.at > now() - interval '10 minutes'`).trim())
  const guesses = await Promise.all(Array.from({ length: 10 }, (_, i) => byPassword(`made-up-wrong-${i}`)))
  expect(guesses.filter((r) => r.status() === 401)).toHaveLength(5 - tried)
  expect(guesses.filter((r) => r.status() === 429)).toHaveLength(5 + tried)
  sql(`update public.company_settings set vault_allow_password = false`)

  // the office removes their access: the very next reveal is refused, though the cookies are still there
  const techId = sql(`select id from public.profiles where role = 'tech' limit 1`).trim()
  const { error } = await admin().auth.admin.updateUserById(techId, { ban_duration: '876000h' })
  expect(error).toBeNull()
  try {
    const refused = await reveal()
    expect(refused.status()).toBe(401)
    expect(await refused.text()).not.toContain(SECRET)
  } finally {
    await admin().auth.admin.updateUserById(techId, { ban_duration: 'none' })
  }
  expect(sql(`select count(*) from public.credential_events where action = 'password_check'`).trim()).toBe('1')
  await ctx.close()
})

test('the office moves a gate code out of a site note with one click, at 375 px', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  const page = await ctx.newPage()
  await page.goto('/login')
  await signIn(page)
  await page.goto('/vault')
  // the notes may hold passwords: loading them needs the check. No Face ID in this browser and none set up: the password.
  await page.getByRole('button', { name: 'Show notes to review' }).click()
  const check = page.getByRole('dialog', { name: 'Check it’s you' })
  await expect(check).toContainText('This device has no Face ID or fingerprint')
  await check.getByLabel('Your LVE password').fill(process.env.SEED_OFFICE_PASSWORD!)
  await check.getByRole('button', { name: 'Check my password' }).click()
  const card = page.getByRole('listitem', { name: 'Note at VT Site' })
  await expect(card.getByRole('checkbox', { name: GATE })).toBeChecked()
  await expect(card.getByRole('checkbox', { name: 'Park in back' })).not.toBeChecked()
  await expect(card.getByLabel('Password or code')).toHaveValue('4321')
  await expect(card.getByLabel('Name', { exact: true })).toHaveValue('Gate code')
  await fits375(page, 'Vault review notes')
  await card.getByRole('button', { name: 'Move to vault' }).click()   // already checked: no second dialog
  await expect(page.getByText('Moved to the vault')).toBeVisible()
  await expect(card).toHaveCount(0)
  expect(sql(`select body from public.site_notes where id = '${ids.note}'`).trim()).toBe('Park in back')
  expect(sql(`select count(*) from public.vault_note_reviews where note_id = '${ids.note}' and original_ciphertext is not null`).trim()).toBe('1')
  expect(sql(`select t::text from public.vault_note_reviews t`)).not.toContain('4321')

  // it's a login on the site now, and its office page fits a phone
  await page.goto(`/sites/${ids.prop}?tab=logins`)
  const row = page.getByRole('region', { name: 'Logins' }).getByRole('listitem', { name: 'Gate code' })
  await row.getByRole('button', { name: 'Reveal password for Gate code' }).click()
  await expect(row).toContainText('4321')
  await fits375(page, 'Office site Logins')

  // a password unlock stands out in the activity, and the list filters to it
  await page.goto('/settings?tab=vault')
  await page.getByLabel('What', { exact: true }).selectOption({ label: 'Unlocked with the LVE password' })
  const log = page.getByRole('list', { name: 'Vault activity' })
  await expect(log.getByRole('listitem')).toHaveCount(2)   // the tech's (once allowed) and this one
  await expect(log).toContainText('Office Admin · Unlocked with the LVE password (password, not Face ID / fingerprint)')
  await page.getByLabel('Person', { exact: true }).selectOption({ label: 'Office Admin' })
  await expect(log.getByRole('listitem')).toHaveCount(1)
  await fits375(page, 'Settings Vault')
  await ctx.close()
})
