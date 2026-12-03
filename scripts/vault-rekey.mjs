// Key rotation for the credential vault (AGENTS.md 4s). Re-encrypts every stored password, note and kept note text
// that is not yet under the current key. Prints counts only, never a value or a key.
//
//   LVE_VAULT_KEY=<new> LVE_VAULT_KEY_ID=2 LVE_VAULT_PREVIOUS_KEY=<old> LVE_VAULT_PREVIOUS_KEY_ID=1 LVE_VAULT_MAC_KEY=<unchanged> \
//   NEXT_PUBLIC_SUPABASE_URL=<project url> SUPABASE_SECRET_KEY=<secret key> node scripts/vault-rekey.mjs [--dry-run]
//
// Safe to run again: a row already under the current key is skipped, and each update only applies if the row still
// has the key id it was read with. Set the same keys in Netlify first, so the app can read both while this runs.
import { createClient } from '@supabase/supabase-js'
import { fromPg, loginAad, noteAad, readVaultKeys, reseal, toPg } from '../lib/vault-crypto.ts'

try { process.loadEnvFile('.env.local') } catch {}   // never overrides what is already set
const dry = process.argv.includes('--dry-run')
const vk = readVaultKeys()
if (!vk) {
  console.error('Set LVE_VAULT_KEY and LVE_VAULT_MAC_KEY (each base64, 32 bytes) and LVE_VAULT_KEY_ID first. Use the same LVE_VAULT_MAC_KEY as the app: it never changes.')
  process.exit(1)
}
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret } = process.env
if (!url || !secret) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.')
  process.exit(1)
}
console.log(`Database: ${new URL(url).host}. New key id: ${vk.currentId}.${dry ? ' Dry run: nothing is written.' : ''}`)
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })

const sealed = (c, n, keyId) => ({ ciphertext: fromPg(c), nonce: fromPg(n), keyId })
async function each(table, columns, fn) {
  let done = 0
  for (;;) {
    const { data, error } = await db.from(table).select(columns).neq('key_id', vk.currentId).not('key_id', 'is', null).order('id').limit(500)
    if (error) throw new Error(`${table}: ${error.code}`)
    if (!data.length) break
    for (const row of data) {
      const patch = fn(row)
      if (!dry) {
        const { error: e } = await db.from(table).update({ ...patch, key_id: vk.currentId }).eq('id', row.id).eq('key_id', row.key_id)
        if (e) throw new Error(`${table} ${row.id}: ${e.code}`)
      }
      done++
    }
    if (dry) break
  }
  console.log(`${table}: ${done}${dry ? ' to re-encrypt (first 500 at most)' : ' re-encrypted'}`)
}

const login = (aadId) => (r) => {
  const s = reseal(vk, sealed(r.secret_ciphertext, r.secret_nonce, r.key_id), loginAad(aadId(r), 'secret'))
  const n = r.notes_ciphertext ? reseal(vk, sealed(r.notes_ciphertext, r.notes_nonce, r.key_id), loginAad(aadId(r), 'notes')) : null
  return { secret_ciphertext: toPg(s.ciphertext), secret_nonce: toPg(s.nonce),
    notes_ciphertext: n ? toPg(n.ciphertext) : null, notes_nonce: n ? toPg(n.nonce) : null }
}
const LOGIN = 'id, key_id, secret_ciphertext, secret_nonce, notes_ciphertext, notes_nonce'
await each('site_credentials', LOGIN, login((r) => r.id))
await each('site_credential_versions', `${LOGIN}, credential_id`, login((r) => r.credential_id))
await each('vault_note_reviews', 'id, key_id, note_kind, note_id, original_ciphertext, original_nonce', (r) => {
  const o = reseal(vk, sealed(r.original_ciphertext, r.original_nonce, r.key_id), noteAad(r.note_kind, r.note_id))
  return { original_ciphertext: toPg(o.ciphertext), original_nonce: toPg(o.nonce) }
})
console.log('Done. When every count above is 0 on a second run, remove LVE_VAULT_PREVIOUS_KEY and _ID.')
