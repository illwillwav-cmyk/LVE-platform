// Crew-safe: zero money/pricing imports. Used by office, supervisor, and tech screens.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'
import type { TaskPriority, TaskStatus } from '@/lib/tasks'

export type JobMaterialRow = Database['public']['Tables']['job_materials']['Row']

export interface TaskLineItem {
  task_id: string
  job_material_id: string
  job_id: string
  quantity: number | null
  material: Pick<JobMaterialRow, 'id' | 'description' | 'manufacturer' | 'part_number' | 'unit' | 'quantity'>
}

export type ScopeGenerationMode = 'smart' | 'scope' | 'phases'

export interface ProposedTask {
  key: string
  title: string
  description: string
  priority: TaskPriority
  requires_photo: boolean
  due_date: string | null
  assigneeIds: string[]
  materialIds: string[]
  source: 'scope' | 'phase' | 'closeout'
  included: boolean
}

type MaterialPhase = 'rough_in' | 'devices' | 'head_end' | 'general'

const SKIP_LINE_RE =
  /^(exclusions?|inclusions?|terms(\s+and\s+conditions)?|payment|warranty|notes?:?|subtotal|total|tax|pricing|quote\s+valid|deposit|balance|scope\s+of\s+work)\b[:\s-]*$/i

const EXCLUSION_HEADING_RE = /^(exclusions?|terms(\s+and\s+conditions)?|payment\s+terms|warranty|not\s+included)\b/i

const PRICE_PHRASE_RE =
  /(?:@?\s*\$\s*\d[\d,]*(?:\.\d{1,4})?(?:\s*\/\s*[a-z]+)?|\b\d+(?:\.\d+)?%\s*(?:markup|margin|tax|discount)\b|\b(?:subtotal|total\s+sell|base\s+sell|unit\s+price|sell\s+price)\s*:?\s*\$?\d[\d,]*(?:\.\d{1,4})?)/gi

/**
 * Strips any dollar amounts, pricing rates, or margin phrases so auto-generated tech tasks
 * never leak financial figures across the Tech Wall.
 */
export function sanitizeCrewText(raw: string): string {
  return raw
    .replace(PRICE_PHRASE_RE, '')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim()
}

export function formatMaterialLine(m: Pick<JobMaterialRow, 'description' | 'part_number' | 'unit' | 'quantity'>): string {
  const qty = Number.isInteger(m.quantity) ? String(m.quantity) : String(Math.round(m.quantity * 100) / 100)
  const unit = m.unit ? ` ${m.unit}` : ''
  const pn = m.part_number ? ` (${m.part_number})` : ''
  return `${qty}${unit} · ${m.description}${pn}`.trim()
}

function classifyMaterial(m: Pick<JobMaterialRow, 'description' | 'manufacturer' | 'part_number'>): MaterialPhase {
  const text = `${m.description} ${m.manufacturer} ${m.part_number}`.toLowerCase()
  if (
    /\b(nvr|dvr|vms|switch|poe\s+switch|rack|patch\s+panel|ups|battery|power\s+supply|altronix|controller|access\s+panel|mercury|enclosure|can|surge|server|monitor|hard\s+drive|hdd|nas|router|firewall|gateway)\b/.test(
      text,
    )
  ) {
    return 'head_end'
  }
  if (
    /\b(camera|dome|bullet|turret|ptz|fisheye|multisensor|anv-|xnv-|qnv-|pnm-|reader|keypad|intercom|door\s+station|speaker|horn|strobe|siren|maglock|strike|rex|request\s+to\s+exit|door\s+contact|sensor|motion|glassbreak|access\s+point|wap|ap\b|mount|backbox|junction\s+box|pendant|wall\s+bracket|corner\s+mount|pole\s+mount)\b/.test(
      text,
    )
  ) {
    return 'devices'
  }
  if (
    /\b(cat5|cat5e|cat6|cat6a|cable|wire|fiber|coax|rg59|rg6|18\/2|18\/4|22\/4|22\/6|composite|emt|pvc|conduit|raintight|connector|coupler|coupling|strap|j-hook|jhook|bridle|bushing|locknut|flex|liquidtight|raceway|wiremold|sleeve|pull\s+string|rj45|keystone|jack|faceplate|biscuit|firestop|putty|zip\s+tie|velcro|screw|anchor)\b/.test(
      text,
    )
  ) {
    return 'rough_in'
  }
  return 'general'
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9/-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'that', 'this', 'will', 'all', 'per', 'new',
  'existing', 'install', 'installation', 'provide', 'supply', 'furnish', 'labor', 'labour', 'work',
  'area', 'site', 'building', 'location', 'locations', 'system', 'systems', 'unit', 'units', 'each',
])

function matchMaterialsToText(text: string, materials: JobMaterialRow[]): string[] {
  const lower = text.toLowerCase()
  const tokens = new Set(tokenize(text))
  const matched: string[] = []

  const mentionsRoughIn = /\b(conduit|emt|pvc|cable|cabling|wire|wiring|cat6|cat5|pull|pathway|rough[- ]?in|trench|raceway|j-hook)\b/.test(lower)
  const mentionsCamera = /\b(camera|cameras|dome|bullet|turret|ptz|cctv|video|surveillance|mount|aim)\b/.test(lower)
  const mentionsAccess = /\b(door|reader|badge|access\s+control|maglock|strike|rex|intercom|keypad|gate)\b/.test(lower)
  const mentionsHeadEnd = /\b(nvr|dvr|switch|rack|head[- ]?end|patch|server|power\s+supply|ups|panel|mdf|idf|closet)\b/.test(lower)

  for (const m of materials) {
    const partLower = m.part_number.trim().toLowerCase()
    if (partLower.length >= 3 && lower.includes(partLower)) {
      matched.push(m.id)
      continue
    }
    const mTokens = tokenize(`${m.description} ${m.manufacturer}`)
    const overlap = mTokens.filter((t) => tokens.has(t)).length
    if (overlap >= 2 || (overlap === 1 && mTokens.length <= 2)) {
      matched.push(m.id)
      continue
    }
    const phase = classifyMaterial(m)
    const mLower = `${m.description} ${m.manufacturer} ${m.part_number}`.toLowerCase()
    if (mentionsRoughIn && phase === 'rough_in') {
      matched.push(m.id)
    } else if (mentionsCamera && /\b(camera|dome|bullet|turret|ptz|anv-|xnv-|qnv-|pnm-|mount|backbox|bracket)\b/.test(mLower)) {
      matched.push(m.id)
    } else if (mentionsAccess && /\b(reader|keypad|intercom|maglock|strike|rex|door|access)\b/.test(mLower)) {
      matched.push(m.id)
    } else if (mentionsHeadEnd && phase === 'head_end') {
      matched.push(m.id)
    }
  }
  return matched
}

function parseScopeBullets(scopeText: string): string[] {
  const rawLines = scopeText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())

  const items: string[] = []
  let inExcludedSection = false

  for (const raw of rawLines) {
    if (!raw) continue
    if (EXCLUSION_HEADING_RE.test(raw)) {
      inExcludedSection = true
      continue
    }
    if (/^(inclusions?|scope\s+of\s+work|deliverables?)\b/i.test(raw)) {
      inExcludedSection = false
      continue
    }
    if (inExcludedSection) continue

    const stripped = raw.replace(/^([-•*▪◦‣]|\d+[.)]|[a-z][.)])\s+/i, '').trim()
    const clean = sanitizeCrewText(stripped)
    if (!clean || clean.length < 4 || SKIP_LINE_RE.test(clean)) continue

    // If a single paragraph has multiple sentences separated by ". " and is long, split into actionable tasks.
    if (clean.length > 180 && clean.includes('. ')) {
      for (const sentence of clean.split(/(?<=\.)\s+/)) {
        const s = sentence.replace(/\.$/, '').trim()
        if (s.length >= 6 && !SKIP_LINE_RE.test(s)) items.push(s)
      }
    } else {
      items.push(clean.replace(/\.$/, ''))
    }
  }
  return items
}

function shortenTitle(text: string): { title: string; extraDescription: string } {
  if (text.length <= 85) return { title: text, extraDescription: '' }
  const cut = text.lastIndexOf(' ', 82)
  const title = `${text.slice(0, cut > 40 ? cut : 82).trim()}…`
  return { title, extraDescription: text }
}

function buildPhaseTasks(materials: JobMaterialRow[], excludeIds = new Set<string>()): ProposedTask[] {
  const remaining = materials.filter((m) => !excludeIds.has(m.id) && m.quantity > 0)
  const buckets: Record<MaterialPhase, JobMaterialRow[]> = {
    rough_in: [],
    devices: [],
    head_end: [],
    general: [],
  }
  for (const m of remaining) buckets[classifyMaterial(m)].push(m)

  const out: ProposedTask[] = []

  if (buckets.rough_in.length > 0) {
    out.push({
      key: 'phase-rough-in',
      title: 'Rough-in pathway, conduit & cabling',
      description: [
        'Run pathway/conduit, pull and label all cables per site plan, and leave service loops at each device & head-end:',
        ...buckets.rough_in.map((m) => `• ${formatMaterialLine(m)}`),
      ].join('\n'),
      priority: 'normal',
      requires_photo: true,
      due_date: null,
      assigneeIds: [],
      materialIds: buckets.rough_in.map((m) => m.id),
      source: 'phase',
      included: true,
    })
  }

  if (buckets.devices.length > 0) {
    out.push({
      key: 'phase-devices',
      title: `Mount & install field devices (${buckets.devices.length} line${buckets.devices.length === 1 ? '' : 's'})`,
      description: [
        'Mount, weatherproof, terminate, and secure field devices:',
        ...buckets.devices.map((m) => `• ${formatMaterialLine(m)}`),
      ].join('\n'),
      priority: 'normal',
      requires_photo: true,
      due_date: null,
      assigneeIds: [],
      materialIds: buckets.devices.map((m) => m.id),
      source: 'phase',
      included: true,
    })
  }

  if (buckets.head_end.length > 0) {
    out.push({
      key: 'phase-head-end',
      title: 'Install & dress head-end equipment',
      description: [
        'Mount head-end gear, dress and label patch cables, and verify power/PoE:',
        ...buckets.head_end.map((m) => `• ${formatMaterialLine(m)}`),
      ].join('\n'),
      priority: 'normal',
      requires_photo: true,
      due_date: null,
      assigneeIds: [],
      materialIds: buckets.head_end.map((m) => m.id),
      source: 'phase',
      included: true,
    })
  }

  if (buckets.general.length > 0) {
    out.push({
      key: 'phase-general',
      title: 'Install remaining job materials & hardware',
      description: [
        'Verify and install remaining materials on site:',
        ...buckets.general.map((m) => `• ${formatMaterialLine(m)}`),
      ].join('\n'),
      priority: 'normal',
      requires_photo: false,
      due_date: null,
      assigneeIds: [],
      materialIds: buckets.general.map((m) => m.id),
      source: 'phase',
      included: true,
    })
  }

  return out
}

/**
 * Deciphers a job's scope of work text + job_materials line items into a structured,
 * crew-safe tech task list with linked line items.
 */
export function decipherScopeToTasks(
  scopeText: string,
  materials: JobMaterialRow[],
  mode: ScopeGenerationMode = 'smart',
): ProposedTask[] {
  const positiveMaterials = materials.filter((m) => m.quantity > 0)
  const proposed: ProposedTask[] = []

  if (mode === 'phases') {
    proposed.push(...buildPhaseTasks(positiveMaterials))
  } else {
    const bullets = parseScopeBullets(scopeText)
    const coveredMaterialIds = new Set<string>()

    bullets.forEach((bullet, idx) => {
      const materialIds = matchMaterialsToText(bullet, positiveMaterials)
      materialIds.forEach((id) => coveredMaterialIds.add(id))
      const { title, extraDescription } = shortenTitle(bullet)
      const needsPhoto = /\b(mount|install|camera|aim|conduit|rack|panel|door|reader|intercom|test|verify|closeout|photo)\b/i.test(bullet)
      const matLines = positiveMaterials
        .filter((m) => materialIds.includes(m.id))
        .map((m) => `• ${formatMaterialLine(m)}`)
      const descParts = [extraDescription, matLines.length ? `Materials:\n${matLines.join('\n')}` : ''].filter(Boolean)

      proposed.push({
        key: `scope-${idx}`,
        title,
        description: descParts.join('\n\n'),
        priority: 'normal',
        requires_photo: needsPhoto,
        due_date: null,
        assigneeIds: [],
        materialIds,
        source: 'scope',
        included: true,
      })
    })

    if (mode === 'smart') {
      // Any job line items not already matched to a scope bullet get grouped into clean phase tasks.
      const uncovered = buildPhaseTasks(positiveMaterials, coveredMaterialIds)
      proposed.push(...uncovered)
    }
  }

  // Always offer a testing/commissioning + closeout task when there are devices/head-end or scope items.
  if (proposed.length > 0) {
    const alreadyHasTest = proposed.some((t) => /\b(test|commission|aim|program|closeout|walkthrough)\b/i.test(t.title))
    if (!alreadyHasTest) {
      proposed.push({
        key: 'closeout-test',
        title: 'Test, program, aim & upload closeout photos',
        description:
          'Verify all devices online, aim/focus cameras or test doors/readers, confirm recordings/alerts, clean up work area, and upload completion photos.',
        priority: 'normal',
        requires_photo: true,
        due_date: null,
        assigneeIds: [],
        materialIds: [],
        source: 'closeout',
        included: true,
      })
    }
  }

  return proposed
}

// ---------------------------------------------------------------------------
// Supabase Queries & Mutations for task_line_items + Scope Task Creation
// ---------------------------------------------------------------------------

export const taskLineItemsKey = (jobId?: string) => ['task-line-items', jobId ?? 'all'] as const
export const jobMaterialsKey = (jobId: string) => ['job-materials', jobId] as const

type MaterialSummary = Pick<JobMaterialRow, 'id' | 'description' | 'manufacturer' | 'part_number' | 'unit' | 'quantity'>

type RawTaskLineItemRow = {
  task_id: string
  job_material_id: string
  job_id: string
  quantity: number | null
  material: MaterialSummary | MaterialSummary[] | null
}

/** Fetches task_line_items grouped by task_id. Crew-safe (no pricing columns). */
export async function fetchTaskLineItems(
  db: SupabaseClient<Database>,
  jobId?: string,
): Promise<Record<string, TaskLineItem[]>> {
  // Use untyped table accessor so this works cleanly even before supabase gen types is re-run.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const untyped = db as SupabaseClient<any>
  const rows = await fetchAll<RawTaskLineItemRow>(async (from, to) => {
    const q = untyped
      .from('task_line_items')
      .select('task_id, job_material_id, job_id, quantity, material:job_materials(id, description, manufacturer, part_number, unit, quantity)')
    const res = await (jobId ? q.eq('job_id', jobId) : q).order('created_at').range(from, to)
    return { data: (res.data as RawTaskLineItemRow[] | null) ?? null, error: res.error }
  })

  const grouped: Record<string, TaskLineItem[]> = {}
  for (const r of rows) {
    const mat = Array.isArray(r.material) ? r.material[0] : r.material
    if (!mat) continue
    const list = grouped[r.task_id] ?? []
    list.push({
      task_id: r.task_id,
      job_material_id: r.job_material_id,
      job_id: r.job_id,
      quantity: r.quantity,
      material: mat,
    })
    grouped[r.task_id] = list
  }
  return grouped
}

export async function fetchJobMaterialsForPicker(
  db: SupabaseClient<Database>,
  jobId: string,
): Promise<JobMaterialRow[]> {
  return fetchAll((from, to) =>
    db.from('job_materials').select('*').eq('job_id', jobId).order('sort_order').order('id').range(from, to),
  )
}

export async function toggleTaskLineItem(
  db: SupabaseClient<Database>,
  taskId: string,
  jobId: string,
  jobMaterialId: string,
  linked: boolean,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const untyped = db as SupabaseClient<any>
  if (linked) {
    const { error } = await untyped
      .from('task_line_items')
      .upsert(
        { task_id: taskId, job_id: jobId, job_material_id: jobMaterialId },
        { onConflict: 'task_id,job_material_id', ignoreDuplicates: true },
      )
    if (error) throw new Error(error.message, { cause: error })
  } else {
    const { error } = await untyped
      .from('task_line_items')
      .delete()
      .match({ task_id: taskId, job_material_id: jobMaterialId })
    if (error) throw new Error(error.message, { cause: error })
  }
}

export interface CreateLinkedTaskInput {
  jobId: string
  title: string
  description: string
  status?: TaskStatus
  priority: TaskPriority
  due_date: string | null
  requires_photo: boolean
  assigneeIds: string[]
  materialIds: string[]
}

/**
 * Creates one or more tasks on a job, assigns techs, and links job_materials line items.
 */
export async function createLinkedTasks(
  db: SupabaseClient<Database>,
  items: CreateLinkedTaskInput[],
  startSortOrder: number,
): Promise<string[]> {
  if (items.length === 0) return []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const untyped = db as SupabaseClient<any>

  const createdIds: string[] = []
  const taskRows = items.map((item, idx) => {
    const id = crypto.randomUUID()
    createdIds.push(id)
    return {
      id,
      job_id: item.jobId,
      title: sanitizeCrewText(item.title.trim()),
      description: sanitizeCrewText(item.description.trim()),
      status: (item.status ?? 'todo') as TaskStatus,
      priority: item.priority,
      due_date: item.due_date || null,
      requires_photo: item.requires_photo,
      sort_order: startSortOrder + idx + 1,
    }
  })

  const { error: taskErr } = await db.from('tasks').insert(taskRows)
  if (taskErr) throw new Error(taskErr.message, { cause: taskErr })

  const assigneeRows = items.flatMap((item, idx) =>
    item.assigneeIds.map((userId) => ({
      task_id: createdIds[idx],
      job_id: item.jobId,
      user_id: userId,
    })),
  )
  if (assigneeRows.length > 0) {
    const { error: assignErr } = await db
      .from('task_assignees')
      .upsert(assigneeRows, { onConflict: 'task_id,user_id', ignoreDuplicates: true })
    if (assignErr) throw new Error(assignErr.message, { cause: assignErr })
  }

  const lineItemRows = items.flatMap((item, idx) =>
    item.materialIds.map((jobMaterialId) => ({
      task_id: createdIds[idx],
      job_id: item.jobId,
      job_material_id: jobMaterialId,
    })),
  )
  if (lineItemRows.length > 0) {
    const { error: linkErr } = await untyped
      .from('task_line_items')
      .upsert(lineItemRows, { onConflict: 'task_id,job_material_id', ignoreDuplicates: true })
    if (linkErr) throw new Error(linkErr.message, { cause: linkErr })
  }

  return createdIds
}
