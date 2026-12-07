import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { signIn, signInTech } from './helpers'

// The tech's day (plan 2026-12-01 Batch B): Before you go in, Today's route, Parts used. Phone width.
test.describe.configure({ mode: 'serial' })
test.afterAll(() => execSync('npm run db:dev', { stdio: 'inherit' }))

const sql = (q: string) =>
  execSync(`docker exec -i ${process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_lv-platform'} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`, { input: q })

const PHONE = { width: 375, height: 812 }
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const id = () => crypto.randomUUID()
const ids = { cust: id(), prop: id(), j1: id(), j2: id(), j3: id(), task: id(), item: id(), van: id() }
const ADDR = '1 Tday Way, Phoenix, AZ 85001'
// Made-up access note: never a real code.
const GATE = 'Gate code 0000 (made-up), use the side door'

async function fits375(p: Page, what: string) {
  await p.waitForLoadState('networkidle')
  const [content, width] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(content, `${what}: ${content}px wide in a ${width}px window`).toBeLessThanOrEqual(width)
}

test.beforeAll(() => {
  // Today's visits at 8, 11 and 14 on Arizona's clock, inserted out of order.
  const at = (h: string) => `((now() at time zone 'America/Phoenix')::date + make_interval(hours => ${h})) at time zone 'America/Phoenix'`
  sql(`
    set session_replication_role = replica;
    insert into public.customers (id, name) values ('${ids.cust}', 'TD Customer');
    insert into public.properties (id, customer_id, name, street1, city) values ('${ids.prop}', '${ids.cust}', 'TD Site', '1 Tday Way', 'Phoenix');
    insert into public.jobs (id, job_number, customer_id, property_id, customer_name, title, status, site_address, site_contact) values
      ('${ids.j1}', 97101, '${ids.cust}', '${ids.prop}', 'TD Customer', 'TD Lobby cameras', 'active', '${ADDR}', 'Pat at the front desk (602) 555-0142'),
      ('${ids.j2}', 97102, '${ids.cust}', null, 'TD Customer', 'TD Warehouse doors', 'active', '2 Tday Lane, Mesa, AZ', ''),
      ('${ids.j3}', 97103, '${ids.cust}', null, 'TD Customer', 'TD Office cabling', 'active', '3 Tday Road, Tempe, AZ', '');
    insert into public.tasks (id, job_id, title, status) values ('${ids.task}', '${ids.j1}', 'TD Mount domes', 'todo');
    insert into public.task_assignees (task_id, job_id, user_id) select '${ids.task}', '${ids.j1}', id from public.profiles where role = 'tech' limit 1;
    with v(job_id, h) as (values ('${ids.j2}'::uuid, 14), ('${ids.j1}'::uuid, 11), ('${ids.j3}'::uuid, 8)),
      s as (insert into public.job_schedules (job_id, starts_at, ends_at, status)
        select job_id, ${at('h')}, ${at('h + 1')}, 'scheduled' from v
        returning id, job_id)
    insert into public.job_schedule_assignees (schedule_id, job_id, user_id) select s.id, s.job_id, p.id from s, public.profiles p where p.role = 'tech';
    insert into public.site_notes (property_id, author_id, author_name, body)
      select '${ids.prop}', p.id, 'Office Admin', b from public.profiles p, unnest(array['${GATE}', 'Customer likes the blue faceplates']) b
      where p.role = 'office' limit 2;
    insert into public.items (id, name, unit, unit_cost_cents) values ('${ids.item}', 'TD Keystone jack', 'ea', 450);
    insert into public.job_materials (job_id, item_id, description, unit, quantity) values ('${ids.j1}', '${ids.item}', 'TD Keystone jack', 'ea', 24);
    insert into public.inventory_locations (id, name, location_type, profile_id) select '${ids.van}', 'TD Dev van', 'tech_van', id from public.profiles where role = 'tech' limit 1;
    insert into public.inventory_stock (location_id, item_id, quantity) values ('${ids.van}', '${ids.item}', 10);
  `)
})

test('Today lists the route in visit order with Directions for each stop', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  const route = tech.getByRole('list', { name: "Today's route" })
  await expect(route.getByRole('listitem')).toHaveCount(3)
  await expect(route.getByRole('listitem').nth(0)).toContainText('TD Office cabling')
  await expect(route.getByRole('listitem').nth(1)).toContainText('TD Lobby cameras')
  await expect(route.getByRole('listitem').nth(2)).toContainText('TD Warehouse doors')
  await expect(route.getByRole('listitem').nth(1).getByRole('link', { name: 'Directions' }))
    .toHaveAttribute('href', `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ADDR)}`)
  await fits375(tech, 'Today')
  await ctx.close()
})

test('Before you go in: Directions, Call, Text, On my way and the access notes', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/my/jobs/${ids.j1}`)
  const card = tech.getByRole('region', { name: 'Before you go in' })
  await expect(card.getByRole('link', { name: 'Directions' }))
    .toHaveAttribute('href', `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ADDR)}`)
  await expect(card.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:6025550142')
  await expect(card.getByRole('link', { name: 'Text', exact: true })).toHaveAttribute('href', 'sms:6025550142')
  await card.getByRole('button', { name: '45 min' }).click()
  await expect(card.getByRole('link', { name: /on my way/i }))
    .toHaveAttribute('href', `sms:6025550142?body=${encodeURIComponent('Dev from Acme Low Voltage is on the way, about 45 min.')}`)
  const access = card.getByRole('list', { name: 'Access notes' })
  await expect(access).toContainText('Gate code 0000')
  await expect(access).not.toContainText('blue faceplates')
  await card.getByRole('button', { name: 'See all site notes' }).click()
  await expect(tech).toHaveURL(/view=site/)
  await expect(tech.getByText('Customer likes the blue faceplates')).toBeVisible()
  await fits375(tech, 'Tech job')
  await ctx.close()

  // On an iPhone: Apple Maps and the iOS text link.
  const ios = await browser.newContext({ viewport: PHONE, userAgent: IPHONE_UA })
  const phone = await ios.newPage()
  await phone.goto('/login')
  await signInTech(phone)
  await phone.goto(`/my/jobs/${ids.j1}`)
  const iosCard = phone.getByRole('region', { name: 'Before you go in' })
  await expect(iosCard.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', `https://maps.apple.com/?daddr=${encodeURIComponent(ADDR)}`)
  await expect(iosCard.getByRole('link', { name: /on my way/i }))
    .toHaveAttribute('href', `sms:6025550142&body=${encodeURIComponent('Dev from Acme Low Voltage is on the way, about 30 min.')}`)
  await ios.close()
})

test('Parts used: the tech records parts from the van and the office sees them on the job materials', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: PHONE })
  const tech = await ctx.newPage()
  await tech.goto('/login')
  await signInTech(tech)
  await tech.goto(`/my/jobs/${ids.j1}`)
  await tech.getByRole('button', { name: 'Log parts used' }).click()
  const sheet = tech.getByRole('dialog')
  await expect(sheet.getByLabel('Taken from')).toHaveValue(ids.van)
  await expect(sheet.getByLabel('Part', { exact: true })).toContainText('TD Keystone jack (on this job): 10 ea there')
  await sheet.getByLabel('How many').fill('3')
  await sheet.getByRole('button', { name: 'Record parts used' }).click()
  await expect(sheet.getByRole('list', { name: 'Parts used on this job' })).toContainText('3 × TD Keystone jack')
  await expect(sheet.getByLabel('Part', { exact: true })).toContainText('7 ea there')
  await expect(sheet).not.toContainText('$')
  await fits375(tech, 'Parts used')
  await ctx.close()

  const office = await browser.newPage()
  await office.goto('/login')
  await signIn(office)
  await office.goto(`/jobs/${ids.j1}?tab=materials`)
  const used = office.getByRole('region', { name: 'Stock used on this job' })
  await expect(used).toContainText('TD Keystone jack')
  await expect(used.getByRole('row', { name: /TD Keystone jack/ })).toContainText('3')
  await office.close()
})
