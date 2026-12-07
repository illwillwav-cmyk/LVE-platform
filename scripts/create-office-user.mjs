// Creates (or reuses) the dev office login from .env.local, the dev tech login when SEED_TECH_EMAIL and SEED_TECH_PASSWORD are set,
// and the dev supervisor login when SEED_SUPERVISOR_EMAIL and SEED_SUPERVISOR_PASSWORD are set. Safe to run twice. Never prints the password.
import { createClient } from '@supabase/supabase-js'

process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, SEED_OFFICE_EMAIL, SEED_OFFICE_PASSWORD, SEED_TECH_EMAIL, SEED_TECH_PASSWORD,
  SEED_SUPERVISOR_EMAIL, SEED_SUPERVISOR_PASSWORD } = process.env
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY || !SEED_OFFICE_EMAIL || !SEED_OFFICE_PASSWORD) {
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, SEED_OFFICE_EMAIL and SEED_OFFICE_PASSWORD in .env.local')
}
// The example password is in the repo: it may only ever reach a database on this computer.
const local = ['localhost', '127.0.0.1'].includes(new URL(NEXT_PUBLIC_SUPABASE_URL).hostname)
if (!local && [SEED_OFFICE_PASSWORD, SEED_TECH_PASSWORD, SEED_SUPERVISOR_PASSWORD].includes('dev-only-change-me')) {
  console.error(`Refusing to create a login on ${NEXT_PUBLIC_SUPABASE_URL} with the example password from .env.example.
Set the SEED_ emails to your own and the SEED_ passwords to strong passwords of your own in .env.local, then run this again.`)
  process.exit(1)
}

const admin = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function findUserId(email) {
  // shortcut: scans the first 1000 users only; fine for a dev database
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  return data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id
}

async function ensureUser(email, password, full_name, role, manager = false) {
  let userId = await findUserId(email)
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    userId = data.user.id
  }
  const { error, status } = await admin.from('profiles').upsert({ id: userId, full_name, role })
  if (error) throw { ...error, status } // the HTTP status is how a gateway 502/503 is told from a real refusal
  if (!manager) return
  // The dev office login manages people, as the office people present at setup do.
  const grant = await admin.from('person_permissions').upsert({ user_id: userId, perm: 'people.manage', allowed: true })
  if (grant.error) throw { ...grant.error, status: grant.status }
}

async function ensureUsers() {
  await ensureUser(SEED_OFFICE_EMAIL, SEED_OFFICE_PASSWORD, 'Office Admin', 'office', true)
  if (SEED_TECH_EMAIL && SEED_TECH_PASSWORD) await ensureUser(SEED_TECH_EMAIL, SEED_TECH_PASSWORD, 'Dev Tech', 'tech')
  if (SEED_SUPERVISOR_EMAIL && SEED_SUPERVISOR_PASSWORD) {
    await ensureUser(SEED_SUPERVISOR_EMAIL, SEED_SUPERVISOR_PASSWORD, 'Dev Supervisor', 'supervisor')
  }
}

// "supabase db reset" restarts Postgres under the API, which keeps a pool of connections that are now dead.
// Each dead one fails the first request that lands on it (400 with an empty body, 57P01, PGRST001), so a single
// good answer proves nothing: ask on more connections at once than the pool holds until every answer is good twice running.
// Otherwise the leftovers fail whoever comes next: this script's upsert, or the app's first page ("Profile lookup failed").
async function waitForApi() {
  const ROUNDS = 60
  let good = 0
  let last = ''
  for (let round = 1; round <= ROUNDS; round++) {
    const answers = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const { error, status } = await admin.from('profiles').select('id').limit(1)
        return error ? `${status} ${error.code} ${error.message}` : ''
      }),
    )
    const bad = answers.filter(Boolean)
    if (bad.length === 0) {
      if (++good === 2) return
      continue
    }
    good = 0
    last = bad[0]
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  console.error(`The local API was still not answering cleanly after ${ROUNDS} rounds. Last error: ${last}`)
  process.exit(1)
}
await waitForApi()

// Belt and braces for the same restart: these pass on their own, anything else is a real error.
function notReadyYet(error) {
  const status = Number(error?.status)
  return (
    ['PGRST205', 'PGRST002', 'PGRST001', 'PGRST000', '57P01', '42P01'].includes(error?.code) ||
    status >= 500 ||
    (status === 400 && !error?.code && !error?.message) || // a pooled connection that died mid-request
    /schema cache|fetch failed|ECONNREFUSED|ECONNRESET|socket hang up/i.test(`${error?.message} ${error?.cause?.message ?? ''}`)
  )
}

const TRIES = 30
for (let attempt = 1; ; attempt++) {
  try {
    await ensureUsers()
    break
  } catch (error) {
    if (!notReadyYet(error)) throw error
    if (attempt === TRIES) {
      console.error(`The local API was still not ready after ${TRIES} tries. Last error: ${error?.code ?? ''} ${error?.message}`)
      process.exit(1)
    }
    console.log(`API not ready (${error?.code ?? error?.message}), try ${attempt} of ${TRIES}`)
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}
console.log(`Office user ready: ${SEED_OFFICE_EMAIL}`)
if (SEED_TECH_EMAIL && SEED_TECH_PASSWORD) console.log(`Tech user ready: ${SEED_TECH_EMAIL}`)
if (SEED_SUPERVISOR_EMAIL && SEED_SUPERVISOR_PASSWORD) console.log(`Supervisor user ready: ${SEED_SUPERVISOR_EMAIL}`)
