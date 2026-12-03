// One-off backfill for site search (AGENTS.md 4v): reads the words in every site file uploaded before
// 20261201180000_site_search.sql (PDFs, .docx, text files) into site_file_texts. Prints counts and file names only.
//
//   NEXT_PUBLIC_SUPABASE_URL=<project url> SUPABASE_SECRET_KEY=<secret key> node scripts/site-file-text-backfill.mjs [--dry-run]
//
// Safe to run again: a file that already has its text row is skipped. Run it on hosted only with the owner's OK.
import { createClient } from '@supabase/supabase-js'
import { extractText, textKind } from '../lib/file-text.mjs'

try { process.loadEnvFile('.env.local') } catch {}   // never overrides what is already set
const dry = process.argv.includes('--dry-run')
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret } = process.env
if (!url || !secret) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.')
  process.exit(1)
}
console.log(`Database: ${new URL(url).host}.${dry ? ' Dry run: nothing is written.' : ''}`)
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })

async function all(table, columns) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).order(table === 'site_files' ? 'id' : 'file_id').range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.code}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

const done = new Set((await all('site_file_texts', 'file_id')).map((r) => r.file_id))
const todo = (await all('site_files', 'id, file_name, mime_type, storage_path')).filter((f) => !done.has(f.id) && textKind(f.file_name, f.mime_type))
let read = 0, failed = 0
for (const f of todo) {
  const blob = await db.storage.from('job-files').download(f.storage_path)
  if (blob.error) { failed++; console.error(`Could not download ${f.file_name}`); continue }
  let body = ''
  try { body = await extractText(new Uint8Array(await blob.data.arrayBuffer()), f.file_name, f.mime_type) }
  catch { console.error(`No text read from ${f.file_name} (damaged or locked); stored empty`) }
  if (!dry) {
    const { error } = await db.from('site_file_texts').upsert({ file_id: f.id, body })
    if (error) { failed++; console.error(`${f.file_name}: ${error.code}`); continue }
  }
  read++
}
console.log(`${todo.length} files to read, ${read} ${dry ? 'would be stored' : 'stored'}, ${failed} failed.`)
process.exit(failed ? 1 : 0)
