// Loads a Jobber "Products & Services" CSV export into the catalogue, as an office user. Re-runnable.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... IMPORT_AS_PROFILE_ID=<office profile> \
//     node scripts/import-jobber-csv.mjs --csv=<file> [--dry-run]
// - Rows with no price and no cost are skipped (placeholders like "Discount", "Sales Tax").
// - Cost: Jobber's Unit Cost. With only a Unit Price, cost = price ÷ ((1 + overhead) × (1 + material markup)),
//   so a bid sells the item at the Jobber price under today's company settings.
// - A row whose Jobber ID is already on an item updates that item. A row whose name equals an existing item's part
//   number (a vendor price-list item) is merged into it: it gains the Jobber ID, and Jobber's cost when Jobber has one.
// - Otherwise a new item, shaped like the app's own Jobber import (lib/jobber/sync.ts toItemRow).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]))
const dryRun = args['dry-run'] === true
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IMPORT_AS_PROFILE_ID } = process.env
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !IMPORT_AS_PROFILE_ID || !args.csv) {
  console.error('Need SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IMPORT_AS_PROFILE_ID and --csv=<file>')
  process.exit(1)
}

export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(f); f = '' }
    else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = '' }
    else f += c
  }
  if (f || row.length) { row.push(f); rows.push(row) }
  return rows
}
const cents = (dollars) => Math.round(Number(dollars) * 100)
// "ANO-L7012R" is a part number; "Labor" or "Door Spring" is not.
const looksLikePart = (s) => /\d/.test(s) && /^[A-Za-z0-9][A-Za-z0-9\-/.+_ ]*$/.test(s) && !/\s{2}/.test(s)
assert.deepEqual(parseCsv('a,"b, ""c""",d\n1,2,3\n'), [['a', 'b, "c"', 'd'], ['1', '2', '3']])
assert.equal(cents('135.75'), 13575)
assert(looksLikePart('ANO-L7012R') && !looksLikePart('Labor'))

const [head, ...body] = parseCsv(readFileSync(args.csv, 'utf8').replace(/^﻿/, ''))
for (const col of ['Name / Part #', 'Description', 'Type', 'Unit Price', 'Unit Cost', 'Jobber ID']) assert(head.includes(col), `CSV has no "${col}" column`)
const recs = body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])))

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const must = (label, { data, error }) => { if (error) throw new Error(`${label}: ${error.message}`); return data }
const profile = must('profile', await admin.from('profiles').select('role, full_name').eq('id', IMPORT_AS_PROFILE_ID).maybeSingle())
if (profile?.role !== 'office') throw new Error('IMPORT_AS_PROFILE_ID must be an office profile')
const { user } = must('user', await admin.auth.admin.getUserById(IMPORT_AS_PROFILE_ID))
const link = must('magic link', await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email }))
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
must('sign in', await db.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token }))

const settings = must('settings', await db.from('company_settings').select('default_material_markup_bp, default_overhead_bp').single())
const factor = (1 + settings.default_overhead_bp / 10000) * (1 + settings.default_material_markup_bp / 10000)

const items = []
for (let from = 0; ; from += 1000) {
  const page = must('items', await db.from('items').select('id, name, manufacturer, part_number, description, jobber_id, unit_cost_cents').order('id').range(from, from + 999))
  items.push(...page)
  if (page.length < 1000) break
}
const byJobber = new Map(items.filter((i) => i.jobber_id).map((i) => [i.jobber_id, i]))
const byPart = new Map()
for (const i of items) if (i.part_number.trim()) {
  const k = i.part_number.trim().toLowerCase()
  byPart.set(k, byPart.has(k) ? null : i) // null = more than one item has it; never guess between them
}

const summary = { rows: recs.length, skippedNoPrice: 0, inserted: 0, updated: 0, merged: 0, unchanged: 0, costFromPrice: 0, ambiguous: [] }
const inserts = [], updates = []
for (const r of recs) {
  const hasCost = r['Unit Cost'] !== '' && Number(r['Unit Cost']) > 0
  const price = Number(r['Unit Price'] || 0)
  if (!hasCost && !(price > 0)) { summary.skippedNoPrice++; continue }
  const cost = hasCost ? cents(r['Unit Cost']) : Math.round((price * 100) / factor)
  if (!hasCost) summary.costFromPrice++
  const name = r['Name / Part #']
  const existing = byJobber.get(r['Jobber ID'])
  if (existing) {
    // A vendor item merged with this row keeps its price-list description, and its cost unless Jobber has a real one.
    const vendor = existing.manufacturer.trim() !== ''
    const patch = {}
    if ((hasCost || !vendor) && Number(existing.unit_cost_cents) !== cost) patch.unit_cost_cents = cost
    if (!vendor && r.Description && existing.description !== r.Description) patch.description = r.Description
    if (Object.keys(patch).length) {
      updates.push([existing.id, patch]); summary.updated++
      if (args.debug) console.error(name, JSON.stringify(patch), '| was', existing.unit_cost_cents, JSON.stringify(existing.description).slice(0, 80))
    } else summary.unchanged++
    continue
  }
  const match = byPart.get(name.toLowerCase())
  if (match === null) { summary.ambiguous.push(name); continue }
  if (match && !match.jobber_id) {
    updates.push([match.id, { jobber_id: r['Jobber ID'], ...(hasCost ? { unit_cost_cents: cost } : {}) }])
    summary.merged++
    continue
  }
  inserts.push({
    jobber_id: r['Jobber ID'], name, description: r.Description, category: r.Type.toLowerCase(),
    part_number: looksLikePart(name) ? name : '', unit_cost_cents: cost,
  })
  summary.inserted++
}

if (!dryRun) {
  for (let i = 0; i < inserts.length; i += 500) must('insert', await db.from('items').insert(inserts.slice(i, i + 500)).select('id'))
  for (const [id, patch] of updates) must(`update ${id}`, await db.from('items').update(patch).eq('id', id).select('id'))
}
console.log(JSON.stringify({ dryRun, asProfile: profile.full_name, costFactor: Number(factor.toFixed(4)), ...summary }, null, 2))
