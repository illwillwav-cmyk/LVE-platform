// Customer details and history from Jobber, asking only for fields Jobber's own schema says exist.
// The schema is read at run time (GraphQL introspection), so a field Jobber renames or drops is left out
// instead of failing the whole sync. Pure functions: live.ts supplies the type lookup.
import type { JobberCustomerDetails, JobberField, JobberHistoryItem, JobberJob, JobberJobDetails, JobberNote, JobberPropertyDetails } from './client'

export interface FieldInfo { name: string; type: string; kind: string; list: boolean }
export interface TypeInfo { name: string; kind: string; fields: FieldInfo[]; possibleTypes: string[] }
export type Lookup = (typeName: string) => Promise<TypeInfo | null>

export const TYPE_QUERY = `query TypeInfo($name: String!) {
  __type(name: $name) {
    name kind possibleTypes { name }
    fields { name type { name kind ofType { name kind ofType { name kind ofType { name kind } } } } }
  }
}`
type RawType = { name: string | null; kind: string; ofType?: RawType | null }
export function toTypeInfo(raw: { name: string; kind: string; possibleTypes: { name: string }[] | null;
  fields: { name: string; type: RawType }[] | null } | null): TypeInfo | null {
  if (!raw) return null
  const unwrap = (t: RawType, list = false): { type: string; kind: string; list: boolean } =>
    t.name ? { type: t.name, kind: t.kind, list } : unwrap(t.ofType!, list || t.kind === 'LIST')
  return {
    name: raw.name, kind: raw.kind, possibleTypes: (raw.possibleTypes ?? []).map((p) => p.name),
    fields: (raw.fields ?? []).map((f) => ({ name: f.name, ...unwrap(f.type) })),
  }
}

const SCALAR = new Set(['SCALAR', 'ENUM'])
const field = (t: TypeInfo | null, name: string) => t?.fields.find((f) => f.name === name)
const scalars = (t: TypeInfo | null, names: string[]) => names.filter((n) => SCALAR.has(field(t, n)?.kind ?? ''))

// `{ a b }` of the wanted scalar sub-fields that exist, or null when none do.
async function sub(lookup: Lookup, parent: TypeInfo | null, name: string, wanted: string[]): Promise<string | null> {
  const f = field(parent, name)
  if (!f) return null
  const t = await lookup(f.type)
  // A connection: select its nodes.
  if (field(t, 'nodes')) {
    const nodeType = await lookup(field(t, 'nodes')!.type)
    const got = scalars(nodeType, wanted)
    return got.length ? `{ nodes { ${got.join(' ')} } }` : null
  }
  const got = scalars(t, wanted)
  return got.length ? `{ ${got.join(' ')} }` : null
}

// Each custom-field type gives its label and its first scalar value* field; object values (links, areas) are skipped.
async function customFields(lookup: Lookup, parent: TypeInfo | null): Promise<string | null> {
  const f = field(parent, 'customFields')
  if (!f) return null
  const t = await lookup(f.type)
  const members = t?.possibleTypes.length ? t.possibleTypes : t ? [t.name] : []
  const parts: string[] = []
  for (const m of members) {
    const mt = await lookup(m)
    const value = mt?.fields.find((x) => x.name.startsWith('value') && SCALAR.has(x.kind))
    // Each member's value gets its own alias: same-named fields of different types in one union selection are invalid.
    if (field(mt, 'label') && value) parts.push(`... on ${m} { label v_${m}: ${value.name} }`)
  }
  return parts.length ? `{ __typename ${parts.join(' ')} }` : null
}

const ADDRESS = ['street1', 'street2', 'city', 'province', 'postalCode', 'country']

// Aliased d_* so the basic fields the sync already reads are untouched.
export async function clientDetailSelection(lookup: Lookup): Promise<string> {
  const c = await lookup('Client')
  const parts = scalars(c, ['firstName', 'lastName', 'isCompany', 'isLead', 'jobberWebUri', 'updatedAt', 'leadSource'])
    .map((n) => `d_${n}: ${n}`)
  const add = (alias: string, name: string, sel: string | null) => { if (sel) parts.push(`${alias}: ${name} ${sel}`) }
  add('d_billing', 'billingAddress', await sub(lookup, c, 'billingAddress', ADDRESS))
  add('d_emails', 'emails', await sub(lookup, c, 'emails', ['address', 'description', 'primary']))
  add('d_phones', 'phones', await sub(lookup, c, 'phones', ['number', 'description', 'primary', 'smsAllowed']))
  add('d_tags', 'tags', await sub(lookup, c, 'tags', ['label']))
  add('d_custom', 'customFields', await customFields(lookup, c))
  return parts.join(' ')
}

export async function propertyDetailSelection(lookup: Lookup): Promise<string> {
  const p = await lookup('Property')
  const parts = scalars(p, ['name', 'isBillingAddress', 'jobberWebUri']).map((n) => `d_${n}: ${n}`)
  const custom = await customFields(lookup, p)
  if (custom) parts.push(`d_custom: customFields ${custom}`)
  return parts.join(' ')
}

type Raw = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v : Array.isArray((v as Raw)?.nodes) ? ((v as Raw).nodes as Raw[]) : [])
const fields = (v: unknown): JobberField[] =>
  list(v).map((f) => ({ label: str(f.label), value: str(Object.entries(f).find(([k]) => k.startsWith('v_'))?.[1]) }))
    .filter((f) => f.label && f.value)

// Undefined when the selection had no detail fields at all (nothing to save).
export function parseClientDetails(raw: Raw): JobberCustomerDetails | undefined {
  if (!Object.keys(raw).some((k) => k.startsWith('d_'))) return undefined
  const b = raw.d_billing as Raw | null | undefined
  return {
    firstName: str(raw.d_firstName), lastName: str(raw.d_lastName),
    isCompany: raw.d_isCompany === true, isLead: raw.d_isLead === true, leadSource: str(raw.d_leadSource),
    emails: list(raw.d_emails).filter((e) => e.address).map((e) => ({ address: str(e.address), label: str(e.description), primary: e.primary === true })),
    phones: list(raw.d_phones).filter((p) => p.number)
      .map((p) => ({ number: str(p.number), label: str(p.description), primary: p.primary === true, smsAllowed: p.smsAllowed === true })),
    billing: b ? Object.fromEntries(ADDRESS.map((k) => [k, str(b[k])])) as JobberCustomerDetails['billing'] : null,
    tags: list(raw.d_tags).map((t) => str(t.label)).filter(Boolean),
    customFields: fields(raw.d_custom),
    url: str(raw.d_jobberWebUri),
    updatedAt: str(raw.d_updatedAt) || null,
  }
}

export function parsePropertyDetails(raw: Raw): JobberPropertyDetails | undefined {
  if (!Object.keys(raw).some((k) => k.startsWith('d_'))) return undefined
  return { name: str(raw.d_name), isBilling: raw.d_isBillingAddress === true, customFields: fields(raw.d_custom), url: str(raw.d_jobberWebUri) }
}

// History: the newest 50 of each kind on the client, and the newest 10 visits of each of those jobs.
const KINDS = [
  { kind: 'request', field: 'requests', number: [], title: ['title'], status: ['requestStatus', 'status'], date: ['createdAt'], end: [] },
  { kind: 'quote', field: 'quotes', number: ['quoteNumber'], title: ['title'], status: ['quoteStatus', 'status'], date: ['createdAt'], end: [] },
  { kind: 'job', field: 'jobs', number: ['jobNumber'], title: ['title'], status: ['jobStatus', 'status'], date: ['startAt', 'createdAt'], end: ['endAt'] },
  { kind: 'invoice', field: 'invoices', number: ['invoiceNumber'], title: ['subject', 'title'], status: ['invoiceStatus', 'status'], date: ['issuedDate', 'createdAt'], end: ['dueDate'] },
] as const

async function nodeSelection(lookup: Lookup, t: TypeInfo | null, k: { number: readonly string[]; title: readonly string[];
  status: readonly string[]; date: readonly string[]; end: readonly string[] }): Promise<string> {
  const first = (names: readonly string[], alias: string) => {
    const n = scalars(t, [...names])[0]
    return n ? `${alias}: ${n}` : ''
  }
  const parts = ['id', first(k.number, 'h_number'), first(k.title, 'h_title'), first(k.status, 'h_status'),
    first(k.date, 'h_date'), first(k.end, 'h_end'), first(['jobberWebUri'], 'h_url')]
  // A total is either a number on the record or amounts { total }.
  if (SCALAR.has(field(t, 'total')?.kind ?? '')) parts.push('h_total: total')
  else {
    const amounts = await sub(lookup, t, 'amounts', ['total'])
    if (amounts) parts.push(`h_amounts: amounts ${amounts}`)
  }
  if (field(t, 'property')) {
    const p = await sub(lookup, t, 'property', ['id'])
    if (p) parts.push(`h_property: property ${p}`)
  }
  return parts.filter(Boolean).join(' ')
}

async function connectionNode(lookup: Lookup, parent: TypeInfo | null, name: string): Promise<TypeInfo | null> {
  const conn = await lookup(field(parent, name)?.type ?? '')
  return lookup(field(conn, 'nodes')?.type ?? '')
}

export async function historySelection(lookup: Lookup): Promise<string> {
  const c = await lookup('Client')
  const parts: string[] = []
  for (const k of KINDS) {
    if (!field(c, k.field)) continue
    const t = await connectionNode(lookup, c, k.field)
    if (!t) continue
    let sel = await nodeSelection(lookup, t, k)
    if (k.kind === 'job' && field(t, 'visits')) {
      const v = await connectionNode(lookup, t, 'visits')
      const vsel = await nodeSelection(lookup, v, { number: [], title: ['title'], status: ['visitStatus', 'status'], date: ['startAt'], end: ['endAt'] })
      sel += ` h_visits: visits(first: 10) { nodes { ${vsel} } }`
    }
    parts.push(`h_${k.kind}: ${k.field}(first: 50) { nodes { ${sel} } }`)
  }
  return parts.join(' ')
}

const toCents = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : null)
function item(kind: JobberHistoryItem['kind'], n: Raw, propertyId: string | null): JobberHistoryItem {
  const amounts = n.h_amounts as Raw | undefined
  return {
    id: str(n.id), kind, number: str(n.h_number), title: str(n.h_title), status: str(n.h_status).toLowerCase(),
    date: str(n.h_date) || null, endDate: str(n.h_end) || null,
    totalCents: toCents(n.h_total ?? amounts?.total), url: str(n.h_url),
    propertyId: str((n.h_property as Raw | undefined)?.id) || propertyId,
  }
}

export function parseHistory(client: Raw | null): JobberHistoryItem[] {
  if (!client) return []
  const out: JobberHistoryItem[] = []
  for (const k of KINDS) {
    for (const n of list(client[`h_${k.kind}`])) {
      const row = item(k.kind, n, null)
      out.push(row)
      // A visit carries no property of its own: it is at its job's site.
      if (k.kind === 'job') for (const v of list(n.h_visits)) out.push({ ...item('visit', v, row.propertyId), totalCents: null })
    }
  }
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
}

// Jobs and their notes. Note field names are not confirmed, so each is found by candidate list; a kind with no
// readable text field is left out and reported as skipped. Unconfirmed against live Jobber (no live check was run).
const first = (t: TypeInfo | null, names: string[]) => scalars(t, names)[0]

// `notes(first: n) { nodes { ... } }` for a parent type, or null when it has no usable notes. A union of note types gets one fragment each.
async function noteSelection(lookup: Lookup, parent: TypeInfo | null, alias: string, n: number): Promise<string | null> {
  const node = await connectionNode(lookup, parent, 'notes')
  if (!node) return null
  const members = node.possibleTypes.length ? node.possibleTypes : [node.name]
  const parts: string[] = []
  for (const m of members) {
    const t = m === node.name ? node : await lookup(m)
    const body = first(t, ['message', 'text', 'body', 'note', 'content'])
    if (!body) continue
    const by = ['createdBy', 'author'].map((a) => field(t, a)).find((f) => f && !SCALAR.has(f.kind))
    const who = by ? await sub(lookup, t, by.name, ['name', 'fullName', 'displayName']) : null
    const at = first(t, ['createdAt'])
    const sel = [first(t, ['id']), `n_body: ${body}`, at && `n_at: ${at}`, who && `n_by: ${by!.name} ${who}`].filter(Boolean).join(' ')
    parts.push(node.possibleTypes.length ? `... on ${m} { ${sel} }` : sel)
  }
  return parts.length ? `${alias}: notes(first: ${n}) { nodes { ${node.possibleTypes.length ? '__typename ' : ''}${parts.join(' ')} } }` : null
}

const JOB_FIELDS: [string, string[]][] = [['j_number', ['jobNumber']], ['j_title', ['title']], ['j_status', ['jobStatus', 'status']],
  ['j_instructions', ['instructions']], ['j_start', ['startAt']], ['j_end', ['endAt']], ['j_completed', ['completedAt']],
  ['j_total', ['total']], ['j_url', ['jobberWebUri']], ['j_updated', ['updatedAt']]]

// A page's job selection plus clientSel, the selection for one client's own notes (null when Client has none).
export async function jobsSelection(lookup: Lookup): Promise<{ sel: string; skipped: string[]; clientSel: string | null }> {
  const job = await lookup('Job')
  const parts = ['id']
  for (const [alias, names] of JOB_FIELDS) { const n = first(job, names); if (n) parts.push(`${alias}: ${n}`) }
  parts.push('j_client: client { id }')
  if (field(job, 'property')) parts.push('j_property: property { id }')
  const skipped: string[] = []
  const jobNotes = await noteSelection(lookup, job, 'j_notes', 20)
  if (jobNotes) parts.push(jobNotes); else skipped.push('job')
  let visitNotes: string | null = null
  if (field(job, 'visits')) {
    const v = await connectionNode(lookup, job, 'visits')
    visitNotes = await noteSelection(lookup, v, 'j_vnotes', 10)
  }
  if (visitNotes) parts.push(`j_visits: visits(first: 10) { nodes { id ${visitNotes} } }`); else skipped.push('visit')
  const clientSel = await noteSelection(lookup, await lookup('Client'), 'c_notes', 20)
  if (!clientSel) skipped.push('customer')
  return { sel: parts.join(' '), skipped, clientSel }
}

const toNote = (n: Raw, kind: JobberNote['kind'], url: string): JobberNote =>
  ({ id: str(n.id), kind, body: str(n.n_body), author: str((n.n_by as Raw | undefined)?.name ?? (n.n_by as Raw | undefined)?.fullName ?? (n.n_by as Raw | undefined)?.displayName),
    createdAt: str(n.n_at) || null, url })

// Notes with no text are dropped.
export function parseNotes(conn: unknown, kind: JobberNote['kind'], url = ''): JobberNote[] {
  return list(conn).map((n) => toNote(n, kind, url)).filter((n) => n.body.trim())
}

export function parseJobs(raw: Raw): JobberJob {
  const url = str(raw.j_url)
  const total = raw.j_total
  return {
    id: str(raw.id), number: Number(raw.j_number) || 0, title: str(raw.j_title), status: str(raw.j_status).toLowerCase(),
    startAt: str(raw.j_start) || null, endAt: str(raw.j_end) || null, completedAt: str(raw.j_completed) || null,
    totalCents: toCents(total), instructions: str(raw.j_instructions), url, updatedAt: str(raw.j_updated) || null,
    clientId: str((raw.j_client as Raw | null | undefined)?.id), propertyId: str((raw.j_property as Raw | null | undefined)?.id) || null,
    notes: [...parseNotes(raw.j_notes, 'job', url), ...list(raw.j_visits).flatMap((v) => parseNotes(v.j_vnotes, 'visit', url))],
  }
}

// Job details: line items, visits, time sheet entries, expenses. Names are guesses settled by candidate lists, as for notes.
type Cand = [alias: string, names: string[]][]

// `field(first: n) { nodes { sel } }` (or `field { sel }` for a plain list); null when the field or all its wanted scalars are missing.
async function listSel(lookup: Lookup, parent: TypeInfo | null, alias: string, name: string, n: number,
  cands: Cand, extra?: (node: TypeInfo | null) => Promise<string[]>): Promise<string | null> {
  const f = field(parent, name)
  if (!f) return null
  const t = await lookup(f.type)
  const isConn = !!field(t, 'nodes')
  const node = isConn ? await lookup(field(t, 'nodes')!.type) : t
  const parts = ['id']
  for (const [a, names] of cands) { const c = first(node, names); if (c) parts.push(`${a}: ${c}`) }
  if (extra) parts.push(...await extra(node))
  if (parts.length < 3) return null // nothing but id (and one other) is not worth importing
  // hasNextPage says Jobber holds more than the first n, so the job is marked partial instead of silently short.
  const more = isConn && field(await lookup(field(t, 'pageInfo')?.type ?? ''), 'hasNextPage') ? ' pageInfo { hasNextPage }' : ''
  return isConn ? `${alias}: ${name}(first: ${n}) { nodes { ${parts.join(' ')} }${more} }` : `${alias}: ${name} { ${parts.join(' ')} }`
}

// A person: `u_name: name` for a string, `u_name: name { full }` for a name object. Null when nothing readable.
async function personSel(lookup: Lookup, t: TypeInfo | null): Promise<string | null> {
  for (const n of ['fullName', 'displayName', 'name']) {
    const f = field(t, n)
    if (!f) continue
    if (SCALAR.has(f.kind)) return `u_name: ${n}`
    const sub = first(await lookup(f.type), ['full', 'fullName', 'displayName'])
    if (sub) return `u_name: ${n} { ${sub} }`
  }
  return null
}
// `alias: userField { u_name... }` for the first of `names` that is an object with a readable name.
async function userField(lookup: Lookup, t: TypeInfo | null, alias: string, names: string[]): Promise<string[]> {
  for (const n of names) {
    const f = field(t, n)
    if (!f || SCALAR.has(f.kind)) continue
    const p = await personSel(lookup, await lookup(f.type))
    if (p) return [`${alias}: ${n} { ${p} }`]
  }
  return []
}

// Node count per job (worst case): 1 job + 30 lineItems + 10 visits * (1 + 3 assignedUsers) + 30 timeSheetEntries * (1 + user + visit)
// + 10 expenses * (1 + enteredBy) = 1 + 30 + 40 + 90 + 20 = 181 object nodes, + 4 pageInfo = 185 (~925-1,480 pts at Jobber's ~5-8 pts/node,
// well under 10,000 / 2). A list longer than its cap marks the job partial (parseJobDetails).
export async function jobDetailsSelection(lookup: Lookup): Promise<{ sel: string; skipped: string[] }> {
  const job = await lookup('Job')
  const parts: string[] = []
  const skipped: string[] = []
  const add = (sel: string | null, kind: string) => { if (sel) parts.push(sel); else skipped.push(kind) }
  add(await listSel(lookup, job, 'd_items', 'lineItems', 30, [['li_name', ['name']], ['li_desc', ['description']], ['li_qty', ['quantity']],
    ['li_unit', ['unitPrice']], ['li_total', ['totalPrice', 'total']], ['li_taxable', ['taxable']]]), 'line items')
  add(await listSel(lookup, job, 'd_visits', 'visits', 10, [['v_title', ['title']], ['v_status', ['visitStatus', 'status']], ['v_start', ['startAt']],
    ['v_end', ['endAt']], ['v_completed', ['completedAt']]], async (node) => {
    // assignedUsers is a connection of users, or a plain list.
    const u = field(node, 'assignedUsers')
    if (!u) return []
    const ut = await lookup(u.type)
    const isConn = !!field(ut, 'nodes')
    const p = await personSel(lookup, isConn ? await lookup(field(ut, 'nodes')!.type) : ut)
    return p ? [isConn ? `v_users: assignedUsers(first: 3) { nodes { ${p} } }` : `v_users: assignedUsers { ${p} }`] : []
  }), 'visits')
  // Duration: a seconds field (finalDuration, duration) is read as seconds, a minutes field as minutes; if neither, it is worked out from start and end.
  add(await listSel(lookup, job, 'd_times', 'timeSheetEntries', 30, [['t_start', ['startAt']], ['t_end', ['endAt']], ['t_secs', ['finalDuration', 'duration']],
    ['t_mins', ['durationMinutes', 'minutes']], ['t_note', ['note']]], async (node) => {
    const out = await userField(lookup, node, 't_user', ['user', 'enteredBy'])
    const v = field(node, 'visit')
    return v && field(await lookup(v.type), 'id') ? [...out, 't_visit: visit { id }'] : out
  }), 'time sheets')
  add(await listSel(lookup, job, 'd_expenses', 'expenses', 10, [['x_title', ['title']], ['x_desc', ['description']], ['x_total', ['total']],
    ['x_date', ['date', 'createdAt']]], (node) => userField(lookup, node, 'x_by', ['enteredBy', 'user'])), 'expenses')
  return { sel: parts.join(' '), skipped }
}

// Several jobs in one query: nodes(ids:) when the Query type offers it, else one aliased job(id:) per id.
export function jobDetailsQuery(ids: string[], sel: string, useNodes: boolean): { query: string; variables: Record<string, unknown> } {
  if (useNodes) return { query: `query JobDetails($ids: [EncodedId!]!) { nodes(ids: $ids) { ... on Job { id ${sel} } } }`, variables: { ids } }
  const decl = ids.map((_, i) => `$id${i}: EncodedId!`).join(', ')
  const body = ids.map((_, i) => `j${i}: job(id: $id${i}) { id ${sel} }`).join(' ')
  return { query: `query JobDetails(${decl}) { ${body} }`, variables: Object.fromEntries(ids.map((id, i) => [`id${i}`, id])) }
}

const num = (v: unknown) => (typeof v === 'number' ? v : null)
const personName = (v: unknown) => {
  const n = (v as Raw | null | undefined)?.u_name
  return str(typeof n === 'object' && n ? Object.values(n as Raw)[0] : n).trim()
}
const MS_PER_MIN = 60000
// A date-only value is pinned to noon UTC so it shows on its own day in Arizona, not the evening before.
const dayOrTime = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : v || null)

const PARTIAL: [key: string, kind: string][] = [['d_items', 'line items'], ['d_visits', 'visits'], ['d_times', 'time sheets'], ['d_expenses', 'expenses']]

export function parseJobDetails(raw: Raw): JobberJobDetails {
  return {
    jobId: str(raw.id),
    partial: PARTIAL.filter(([k]) => ((raw[k] as Raw | null | undefined)?.pageInfo as Raw | undefined)?.hasNextPage === true).map(([, kind]) => kind),
    lineItems: list(raw.d_items).map((n) => ({ id: str(n.id), name: str(n.li_name), description: str(n.li_desc), quantity: num(n.li_qty) ?? 0,
      unitPriceCents: toCents(n.li_unit), totalCents: toCents(n.li_total), taxable: n.li_taxable === true })),
    visits: list(raw.d_visits).map((n) => ({ id: str(n.id), title: str(n.v_title), status: str(n.v_status).toLowerCase(), startAt: str(n.v_start) || null,
      endAt: str(n.v_end) || null, completedAt: str(n.v_completed) || null, assignees: list(n.v_users).map(personName).filter(Boolean) })),
    timeEntries: list(raw.d_times).map((n) => {
      const start = str(n.t_start) || null
      const end = str(n.t_end) || null
      const span = start && end ? (Date.parse(end) - Date.parse(start)) / MS_PER_MIN : NaN
      const rawMins = num(n.t_secs) !== null ? num(n.t_secs)! / 60 : num(n.t_mins) ?? (Number.isFinite(span) ? span : null)
      const mins = rawMins === 0 && !end ? null : rawMins
      return { id: str(n.id), userName: personName(n.t_user), startAt: start, endAt: end, minutes: mins === null ? null : Math.round(mins),
        note: str(n.t_note), visitId: str((n.t_visit as Raw | null | undefined)?.id) || null }
    }),
    expenses: list(raw.d_expenses).map((n) => ({ id: str(n.id), title: str(n.x_title), description: str(n.x_desc), totalCents: toCents(n.x_total),
      date: dayOrTime(str(n.x_date)), enteredBy: personName(n.x_by) })),
  }
}
