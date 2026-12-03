// Field guide drafts (docs/field-guides/<system>/NN-*.md) into LVE guides waiting for the owner's review.
// Writes ONE SQL file; it changes nothing by itself. Each guide is made the way the app makes one: as the author,
// role authenticated, through start_guide, an update of the draft, its steps, then status 'submitted', so RLS, the
// author stamp, the revision guard and the "submitted" notice to the leads all run as on the author's own screen.
//
//   node scripts/import-field-guides.ts [--docs=<dir>] [--author=<profile uuid>] [--out=<file.sql>]
//   psql -v ON_ERROR_STOP=1 -v author=<profile uuid> -f <file.sql> <db url>   (when --author is left out)
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/import-field-guides.ts --upload   (after the SQL)
//   node scripts/import-field-guides.ts --folders-sql --out=<file.sql>   (folders on guides already imported)
//   node scripts/import-field-guides.ts --publish-sql [--reviewer=<office profile uuid>] --out=<file.sql>
//   psql -v ON_ERROR_STOP=1 [-v reviewer=<office profile uuid>] -f <file.sql> <db url>
//
// Pictures: a step's illustration and diagram lines leave its text and, with the vendor images that
// <system>/vendor/images.md maps to that step, become captioned step photos. The SQL holds only the text; --upload
// puts the pictures in Storage and on the guide's working copy (or live version). Safe to run again: it skips a
// picture whose file name is already on that version. The key is read from the environment and never printed.
//
// Node 22.18+ runs this .ts file as is (type stripping); no tsx needed. Safe to run again: a guide whose title
// already exists (any version the author can see) is skipped with a NOTICE. Exits 1, listing file and reason, when a
// draft would break a rule; the SQL still holds every other guide.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

// supabase/migrations/20261115060000_guides.sql: the guide_category enum and the no-price check (lib/guide-text hasPrice)
export const CATEGORIES = ['cameras', 'access_control', 'cabling', 'intrusion', 'audio_av', 'networking', 'safety', 'company']
const PRICE = /\$\s*[0-9]/
// folder -> the system's tag
export const SYSTEM_TAGS: Record<string, string> = {
  openeye: 'openeye', 'rbh-axiom': 'rbh', rbh: 'rbh', aiphone: 'aiphone', hanwha: 'hanwha', network: 'network',
  cabling: 'cabling', company: 'company', unifi: 'unifi', verkada: 'verkada', '2n': '2n', altronix: 'altronix',
  'assa-abloy': 'assa-abloy', locks: 'access-control', readers: 'access-control', 'rbh-models': 'rbh', 'camera-models': 'cameras',
}

// directory -> the guide's folder in LVE
export const FOLDERS: Record<string, string> = {
  company: 'Company', '2n': '2N intercoms', aiphone: 'Aiphone intercoms', altronix: 'Altronix power supplies',
  'assa-abloy': 'ASSA ABLOY locks', cabling: 'Cabling', 'camera-models': 'Camera models (Hanwha)', hanwha: 'Hanwha cameras',
  locks: 'Locks and door power', network: 'Network and PoE', openeye: 'OpenEye', 'rbh-axiom': 'RBH Axiom software',
  'rbh-models': 'RBH controllers and wiring', readers: 'Card readers', unifi: 'UniFi', verkada: 'Verkada',
}

// A picture under a step: `src` is relative to the docs folder; `name` is unique in its guide (the upload skips by it).
export type GuideImage = { step: number; src: string; name: string; caption: string }
export type Guide = {
  file: string; title: string; folder: string | null; category: string; tags: string[]; droppedTags: string[]
  summary: string; tools: string; done: string; steps: string[]; images: GuideImage[]; unplaced: string[]
}
// One row of <system>/vendor/images.md: which guide file and step (the guide's own numbering: 3, 11a, B3) it belongs to.
export type VendorImage = { guide: string; step: string; image: string; caption: string; source: string }
type Section = { heading: string; lines: string[] }

export function frontMatter(md: string): { meta: Record<string, string | string[]>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md)
  if (!m) return { meta: {}, body: md }
  const meta: Record<string, string | string[]> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(\w+):\s*(.*)$/.exec(line)
    if (!kv) continue
    const v = kv[2].trim()
    meta[kv[1]] = v.startsWith('[') && v.endsWith(']')
      ? v.slice(1, -1).split(',').map(unquote).filter(Boolean)
      : unquote(v)
  }
  return { meta, body: md.slice(m[0].length) }
}
const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim()

// The text before the first "## " (minus the H1 and the **Category:** line), then each "## " section.
export function sections(body: string): { preamble: string[]; list: Section[] } {
  const preamble: string[] = []
  const list: Section[] = []
  for (const line of body.split(/\r?\n/)) {
    const h = /^##\s+(.*)$/.exec(line)
    if (h) list.push({ heading: h[1].trim(), lines: [] })
    else if (list.length) list.at(-1)!.lines.push(line)
    else if (!/^#\s/.test(line) && !/^\*\*Category:\*\*/.test(line)) preamble.push(line)
  }
  return { preamble, list }
}

const text = (lines: string[]) => lines.map((l) => l.trimEnd()).join('\n').replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n')
const STEPS = /^(full\s+)?steps\b\s*(?:[—–-]\s*(.*))?$/i

// One step per numbered item (number dropped: the app numbers steps). Indented lines stay with their item; a "###"
// heading leads its first step in bold; unnumbered text (a bullet list under a heading) becomes a step of its own.
// `keys` gets, per step, the numbers the guide gave it ("3", and "B3" under a "### B." heading; "11a" as written; and
// "3|<heading>" under a "###" or a bold-only line, for images.md's `3 ("Heading")`).
export function stepsFrom(lines: string[], lead?: string, keys?: string[][]): string[] {
  const steps: string[][] = []
  let cur: string[] | null = null
  let loose = false
  let gap = false
  let letter = ''
  let group = ''
  let pending: string | null = lead ? `**${lead}**` : null
  const keyOf = (raw: string) => {
    const n = /^(\d+[a-z]?)\.\s/.exec(raw)?.[1]
    return n ? [n, ...(letter ? [letter + n] : []), ...(group ? [`${n}|${group}`] : [])] : []
  }
  const start = (first: string[], raw: string) => {
    cur = [...(pending ? [pending] : []), ...first]
    pending = null
    steps.push(cur)
    keys?.push(keyOf(raw))
  }
  for (const raw of lines) {
    const h = /^###\s+(.*)$/.exec(raw)
    if (h) { pending = `**${h[1].trim()}**`; cur = null; letter = /^([A-Z])\.\s/.exec(h[1].trim())?.[1] ?? ''; group = h[1].trim().toLowerCase(); continue }
    const bold = /^\*\*(.+)\*\*\s*$/.exec(raw)
    if (bold) group = bold[1].trim().toLowerCase()
    if (!raw.trim()) { gap = true; continue }
    const item = /^\d+\.\s+(.*)$/.exec(raw)
    if (item) { start([item[1].trim()], raw); loose = false }
    else if (cur && (/^\s/.test(raw) || loose)) { (cur as string[]).push(...(gap ? [''] : []), raw.trim()); keys?.at(-1)!.push(...keyOf(raw)) }
    else { start([raw.trim()], raw); loose = true }
    gap = false
  }
  if (pending) { steps.push([pending]); keys?.push([]) }
  return steps.map((s) => s.join('\n'))
}

const IMAGE = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/
const DIAGRAM = /^\s*(?:[-*]\s+)?\[([^\]]*)\]\(((?:\.\.\/)*diagrams\/[^)\s]+)\)\s*$/
export const ILLUSTRATION = 'Illustration — not a real screenshot'
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)

const INLINE_DIAGRAM = /\[([^\]]*)\]\(((?:\.\.\/)*diagrams\/[^)\s]+)\)/g

// Takes the picture lines out of a step's text; each becomes a captioned image of that step, in the text's order.
// A diagram linked inside a sentence ("Bus layout: [R02](../diagrams/…)") is attached too; the sentence keeps the
// label ("Bus layout: R02") and becomes the caption.
export function pullImages(step: string, system: string): { text: string; found: Omit<GuideImage, 'step' | 'name'>[] } {
  const found: Omit<GuideImage, 'step' | 'name'>[] = []
  const add = (href: string, caption: string) => {
    const src = posix.normalize(posix.join(system, href))
    if (!found.some((f) => f.src === src)) found.push({ src, caption })
  }
  const kept = step.split('\n').flatMap((line) => {
    const img = IMAGE.exec(line)
    const diagram = img ? null : DIAGRAM.exec(line)
    if (img || diagram) {
      const [, alt, href] = (img ?? diagram)!
      const label = alt.replace(/^illustration\s*:\s*/i, '').trim()
      add(href, diagram ? `Diagram: ${label}` : /^illustration\b/i.test(alt) ? `${ILLUSTRATION}: ${label}` : label)
      return []
    }
    const plain = line.replace(INLINE_DIAGRAM, '$1')
    if (plain !== line) for (const m of line.matchAll(INLINE_DIAGRAM)) add(m[2], `Diagram: ${plain.trim().replace(/^[-*]\s+/, '')}`)
    return [plain]
  })
  return { text: text(kept), found }
}

// The first table of a vendor/images.md, read by its header names (the systems order the columns differently).
export function vendorImages(md: string): VendorImage[] {
  const out: VendorImage[] = []
  let cols: string[] | null = null
  for (const line of md.split(/\r?\n/)) {
    if (/^##\s/.test(line) && cols) break
    if (!line.startsWith('|')) continue
    const cells = line.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim())
    if (!cols) { if (cells.some((c) => /^image/i.test(c))) cols = cells.map((c) => c.toLowerCase()); continue }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue
    const get = (re: RegExp) => cells[cols!.findIndex((c) => re.test(c))] ?? ''
    const image = get(/^image/).replace(/^\[([^\]]*)\]\(.*\)$/, '$1').trim()
    if (image) out.push({ guide: get(/^guide/), step: get(/^step/), image, caption: get(/^caption/), source: get(/^source/) })
  }
  return out
}

const item = (line: string) => line.trim().replace(/^(\d+\.|[-*])\s+/, '')

export function toGuide(md: string, system: string, file: string, vendor: VendorImage[] = []): Guide {
  const { meta, body } = frontMatter(md)
  const { preamble, list } = sections(body)
  const get = (re: RegExp) => list.find((s) => re.test(s.heading))
  const used = new Set<Section>()
  const take = (re: RegExp) => { const s = get(re); if (s) used.add(s); return s ? text(s.lines) : '' }

  const quick = take(/^quick steps$/i)
  // the Summary keeps its "Search terms:" line; a separate "## Search terms" section joins it (search_guides reads summary)
  const terms = take(/^search terms$/i)
  const summary = [text(preamble), take(/^summary$/i), terms && `Search terms: ${terms.replace(/\s*\n\s*/g, ' ')}`,
    quick && `Quick steps:\n${quick}`].filter(Boolean).join('\n\n')
  const tools = take(/^tools\b/i)
  const done = take(/^done looks like$/i)
  const safety = take(/^safety( notes)?$/i)
  const verifySection = get(/^verify$/i)
  const sources = take(/^sources$/i)
  if (verifySection) used.add(verifySection)

  const steps: string[] = []
  const keys: string[][] = []
  for (const s of list) {
    const m = STEPS.exec(s.heading)
    if (m) { used.add(s); steps.push(...stepsFrom(s.lines, m[2]?.trim(), keys)) }
  }
  // any other section (wiring overview, port lists, ...) keeps its place as a titled step before the closing ones
  for (const s of list) if (!used.has(s) && text(s.lines)) steps.push(`**${s.heading}**\n${text(s.lines)}`)

  // the VERIFY section, then every VERIFY / COMPANY: line elsewhere, with the section it came from
  const checks = [...new Set([
    ...(verifySection?.lines.filter((l) => l.trim()).map((l) => `- ${item(l)}`) ?? []),
    ...[{ heading: 'Intro', lines: preamble }, ...list].filter((s) => s !== verifySection).flatMap((s) =>
      s.lines.filter((l) => /\bVERIFY\b|\bCOMPANY:/.test(l)).map((l) => `- (${s.heading}) ${item(l)}`)),
  ])]
  if (safety) steps.push(`**Safety**\n${safety}`)
  if (checks.length) steps.push(`**Check before approving (VERIFY)**\n${checks.join('\n')}`)
  if (sources) steps.push(`**Sources**\n${sources}`)

  // Pictures: the vendor's first (in images.md order), then the guide's own illustrations and diagrams (in text order).
  const images: GuideImage[] = []
  const unplaced: string[] = []
  const names = new Set<string>()
  const add = (step: number, src: string, caption: string, kind: string) => {
    let name = `${kind}-${posix.basename(src)}`
    for (let i = 2; names.has(name); i++) name = `${kind}-${i}-${posix.basename(src)}`
    names.add(name)
    images.push({ step, src, name, caption })
  }
  // a step that was only a picture line hands its pictures to the step before it
  const ownSteps: string[] = []
  const own: [number, Omit<GuideImage, 'step' | 'name'>][] = []
  const at = steps.map((s) => {
    const { text: t, found } = pullImages(s, system)
    if (t || !ownSteps.length) ownSteps.push(t)
    for (const f of found) own.push([ownSteps.length - 1, f])
    return ownSteps.length - 1
  })
  for (const v of vendor) {
    const q = /^(\d+[a-z]?)\s+\("(.+)"\)$/.exec(v.step)   // 3 ("Heading"): step 3 under that heading
    const i = q ? keys.findIndex((k) => k.some((x) => x.startsWith(`${q[1]}|`) && x.includes(q[2].toLowerCase())))
      : keys.findIndex((k) => k.includes(v.step))
    if (i < 0) { unplaced.push(`${v.image} (step "${v.step}")`); continue }
    add(at[i], posix.join(system, 'vendor', v.image), [v.caption && sentence(v.caption), v.source].filter(Boolean).join(' '), 'vendor')
  }
  for (const [i, f] of own) add(i, f.src, f.caption, f.src.includes('diagrams/') ? 'diagram' : 'screen')
  images.sort((a, b) => a.step - b.step)   // stable: vendor before own within a step

  const systemTag = SYSTEM_TAGS[system]
  const source = (Array.isArray(meta.tags) ? meta.tags : []).map((t) => t.toLowerCase().replace(/\s+/g, '-'))
  const all = [...new Set([systemTag, 'draft-review', ...source].filter(Boolean))]
  return {
    file, title: typeof meta.title === 'string' ? meta.title.trim() : '', folder: FOLDERS[system] ?? null, category: typeof meta.category === 'string' ? meta.category : '',
    tags: all.slice(0, 10), droppedTags: all.slice(10), summary, tools, done, steps: ownSteps, images, unplaced,
  }
}

// Why the database (or the app's tag rule, lib/guides.ts parseTags) would refuse this guide. Empty = fine.
export function problems(g: Guide, system: string): string[] {
  const out: string[] = []
  if (!SYSTEM_TAGS[system]) out.push(`unknown system folder "${system}" (no system tag for it)`)
  if (!FOLDERS[system]) out.push(`no folder for the directory "${system}"`)
  if (!g.title) out.push('empty title')
  if (!CATEGORIES.includes(g.category)) out.push(`category "${g.category}" is not one of ${CATEGORIES.join(', ')}`)
  if (g.tags.length > 10) out.push('more than 10 tags')
  for (const t of g.tags) if (t.length > 30) out.push(`tag longer than 30 characters: ${t}`)
  const fields: [string, string][] = [['title', g.title], ['summary', g.summary], ['tools', g.tools],
    ['done looks like', g.done], ['tags', g.tags.join(' ')], ...g.steps.map((s, i): [string, string] => [`step ${i + 1}`, s]),
    ...g.images.map((m): [string, string] => [`caption of ${m.name}`, m.caption])]
  for (const [name, value] of fields) {
    const m = PRICE.exec(value)
    if (m) out.push(`price pattern in ${name}: "…${value.slice(Math.max(0, m.index - 20), m.index + 10)}…"`)
  }
  return out
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`

export function toSql(guides: Guide[], author: string | null): string {
  if (guides.some((g) => [g.title, g.summary, g.tools, g.done, g.file, ...g.steps].some((s) => s.includes('$imp$')))) {
    throw new Error('a guide holds "$imp$", the SQL quote tag')
  }
  const who = author ? q(author) : `:'author'`
  const out = [
    `-- ${guides.length} field guides, generated by scripts/import-field-guides.ts. Each one: a new guide and a version`,
    `-- submitted for review, made as the author (role authenticated, auth.uid() = author) so every check and trigger runs.`,
    author ? '' : `-- Run with: psql -v ON_ERROR_STOP=1 -v author=<profile uuid> -f <this file>`,
    'begin;',
    `select set_config('request.jwt.claims', json_build_object('sub', ${who}, 'role', 'authenticated')::text, true);`,
    'set local role authenticated;',
    `do $imp$ begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'author % is not a profile', auth.uid();
  end if;
end $imp$;`,
  ]
  for (const g of guides) {
    const steps = g.steps.map((s, i) => `(v_rev, ${i + 1}, ${q(s)})`).join(',\n    ')
    out.push(`
-- ${g.file}
do $imp$
declare v_rev uuid;
begin
  if exists (select 1 from public.guide_revisions where lower(btrim(title)) = lower(btrim(${q(g.title)}))) then
    raise notice 'skipped, title exists: % (%)', ${q(g.title)}, ${q(g.file)};
    return;
  end if;
  v_rev := public.start_guide(${q(g.title)}, ${q(g.category)});
  update public.guide_revisions set summary = ${q(g.summary)}, tools = ${q(g.tools)}, done_looks_like = ${q(g.done)},
    tags = array[${g.tags.map(q).join(', ')}]::text[], folder = ${g.folder ? q(g.folder) : 'null'} where id = v_rev;
${steps ? `  insert into public.guide_steps (revision_id, sort_order, body) values\n    ${steps};\n` : ''}  update public.guide_revisions set status = 'submitted' where id = v_rev;
  raise notice 'imported: %', ${q(g.title)};
end $imp$;`)
  }
  out.push('commit;', '')
  return out.filter((l) => l !== '').join('\n') + '\n'
}

// --folders-sql: the folder on guides imported before folders existed: their working copy (draft, submitted, sent back)
// and live version, by title (the import's rule). Only a version with no folder yet, so a folder someone chose in LVE
// stays and a second run changes nothing. Those versions are closed to edits (the revision guard), so this one
// transaction turns the guard off for itself: run it as the database owner (postgres), as an owner's data fix.
export function foldersSql(guides: Guide[]): string {
  if (guides.some((g) => `${g.title}${g.folder}`.includes('$fold$'))) throw new Error('a guide holds "$fold$", the SQL quote tag')
  const rows = guides.filter((g) => g.folder).map((g) => `(${q(g.title)}, ${q(g.folder!)})`)
  return [
    `-- Folders for ${rows.length} imported field guides, generated by scripts/import-field-guides.ts --folders-sql. Safe to run again.`,
    `-- Run as postgres: psql -v ON_ERROR_STOP=1 -f <this file> <db url>`,
    'begin;',
    'alter table public.guide_revisions disable trigger guide_revisions_guard;',
    'create temp table import_folders (title text not null, folder text not null) on commit drop;',
    `insert into import_folders (title, folder) values
  ${rows.join(',\n  ')};`,
    `do $fold$
declare n int; t text;
begin
  update public.guide_revisions r set folder = f.folder from import_folders f
    where lower(btrim(r.title)) = lower(btrim(f.title)) and r.folder is null
      and r.status in ('draft', 'submitted', 'sent_back', 'published');
  get diagnostics n = row_count;
  raise notice 'folder set on % versions', n;
  for t in select f.title from import_folders f where not exists (select 1 from public.guide_revisions r
      where lower(btrim(r.title)) = lower(btrim(f.title)) and r.status in ('draft', 'submitted', 'sent_back', 'published')) loop
    raise notice 'not in LVE: %', t;
  end loop;
end $fold$;`,
    'alter table public.guide_revisions enable trigger guide_revisions_guard;',
    'commit;',
    '',
  ].join('\n')
}

// --publish-sql: approve and publish every imported guide still waiting as it was imported, through the review
// screen's own call (publish_guide_revision) as an office reviewer, so RLS, the guard, the decision stamps (approved
// by, when) and the author's notice all happen as on the screen. Skipped with a NOTICE: not found, already published,
// newest version not submitted, or changed since the import (an edit of a live version, or withdrawn and sent again:
// the import submits each guide seconds after making it). Safe to run again.
export function publishSql(guides: Guide[], reviewer: string | null): string {
  if (guides.some((g) => g.title.includes('$pub$'))) throw new Error('a guide holds "$pub$", the SQL quote tag')
  const who = reviewer ? q(reviewer) : `:'reviewer'`
  return [
    `-- Publish the ${guides.length} imported field guides, generated by scripts/import-field-guides.ts --publish-sql. Safe to run again.`,
    reviewer ? '' : `-- Run with: psql -v ON_ERROR_STOP=1 -v reviewer=<office profile uuid> -f <this file> <db url>`,
    'begin;',
    `select set_config('request.jwt.claims', json_build_object('sub', ${who}, 'role', 'authenticated')::text, true);`,
    'set local role authenticated;',
    `do $pub$
declare
  t text;
  v_guides uuid[];
  v_rev public.guide_revisions;
  n_published int := 0;
  n_skipped int := 0;
begin
  if (select role::text from public.profiles where id = auth.uid()) is distinct from 'office' then
    raise exception 'reviewer % is not an office profile', auth.uid();
  end if;
  foreach t in array array[
    ${guides.map((g) => q(g.title)).join(',\n    ')}
  ]::text[] loop
    select array_agg(distinct guide_id) into v_guides from public.guide_revisions where lower(btrim(title)) = lower(btrim(t));
    if v_guides is null then
      raise notice 'skipped, not in LVE (or only a draft): %', t;
    elsif cardinality(v_guides) > 1 then
      raise notice 'skipped, % guides have this title: %', cardinality(v_guides), t;
    elsif (select published_revision_id from public.guides where id = v_guides[1]) is not null then
      raise notice 'skipped, already published: %', t;
    else
      select * into v_rev from public.guide_revisions where guide_id = v_guides[1] order by created_at desc, id desc limit 1;
      if v_rev.status <> 'submitted' then
        raise notice 'skipped, newest version is %: %', v_rev.status, t;
      elsif v_rev.base_revision_id is not null or v_rev.submitted_at > v_rev.created_at + interval '10 minutes' then
        raise notice 'skipped, changed since the import: %', t;
      else
        perform public.publish_guide_revision(v_rev.id, false);
        n_published := n_published + 1;
        continue;
      end if;
    end if;
    n_skipped := n_skipped + 1;
  end loop;
  raise notice 'published %, skipped %', n_published, n_skipped;
end $pub$;`,
    'commit;',
    '',
  ].filter((l) => l !== '').join('\n') + '\n'
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }

// Which version of each imported guide gets its pictures: the working copy (draft, submitted, sent back) if there is
// one, else the live version. Same title rule as the SQL (any version, case and spaces aside).
type Rev = { id: string; guide_id: string; title: string; status: string; author_id: string; created_at: string }
export function targetRevision(revisions: Rev[], title: string): Rev | null {
  const same = revisions.filter((r) => r.title.trim().toLowerCase() === title.trim().toLowerCase())
  const rank = (r: Rev) => (['draft', 'submitted', 'sent_back'].includes(r.status) ? 2 : r.status === 'published' ? 1 : 0)
  return same.filter((r) => rank(r) > 0).sort((a, b) => rank(b) - rank(a) || b.created_at.localeCompare(a.created_at))[0] ?? null
}

// --upload: each picture to Storage and a guide_files row (photo, on its step), with the service-role key from the
// environment. Skips a picture whose name is already on that version, so it is safe to run again.
async function upload(guides: Guide[], docs: string) {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !key) throw new Error('--upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) in the environment')
  const { createClient } = await import('@supabase/supabase-js')
  const db = createClient(url, key, { auth: { persistSession: false } })
  const revisions: Rev[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('guide_revisions').select('id, guide_id, title, status, author_id, created_at')
      .order('id').range(from, from + 999)
    if (error) throw error
    revisions.push(...data)
    if (data.length < 1000) break
  }
  let added = 0
  let skipped = 0
  for (const g of guides.filter((x) => x.images.length)) {
    const rev = targetRevision(revisions, g.title)
    if (!rev) { console.error(`${g.file}: not imported yet, run the SQL first`); continue }
    const [steps, files] = await Promise.all([
      db.from('guide_steps').select('id').eq('revision_id', rev.id).order('sort_order').order('created_at'),
      db.from('guide_files').select('file_name').eq('revision_id', rev.id),
    ])
    if (steps.error) throw steps.error
    if (files.error) throw files.error
    if (steps.data.length !== g.steps.length) {
      console.error(`${g.file}: the guide has ${steps.data.length} steps in LVE, ${g.steps.length} in the file; edited since, skipped`)
      continue
    }
    const have = new Set(files.data.map((f) => f.file_name))
    for (const m of g.images) {
      if (have.has(m.name)) { skipped++; continue }
      const id = randomUUID()
      const storage_path = `guides/${rev.guide_id}/${id}-${m.name}`
      const body = readFileSync(join(docs, m.src))
      const mime = MIME[m.name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
      const put = await db.storage.from('guide-files').upload(storage_path, body, { contentType: mime })
      if (put.error) throw new Error(`${g.file} ${m.name}: ${put.error.message}`)
      const { error } = await db.from('guide_files').insert({ id, guide_id: rev.guide_id, revision_id: rev.id,
        step_id: steps.data[m.step].id, kind: 'photo', file_name: m.name, storage_path, mime_type: mime,
        size_bytes: statSync(join(docs, m.src)).size, caption: m.caption, uploaded_by: rev.author_id })
      if (error) throw new Error(`${g.file} ${m.name}: ${error.message}`)
      added++
    }
  }
  console.error(`uploaded ${added} pictures, ${skipped} already there`)
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? '']))
  const here = dirname(fileURLToPath(import.meta.url))
  const docs = args.docs || join(here, '../../../docs/field-guides')
  const author = args.author || null
  const reviewer = args.reviewer || null
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (author && !UUID.test(author)) throw new Error(`--author must be a profile uuid, got "${author}"`)
  if (reviewer && !UUID.test(reviewer)) throw new Error(`--reviewer must be a profile uuid, got "${reviewer}"`)
  const good: Guide[] = []
  const rejected: string[] = []
  const counts: Record<string, number> = {}
  const titles = new Map<string, string>()
  for (const system of readdirSync(docs, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'diagrams').map((d) => d.name).sort()) {
    counts[system] = 0
    const vendorFile = join(docs, system, 'vendor', 'images.md')
    const vendor = existsSync(vendorFile) ? vendorImages(readFileSync(vendorFile, 'utf8')) : []
    for (const name of readdirSync(join(docs, system)).filter((n) => /^\d+-.*\.md$/.test(n)).sort()) {
      const file = `${system}/${name}`
      const g = toGuide(readFileSync(join(docs, system, name), 'utf8'), system, file, vendor.filter((v) => v.guide === name))
      const why = problems(g, system)
      const missing = g.images.filter((m) => !existsSync(join(docs, m.src)))
      if (missing.length) console.error(`${file}: picture not found, left out: ${missing.map((m) => m.src).join(', ')}`)
      g.images = g.images.filter((m) => !missing.includes(m))
      if (g.unplaced.length) console.error(`${file}: no step for vendor image ${g.unplaced.join(', ')}`)
      const key = g.title.toLowerCase()
      if (titles.has(key)) why.push(`same title as ${titles.get(key)}`)
      if (why.length) { rejected.push(`${file}: ${why.join('; ')}`); continue }
      titles.set(key, file)
      if (g.droppedTags.length) console.error(`${file}: kept 10 tags, dropped ${g.droppedTags.join(', ')}`)
      good.push(g)
      counts[system]++
    }
  }
  const pictures = good.reduce((n, g) => n + g.images.length, 0)
  if ('upload' in args) {
    await upload(good, docs)
  } else {
    const sql = 'folders-sql' in args ? foldersSql(good) : 'publish-sql' in args ? publishSql(good, reviewer) : toSql(good, author)
    if (args.out) writeFileSync(args.out, sql)
    else process.stdout.write(sql)
  }
  console.error(`pictures: ${pictures}`)
  console.error(`guides: ${good.length} (${Object.entries(counts).map(([s, n]) => `${s} ${n}`).join(', ')})${args.out ? ` -> ${basename(args.out)}` : ''}`)
  if (rejected.length) {
    console.error(`REJECTED ${rejected.length}:\n  ${rejected.join('\n  ')}`)
    process.exit(1)
  }
}

if (import.meta.main) await main()
