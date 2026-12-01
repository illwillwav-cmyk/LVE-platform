// Vendor import: price-list rows into the catalogue, vendor manuals into published guides, and guide links from each
// manual to the catalogue items it covers. Safe to run again (the vendor folder is still syncing): items match on
// manufacturer + part number, guides on a "file:<sha256>" tag, links on (guide, item).
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... IMPORT_AS_PROFILE_ID=<office profile id> \
//     node scripts/import-vendors.mjs --parsed=<dir of parser *.json> --docs=<docs.json> [--dry-run] [--only=items|guides]
//
// How it acts as the office user: the service role key is used only to look up that profile's email and mint a
// one-time magic-link token for it (auth.admin.generateLink sends no email); the token is traded for a real session.
// Every write then goes through the API as that person, so RLS, the guide guards and auth.uid() stamps (author,
// uploaded_by, created_by) behave exactly as on the office's own screens, with no SQL helper and no JWT secret.
import { createClient } from '@supabase/supabase-js'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import assert from 'node:assert/strict'

const BUCKET = 'guide-files'            // lib/guides.ts GUIDE_FILES_BUCKET
const MAX_FILE_BYTES = 50 * 1024 * 1024 // lib/job-files.ts MAX_FILE_BYTES, the bucket's own limit
const CHUNK = 500
const VENDOR_TAG = 'vendor manual'
const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }
// Guides an earlier run made from files later ruled out of the library, by their file tag. Removed on the next run.
// (Solink - Deployment Process.pdf was retired once, then added back by the owner on 2026-11-17: it holds no pay figures.)
const RETIRED_FILE_TAGS = {}
const NEVER_UPLOAD = /\.(pfx|p12|pem|key|cer|crt|exe|msi|dmg|pkg|zip|7z|rar|bin|fw|img)$|tomcat|password|bank|certificate/i

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]))
const dryRun = args['dry-run'] === true
const only = args.only
if (only && !['items', 'guides'].includes(only)) throw new Error('--only must be items or guides')
if (!args.parsed || !args.docs) throw new Error('Pass --parsed=<folder of parsed *.json> and --docs=<docs.json>')
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IMPORT_AS_PROFILE_ID } = process.env
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !IMPORT_AS_PROFILE_ID) {
  throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and IMPORT_AS_PROFILE_ID')
}

// ---- Pure helpers (self-checked below)

const itemKey = (manufacturer, partNumber) => `${manufacturer.trim().toLowerCase()}|${partNumber.trim().toLowerCase()}`
// lib/job-files.ts safeName, so stored paths look like the app's own uploads
function safeName(name) {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_')
  if (safe.length <= 100) return safe || 'file'
  const dot = safe.lastIndexOf('.')
  const extension = dot > 0 && safe.length - dot <= 20 ? safe.slice(dot) : ''
  return safe.slice(0, 100 - extension.length) + extension
}
// The parser's short name; older parsed files have none, so the description's first clause, else the part number.
// oldItemName is that first-clause rule alone: an item still carrying it was named by this script, not by the office.
const oldItemName = (row) => (row.description.split(/[,;]/)[0].trim().slice(0, 80) || row.part_number.trim())
const itemName = (row) => row.name?.trim() || oldItemName(row)
const hasPrice = (text) => /\$\s*\d/.test(text) // the database's guide_revisions_no_price pattern
function matchesDoc(partNumber, doc) {
  const p = partNumber.trim().toLowerCase()
  return doc.part_numbers.some((n) => n.trim().toLowerCase() === p)
    || doc.family_patterns.some((f) => f.trim() && p.includes(f.trim().toLowerCase())) // contains covers prefix
}
assert.equal(itemKey(' Hanwha Vision ', ' tno-A26081 '), 'hanwha vision|tno-a26081')
assert.equal(itemName({ description: '26MP Bullet, 30fps', part_number: 'X' }), '26MP Bullet')
assert.equal(itemName({ description: '', part_number: ' X1 ' }), 'X1')
assert.equal(itemName({ name: ' Mini Dome ', description: '5MP, dome', part_number: 'X' }), 'Mini Dome')
assert.ok(matchesDoc('AXIS C1310-E MK II 02', { part_numbers: [], family_patterns: ['c1310-e'] }))
assert.ok(matchesDoc(' C1310-E Mk II ', { part_numbers: ['c1310-e mk ii'], family_patterns: [] }))
assert.ok(!matchesDoc('XNV-6080', { part_numbers: ['XNV'], family_patterns: [' '] }))
assert.ok(hasPrice('costs $ 5') && !hasPrice('US$ only'))
assert.equal(safeName('Solink Self Install Guide (2).pdf'), 'Solink_Self_Install_Guide__2_.pdf')

// ---- Clients: service role for the lookup, then a session as the named office profile

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const must = (label, { data, error }) => {
  if (error) throw new Error(`${label}: ${error.message}`)
  return data
}
const profile = must('profile', await admin.from('profiles').select('id, role, full_name').eq('id', IMPORT_AS_PROFILE_ID).maybeSingle())
if (profile?.role !== 'office') throw new Error(`IMPORT_AS_PROFILE_ID must be an office profile (got ${profile?.role ?? 'none'})`)
const { user } = must('user', await admin.auth.admin.getUserById(IMPORT_AS_PROFILE_ID))
const link = must('magic link', await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email }))
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
must('sign in', await db.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token }))
const uid = IMPORT_AS_PROFILE_ID

async function fetchAll(query) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const page = must('read', await query().range(from, from + 999))
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}
const chunks = (xs) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK))

const summary = { items: { inserted: 0, updated: 0, unchanged: 0, duplicateRowsSkipped: 0 },
  guides: { created: 0, unchanged: 0, retired: [] }, links: { added: 0, existing: 0 }, filesSkipped: [], msrpRows: 0, notes: [] }

// ---- 1. Catalogue

const parsedFiles = readdirSync(args.parsed).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort()
const rows = []
const seen = new Set()
for (const f of parsedFiles) {
  for (const r of JSON.parse(readFileSync(join(args.parsed, f), 'utf8'))) {
    assert.ok(r.manufacturer?.trim() && r.part_number?.trim(), `${f}: row without manufacturer or part number`)
    assert.ok(Number.isInteger(r.unit_cost_cents) && r.unit_cost_cents >= 0, `${f}: ${r.part_number} cost is not whole cents`)
    const k = itemKey(r.manufacturer, r.part_number)
    if (seen.has(k)) { summary.items.duplicateRowsSkipped++; continue }
    seen.add(k)
    rows.push(r)
  }
}
summary.msrpRows = rows.filter((r) => r.price_basis === 'msrp').length

const ITEM_COLS = 'id, name, manufacturer, part_number, description, unit_cost_cents, jobber_id'
let items = await fetchAll(() => db.from('items').select(ITEM_COLS).order('id'))
if (only !== 'guides') {
  const byKey = new Map()
  for (const i of items) {
    const k = itemKey(i.manufacturer, i.part_number)
    byKey.set(k, [...(byKey.get(k) ?? []), i])
  }
  const inserts = []
  const updates = []
  for (const r of rows) {
    const description = r.description.trim()
    const matches = byKey.get(itemKey(r.manufacturer, r.part_number))
    if (!matches) {
      // The Items page's newItem() defaults, unconfirmed and untyped so the office confirms the type.
      inserts.push({ name: itemName(r), description, category: r.category ?? '', manufacturer: r.manufacturer.trim(),
        part_number: r.part_number.trim(), unit: r.unit || 'ea', measure: 'count', unit_cost_cents: r.unit_cost_cents,
        is_active: true, device_type: null, device_type_confirmed: false })
      continue
    }
    for (const m of matches) {
      const u = {}
      if (m.description !== description) u.description = description
      // an item merged with Jobber keeps Jobber's cost (what the company pays), never the price list's
      if (!m.jobber_id && Number(m.unit_cost_cents) !== r.unit_cost_cents) u.unit_cost_cents = r.unit_cost_cents
      // rename only items still named by the old first-clause rule; a name the office typed stays
      const name = itemName(r)
      if (m.name !== name && m.name === oldItemName({ description: m.description ?? '', part_number: m.part_number })) u.name = name
      if (Object.keys(u).length) updates.push({ id: m.id, ...u })
      else summary.items.unchanged++
    }
  }
  summary.items.inserted = inserts.length
  summary.items.updated = updates.length
  if (!dryRun) {
    for (const c of chunks(inserts)) must('insert items', await db.from('items').insert(c).select('id'))
    // Only description, cost and a script-made name: type, cable kind, capacities and confirmations stay as the office left them.
    for (const c of chunks(updates)) {
      for (let i = 0; i < c.length; i += 25) {   // 25 at a time; an update by id never creates a row, unlike an upsert
        await Promise.all(c.slice(i, i + 25).map(async ({ id, ...u }) => must('update item', await db.from('items')
          .update(u).eq('id', id).select('id'))))
      }
    }
    if (inserts.length) items = await fetchAll(() => db.from('items').select(ITEM_COLS).order('id'))
  } else {
    // dry run: count links against the items this run would add too
    items = [...items, ...inserts.map((r, i) => ({ ...r, id: `new-${i}` }))]
  }
  summary.notes.push(`${summary.msrpRows} rows are list price (MSRP), not dealer cost; items has no notes column, so this is not recorded on the item.`)
}

// ---- 2 and 3. Guides and links

if (only !== 'items') {
  const docs = JSON.parse(readFileSync(args.docs, 'utf8'))
  const mine = await fetchAll(() => db.from('guide_revisions').select('guide_id, status, tags').contains('tags', [VENDOR_TAG]).order('id'))
  // Retire guides this script made from files ruled out since. Published guides cannot be deleted by any user (RLS
  // guides_delete covers unpublished drafts only), so this one delete uses the service role, limited to a guide this
  // profile created whose revisions carry both the vendor-manual tag and the retired file's tag. Links, task
  // attachments, revisions and file rows cascade; the stored PDF is removed too.
  for (const [tag, why] of Object.entries(RETIRED_FILE_TAGS)) {
    for (const guideId of new Set(mine.filter((r) => r.tags.includes(tag)).map((r) => r.guide_id))) {
      const g = must('retired guide', await admin.from('guides').select('id, created_by').eq('id', guideId).maybeSingle())
      if (!g || g.created_by !== uid) { summary.notes.push(`left guide ${guideId} (${tag}): not created by the import profile`); continue }
      summary.guides.retired.push({ guide: guideId, why })
      if (dryRun) continue
      const paths = must('retired files', await admin.from('guide_files').select('storage_path').eq('guide_id', guideId)).map((f) => f.storage_path)
      must('delete guide', await admin.from('guides').delete().eq('id', guideId).eq('created_by', uid).select('id'))
      if (paths.length) must('remove files', await admin.storage.from(BUCKET).remove(paths))
    }
  }
  for (const doc of docs) {
    // doc.file is one path, or a list of paths for a guide made of several files (a manual plus its pictures)
    const paths = [].concat(doc.file)
    const name = basename(paths[0])
    const skip = (why) => summary.filesSkipped.push({ file: name, why })
    const bad = paths.map((f) => {
      const n = basename(f)
      if (NEVER_UPLOAD.test(n)) return `${n}: not a manual type that may be uploaded`
      if (!MIME[extname(n).toLowerCase()]) return `${n}: not a PDF or picture`
      if (!existsSync(f)) return `${n}: missing (not synced yet?)`
      const size = statSync(f).size
      if (size === 0) return `${n}: empty (not synced yet?)`
      if (size > MAX_FILE_BYTES) return `${n}: over 50 MB`
      return null
    }).filter(Boolean)
    if (bad.length) { skip(bad.join('; ')); continue }
    const text = [doc.title, doc.summary, doc.brand].join(' ')
    if (hasPrice(text)) { skip('title or summary holds a dollar figure'); continue }

    const files = paths.map((f) => ({ name: basename(f), bytes: readFileSync(f) }))
    const hash = createHash('sha256')
    for (const f of files) hash.update(f.bytes)
    const fileTag = `file:${hash.digest('hex').slice(0, 16)}`
    let guideId = mine.find((r) => r.status === 'published' && r.tags.includes(fileTag))?.guide_id
    if (guideId) summary.guides.unchanged++
    else if (dryRun) { summary.guides.created++; guideId = null }
    else {
      guideId = await createGuide(doc, files, fileTag)
      summary.guides.created++
    }

    const targets = items.filter((i) => matchesDoc(i.part_number, doc))
    const have = guideId ? new Set(must('links', await db.from('guide_links').select('item_id').eq('guide_id', guideId)).map((l) => l.item_id)) : new Set()
    const missing = targets.filter((i) => !have.has(i.id))
    summary.links.existing += targets.length - missing.length
    summary.links.added += missing.length
    if (!dryRun && missing.length) {
      // the guide_links_to_open_tasks trigger adds the guide to open tasks of active jobs whose section holds the item
      for (const c of chunks(missing)) must('link', await db.from('guide_links').insert(c.map((i) => ({ guide_id: guideId, item_id: i.id }))).select('id'))
    }
  }
}

// One guide, one published version: the same calls the guide editor makes (start_guide, steps, attachment upload,
// publish_guide_revision). A failure discards the unpublished guide so the next run starts clean.
async function createGuide(doc, files, fileTag) {
  const revisionId = must('start guide', await db.rpc('start_guide', { p_title: doc.title.trim(), p_category: doc.category }))
  const { guide_id: guideId } = must('guide', await db.from('guide_revisions').update({
    summary: doc.summary.trim(), tags: [doc.brand.trim(), VENDOR_TAG, fileTag],
  }).eq('id', revisionId).select('guide_id').single())
  try {
    const { id: stepId } = must('step', await db.from('guide_steps')
      .insert({ revision_id: revisionId, sort_order: 1, body: doc.step?.trim() || 'Open the attached manual.' }).select('id').single())
    for (const f of files) {
      const mime = MIME[extname(f.name).toLowerCase()]
      const storage_path = `guides/${guideId}/${uid}/${randomUUID()}-${safeName(f.name)}`
      must('upload', await db.storage.from(BUCKET).upload(storage_path, f.bytes, { contentType: mime }))
      // pictures show on the step as photos; PDFs are the guide's attachments
      const photo = mime.startsWith('image/')
      must('file row', await db.from('guide_files').insert({ guide_id: guideId, revision_id: revisionId, step_id: photo ? stepId : null, kind: photo ? 'photo' : 'attachment',
        file_name: f.name, storage_path, mime_type: mime, size_bytes: f.bytes.length }))
    }
    must('publish', await db.rpc('publish_guide_revision', { p_revision_id: revisionId }))
    return guideId
  } catch (e) {
    await db.from('guides').delete().eq('id', guideId)
    throw e
  }
}

console.log(JSON.stringify({ dryRun, only: only ?? 'all', asProfile: profile.full_name, ...summary }, null, 2))
