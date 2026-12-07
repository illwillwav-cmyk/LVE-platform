// Crew-safe: the Field guide's reads, edits and moves. Never imports a money module; a guide holds no price, and the
// database refuses a dollar figure in any of its text.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { insertOnce, type NoteRow, type PostResult, type ReportRow } from './field-log'
import { hasPrice, PRICE_MESSAGE } from './guide-text'
import { jobLabel } from './job-common'
import { JOB_FILES_BUCKET, LINK_SECONDS, MAX_FILE_BYTES, safeName, type JobFile } from './job-files'
import { fetchAll } from './paging'
import type { Roadblock } from './roadblocks'
import { uploadFile } from './upload'

export type GuideCategory = Database['public']['Enums']['guide_category']
export type GuideRow = Database['public']['Tables']['guides']['Row']
export type GuideRevision = Database['public']['Tables']['guide_revisions']['Row']
export type GuideStep = Database['public']['Tables']['guide_steps']['Row']
export type GuideFile = Database['public']['Tables']['guide_files']['Row'] & { url: string | null }
// One version with its steps (in order) and files: what the editor holds and the guide page draws.
export type GuideDraft = GuideRevision & { steps: GuideStep[]; files: GuideFile[] }

export const GUIDE_FILES_BUCKET = 'guide-files'
export const EDIT_REFUSED = 'This version can no longer be edited.'

export const GUIDE_CATEGORIES: { id: GuideCategory; label: string }[] = [
  { id: 'cameras', label: 'Cameras' }, { id: 'access_control', label: 'Access control' }, { id: 'cabling', label: 'Cabling' },
  { id: 'intrusion', label: 'Intrusion' }, { id: 'audio_av', label: 'Audio/AV' }, { id: 'networking', label: 'Networking' },
  { id: 'safety', label: 'Safety' }, { id: 'company', label: 'Company' },
]

// Comma or space separated, lower case, unique. The tags, or the message to show.
export function parseTags(input: string): string[] | string {
  const tags = [...new Set(input.toLowerCase().split(/[\s,]+/).filter(Boolean))]
  const long = tags.find((t) => t.length > 30)
  if (long) return `A tag can be at most 30 characters: ${long}`
  return tags.length > 10 ? 'At most 10 tags.' : tags
}

// Folders: a version's free name; none shows under "Other". Company first, Other last, the rest A–Z.
export const NO_FOLDER = 'Other'
export const FOLDER_MAX = 60
export const folderName = (folder: string | null | undefined) => folder || NO_FOLDER
const folderRank = (f: string) => (f === 'Company' ? 0 : f === NO_FOLDER ? 2 : 1)
export const compareFolders = (a: string, b: string) => folderRank(a) - folderRank(b) || a.localeCompare(b, undefined, { sensitivity: 'base' })

// The items in folder order, each folder's items kept in the order given.
export function groupByFolder<T extends { folder: string | null }>(items: T[]): { folder: string; items: T[] }[] {
  const groups = new Map<string, T[]>()
  for (const i of items) groups.set(folderName(i.folder), [...(groups.get(folderName(i.folder)) ?? []), i])
  return [...groups].sort(([a], [b]) => compareFolders(a, b)).map(([folder, items]) => ({ folder, items }))
}

// The folder to store (trimmed, empty = none), or the message to show.
export function parseFolder(input: string): { folder: string | null } | string {
  const folder = input.trim()
  if (folder.length > FOLDER_MAX) return `A folder name can be at most ${FOLDER_MAX} characters.`
  if (hasPrice(folder)) return PRICE_MESSAGE
  return { folder: folder || null }
}

export interface GuideCard {
  guideId: string; revisionId: string; title: string; category: GuideCategory; tags: string[]; summary: string; folder: string | null
  authorName: string; approvedBy: string; publishedAt: string; underReview: boolean
}

// `ids` = the search's hits when there is a query, kept in search order; else A–Z by title.
export function filterGuides(cards: GuideCard[], f: { category: GuideCategory | null; tag: string | null; ids: Set<string> | null }): GuideCard[] {
  const kept = cards.filter((c) => (f.category === null || c.category === f.category) && (f.tag === null || c.tags.includes(f.tag)))
  if (!f.ids) return kept.sort((a, b) => a.title.localeCompare(b.title))
  const byId = new Map(kept.map((c) => [c.guideId, c]))
  return [...f.ids].flatMap((id) => byId.get(id) ?? [])
}

export function parseGuideFilter(p: URLSearchParams): { q: string; category: GuideCategory | null; tag: string | null } {
  const category = GUIDE_CATEGORIES.find((c) => c.id === p.get('category'))?.id ?? null
  return { q: (p.get('q') ?? '').trim(), category, tag: p.get('tag')?.trim().toLowerCase() || null }
}

export type RevisionParts = Pick<GuideRevision, 'title' | 'category' | 'folder' | 'tags' | 'summary' | 'tools' | 'done_looks_like'>
  & { steps: { step_key: string; body: string; photoPaths: string[] }[]; attachmentPaths: string[] }

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
const numbered = (label: string, n: number[]) => `${label}${n.length > 1 ? 's' : ''} ${n.join(', ')}`

// Which parts of a guide changed, in the guide's own order. A step is followed by its step_key: its number is its
// place in `next`, and it counts as changed when its words or photos changed or it moved among the steps both share.
export function revisionChanges(prev: RevisionParts | null, next: RevisionParts): string[] {
  if (!prev) return ['New guide']
  const out: string[] = []
  if (prev.title !== next.title) out.push('Title')
  if (prev.category !== next.category) out.push('Category')
  if ((prev.folder ?? null) !== (next.folder ?? null)) out.push('Folder')
  if (!sameSet(prev.tags, next.tags)) out.push('Tags')
  if (prev.summary !== next.summary) out.push('Summary')
  if (prev.tools !== next.tools) out.push('Tools and materials')
  const nextKeys = new Set(next.steps.map((s) => s.step_key))
  const prevByKey = new Map(prev.steps.map((s) => [s.step_key, s]))
  const prevShared = prev.steps.filter((s) => nextKeys.has(s.step_key)).map((s) => s.step_key)
  const nextShared = next.steps.filter((s) => prevByKey.has(s.step_key)).map((s) => s.step_key)
  const changed: number[] = []
  const added: number[] = []
  next.steps.forEach((s, i) => {
    const old = prevByKey.get(s.step_key)
    if (!old) added.push(i + 1)
    else if (old.body !== s.body || !sameSet(old.photoPaths, s.photoPaths)
      || prevShared.indexOf(s.step_key) !== nextShared.indexOf(s.step_key)) changed.push(i + 1)
  })
  if (changed.length) out.push(numbered('Step', changed))
  if (added.length) out.push(numbered('New step', added))
  const removed = prev.steps.length - prevShared.length
  if (removed) out.push(removed === 1 ? 'Step removed' : `${removed} steps removed`)
  if (prev.done_looks_like !== next.done_looks_like) out.push('Done looks like')
  if (!sameSet(prev.attachmentPaths, next.attachmentPaths)) out.push('Attachments')
  return out
}

export type GuideEdit =
  | { type: 'revision.update'; patch: Partial<Omit<RevisionParts, 'steps' | 'attachmentPaths'>> }
  | { type: 'step.add'; step: GuideStep }
  | { type: 'step.update'; id: string; patch: Partial<Pick<GuideStep, 'body' | 'sort_order'>> }
  | { type: 'step.delete'; id: string }

const byOrder = (a: GuideStep, b: GuideStep) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)

// Idempotent, as applyTaskEdit: a saved edit is folded into the cache while it may still count as pending.
export function applyGuideEdit(d: GuideDraft, e: GuideEdit): GuideDraft {
  switch (e.type) {
    case 'revision.update': return { ...d, ...e.patch }
    case 'step.add': return d.steps.some((s) => s.id === e.step.id) ? d : { ...d, steps: [...d.steps, e.step].sort(byOrder) }
    case 'step.update': return { ...d, steps: d.steps.map((s) => (s.id === e.id ? { ...s, ...e.patch } : s)).sort(byOrder) }
    case 'step.delete': return { ...d, steps: d.steps.filter((s) => s.id !== e.id), files: d.files.filter((f) => f.step_id !== e.id) }
  }
}

// The unsaved edits still worth a Retry once `next` is made: only the fields `next` writes leave them, so a failed
// Step 1 survives an edit to Step 2, and a Retry never writes old text over a newer save.
export function keepUnsaved(unsaved: GuideEdit[], next: GuideEdit): GuideEdit[] {
  const without = <P extends object>(old: P, newer: object): P | null => {
    const rest = Object.fromEntries(Object.entries(old).filter(([k]) => !(k in newer))) as P
    return Object.keys(rest).length ? rest : null
  }
  const left = (o: GuideEdit): GuideEdit | null => {
    if (o.type === 'revision.update') {
      if (next.type !== 'revision.update') return o
      const patch = without(o.patch, next.patch)
      return patch && { ...o, patch }
    }
    const id = o.type === 'step.add' ? o.step.id : o.id
    const nextId = next.type === 'revision.update' ? null : next.type === 'step.add' ? next.step.id : next.id
    if (id !== nextId) return o
    if (next.type === 'step.delete' || o.type === next.type && o.type !== 'step.update') return null
    if (o.type === 'step.update' && next.type === 'step.update') {
      const patch = without(o.patch, next.patch)
      return patch && { ...o, patch }
    }
    return o
  }
  return unsaved.map(left).filter((e): e is GuideEdit => e !== null)
}

const editText = (e: GuideEdit): string => e.type === 'revision.update'
  ? [e.patch.title, e.patch.folder, e.patch.summary, e.patch.tools, e.patch.done_looks_like, ...(e.patch.tags ?? [])].join(' ')
  : e.type === 'step.add' ? e.step.body : e.type === 'step.update' ? e.patch.body ?? '' : ''

type Answer = { data?: unknown[] | null; error: { code?: string; message: string } | null }

// A database refusal in words for the screen; `mustTouch`: no row back means the version is no longer mine to edit.
function check({ data, error }: Answer, mustTouch = false, gone = EDIT_REFUSED): void {
  if (error?.code === '23514') throw new Error(PRICE_MESSAGE, { cause: error })
  if (error?.code === '42501') throw new Error(gone, { cause: error })
  if (error) throw new Error(error.message, { cause: error })
  if (mustTouch && !data?.length) throw new Error(gone)
}

// Refuses a price before sending. A step resent after a lost answer (23505, same id) is already saved.
export async function saveGuideEdit(db: SupabaseClient<Database>, revisionId: string, e: GuideEdit): Promise<void> {
  if (hasPrice(editText(e))) throw new Error(PRICE_MESSAGE)
  switch (e.type) {
    case 'revision.update': return check(await db.from('guide_revisions').update(e.patch).eq('id', revisionId).select('id'), true)
    case 'step.add': {
      const { id, step_key, sort_order, body } = e.step
      const answer = await db.from('guide_steps').insert({ id, revision_id: revisionId, step_key, sort_order, body })
      return answer.error?.code === '23505' ? undefined : check(answer)
    }
    case 'step.update': return check(await db.from('guide_steps').update(e.patch).eq('id', e.id).select('id'), true)
    // Zero rows is fine: already deleted.
    case 'step.delete': return check(await db.from('guide_steps').delete().eq('id', e.id).select('id'))
  }
}

// The edits that move a step one place up or down: one, between its new neighbours (moveTask's rule); when the
// neighbours share a number (a version's steps all start at 0) the steps are renumbered 1, 2, 3 in their new order.
export function moveStep(steps: GuideStep[], id: string, delta: 1 | -1): GuideEdit[] {
  const sorted = [...steps].sort(byOrder)
  const i = sorted.findIndex((s) => s.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= sorted.length) return []
  const rest = sorted.filter((s) => s.id !== id)
  const before = rest[j - 1]?.sort_order
  const after = rest[j]?.sort_order
  const order = before === undefined ? after! - 1 : after === undefined ? before + 1 : (before + after) / 2
  if (order !== before && order !== after) return [{ type: 'step.update', id, patch: { sort_order: order } }]
  rest.splice(j, 0, sorted[i])
  return rest.flatMap((s, k) => (s.sort_order === k + 1 ? [] : [{ type: 'step.update', id: s.id, patch: { sort_order: k + 1 } }]))
}

// ---- Reads

export const guideCardsKey = ['guides', 'cards'] as const

// Every published version (one per guide) as a card. Row-level security shows published versions to everyone.
export async function fetchGuideCards(db: SupabaseClient<Database>): Promise<GuideCard[]> {
  const [rows, open] = await Promise.all([
    fetchAll((from, to) => db.from('guide_revisions')
      .select('id, guide_id, title, category, folder, tags, summary, author_name, decided_by_name, published_at').eq('status', 'published').order('id').range(from, to)),
    fetchAll((from, to) => db.from('guide_reviews').select('guide_id').eq('status', 'open').order('id').range(from, to)),
  ])
  const reviewed = new Set(open.map((r) => r.guide_id))
  return rows.map((r) => ({ guideId: r.guide_id, revisionId: r.id, title: r.title, category: r.category, folder: r.folder, tags: r.tags,
    summary: r.summary, authorName: r.author_name, approvedBy: r.decided_by_name, publishedAt: r.published_at ?? '', underReview: reviewed.has(r.guide_id) }))
}

// The search's hits, best first.
export async function searchGuides(db: SupabaseClient<Database>, q: string): Promise<Set<string>> {
  const { data, error } = await db.rpc('search_guides', { p_query: q })
  if (error) throw error
  return new Set(data.map((r) => r.guide_id))
}

export const guideDraftKey = (revisionId: string) => ['guides', 'draft', revisionId] as const

// One version with its steps in order and its files with links; null when the reader cannot read it.
export async function fetchDraft(db: SupabaseClient<Database>, revisionId: string): Promise<GuideDraft | null> {
  const [revision, steps, files] = await Promise.all([
    db.from('guide_revisions').select('*').eq('id', revisionId).maybeSingle(),
    db.from('guide_steps').select('*').eq('revision_id', revisionId).order('sort_order').order('created_at'),
    db.from('guide_files').select('*').eq('revision_id', revisionId).order('created_at').order('id'),
  ])
  for (const r of [revision, steps, files]) if (r.error) throw r.error
  if (!revision.data) return null
  const paths = [...new Set(files.data!.map((f) => f.storage_path))]
  const signed = paths.length ? await db.storage.from(GUIDE_FILES_BUCKET).createSignedUrls(paths, LINK_SECONDS) : { data: [], error: null }
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
  return { ...revision.data, steps: steps.data!, files: files.data!.map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null })) }
}

// A guide at its published version, or at `revisionId` (an older one, from its history).
export async function fetchGuide(db: SupabaseClient<Database>, guideId: string, revisionId?: string): Promise<{ guide: GuideRow; revision: GuideDraft } | null> {
  const { data: guide, error } = await db.from('guides').select('*').eq('id', guideId).maybeSingle()
  if (error) throw error
  const id = revisionId ?? guide?.published_revision_id
  if (!guide || !id) return null
  const revision = await fetchDraft(db, id)
  return revision && revision.guide_id === guideId ? { guide, revision } : null
}

type HistoryFile = Pick<GuideFile, 'revision_id' | 'step_id' | 'kind' | 'storage_path'>
export type HistoryEntry = { revision: GuideRevision; changes: string[] }

// One version's parts, from the steps and files of any number of versions.
const partsOf = (r: GuideRevision, steps: GuideStep[], files: HistoryFile[]): RevisionParts => ({
  title: r.title, category: r.category, folder: r.folder, tags: r.tags, summary: r.summary, tools: r.tools, done_looks_like: r.done_looks_like,
  steps: steps.filter((s) => s.revision_id === r.id).sort(byOrder).map((s) => ({ step_key: s.step_key, body: s.body,
    photoPaths: files.filter((f) => f.step_id === s.id).map((f) => f.storage_path) })),
  attachmentPaths: files.filter((f) => f.revision_id === r.id && f.kind === 'attachment').map((f) => f.storage_path),
})

// Every published version newest first, each with what changed since the one published before it.
export function guideHistory(revisions: GuideRevision[], steps: GuideStep[], files: HistoryFile[]): HistoryEntry[] {
  const oldest = [...revisions].sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''))
  return oldest.map((r, i) => ({ revision: r, changes: revisionChanges(i ? partsOf(oldest[i - 1], steps, files) : null, partsOf(r, steps, files)) })).reverse()
}

export const guideHistoryKey = (guideId: string) => ['guides', 'history', guideId] as const

export async function fetchGuideHistory(db: SupabaseClient<Database>, guideId: string): Promise<HistoryEntry[]> {
  const { data: revisions, error } = await db.from('guide_revisions').select('*').eq('guide_id', guideId).in('status', ['published', 'superseded'])
  if (error) throw error
  const ids = revisions.map((r) => r.id)
  if (!ids.length) return []
  // shortcut: one page each (PostgREST's 1000 rows); page through fetchAll if a guide's history ever holds more steps or files.
  const [steps, files] = await Promise.all([
    db.from('guide_steps').select('*').in('revision_id', ids),
    db.from('guide_files').select('revision_id, step_id, kind, storage_path').in('revision_id', ids),
  ])
  if (steps.error) throw steps.error
  if (files.error) throw files.error
  return guideHistory(revisions, steps.data, files.data)
}

// ---- Approvals (leads only: row-level security shows them every submitted version)

export interface Submission {
  revisionId: string; guideId: string; title: string; folder: string | null; authorName: string; submittedAt: string
  isNew: boolean; olderBase: boolean; changes: string[]
  live: { authorName: string; publishedAt: string } | null   // the guide's live version, for the older-version warning
}
export const submissionsKey = ['guides', 'submissions'] as const

// olderBase: an edit whose base is no longer the guide's live version (someone else's edit was published since).
export function submissionFacts(sub: GuideRevision, live: GuideRevision | null, steps: GuideStep[], files: HistoryFile[]): Submission {
  const isNew = sub.base_revision_id === null
  return {
    revisionId: sub.id, guideId: sub.guide_id, title: sub.title, folder: sub.folder, authorName: sub.author_name, submittedAt: sub.submitted_at ?? '',
    isNew, olderBase: !isNew && sub.base_revision_id !== live?.id,
    changes: revisionChanges(live && partsOf(live, steps, files), partsOf(sub, steps, files)),
    live: live && { authorName: live.author_name, publishedAt: live.published_at ?? '' },
  }
}

// Oldest first.
export async function fetchSubmissions(db: SupabaseClient<Database>): Promise<Submission[]> {
  const subs = await fetchAll((from, to) => db.from('guide_revisions').select('*').eq('status', 'submitted')
    .order('submitted_at').order('id').range(from, to))
  if (!subs.length) return []
  const live = await db.from('guide_revisions').select('*').eq('status', 'published').in('guide_id', [...new Set(subs.map((s) => s.guide_id))])
  if (live.error) throw live.error
  const ids = [...subs, ...live.data].map((r) => r.id)
  // shortcut: one page each (PostgREST's 1000 rows); page through fetchAll if the waiting versions ever hold more steps or files.
  const [steps, files] = await Promise.all([
    db.from('guide_steps').select('*').in('revision_id', ids),
    db.from('guide_files').select('revision_id, step_id, kind, storage_path').in('revision_id', ids),
  ])
  if (steps.error) throw steps.error
  if (files.error) throw files.error
  return subs.map((s) => submissionFacts(s, live.data.find((l) => l.guide_id === s.guide_id) ?? null, steps.data, files.data))
}

// My working copies and closed submissions, newest first. Declined ones stay so the author reads why.
export const fetchMyDrafts = (db: SupabaseClient<Database>, userId: string): Promise<GuideRevision[]> =>
  fetchAll((from, to) => db.from('guide_revisions').select('*').eq('author_id', userId)
    .in('status', ['draft', 'submitted', 'sent_back', 'declined']).order('created_at', { ascending: false }).order('id').range(from, to))

// ---- Moves

// A new guide and its first draft; returns the draft's id.
export async function startGuide(db: SupabaseClient<Database>, title: string, category: GuideCategory): Promise<string> {
  if (hasPrice(title)) throw new Error(PRICE_MESSAGE)
  const { data, error } = await db.rpc('start_guide', { p_title: title, p_category: category })
  check({ error })
  return data!
}

// My working copy of a published guide (made from the live version if I have none); returns its id.
export async function startRevision(db: SupabaseClient<Database>, guideId: string): Promise<string> {
  const { data, error } = await db.rpc('start_guide_revision', { p_guide_id: guideId })
  check({ error })
  return data!
}

const move = async (db: SupabaseClient<Database>, id: string, patch: Partial<Pick<GuideRevision, 'status' | 'decision_note'>>, gone: string) =>
  check(await db.from('guide_revisions').update(patch).eq('id', id).select('id'), true, gone)

const MOVED = 'This version has already been decided or withdrawn. Reload to see where it stands.'
export const submitRevision = (db: SupabaseClient<Database>, id: string) => move(db, id, { status: 'submitted' }, EDIT_REFUSED)
export const withdrawRevision = (db: SupabaseClient<Database>, id: string) => move(db, id, { status: 'draft' }, MOVED)

// Someone else's edit was published after this version was started: publishing it replaces theirs (it stays in the history).
export class OlderBaseError extends Error {}

// overNewer: the lead has seen "Written against an older version" and publishes anyway.
export async function publishRevision(db: SupabaseClient<Database>, id: string, overNewer = false): Promise<void> {
  const { error } = await db.rpc('publish_guide_revision', { p_revision_id: id, p_over_newer: overNewer })
  if (error?.code === 'P0002') throw new Error(MOVED, { cause: error })
  if (error?.code === '55000') {
    throw new OlderBaseError('Written against an older version: someone else’s edit was published after this one was started. Publishing this replaces it.', { cause: error })
  }
  check({ error }, false, MOVED)
}

const decide = (status: 'sent_back' | 'declined', empty: string) => (db: SupabaseClient<Database>, id: string, note: string) => {
  if (!note.trim()) return Promise.reject(new Error(empty))
  if (hasPrice(note)) return Promise.reject(new Error(PRICE_MESSAGE))
  return move(db, id, { status, decision_note: note.trim() }, MOVED)
}
export const sendBack = decide('sent_back', 'Say what to change.')
export const decline = decide('declined', 'Say why it is declined.')

// Deletes the version; for a guide never published (its first version, based on nothing) deletes the guide, and its
// drafts go with it.
export async function discardDraft(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { data, error } = await db.from('guide_revisions').select('guide_id, base_revision_id').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return   // already gone
  const gone = 'This version can no longer be discarded.'
  if (data.base_revision_id === null) return check(await db.from('guides').delete().eq('id', data.guide_id).select('id'), true, gone)
  check(await db.from('guide_revisions').delete().eq('id', id).select('id'), true, gone)
}

// Takes a photo or attachment off my editable version. The object stays: another version may share it.
export async function removeGuideFile(db: SupabaseClient<Database>, id: string): Promise<void> {
  check(await db.from('guide_files').delete().eq('id', id).select('id'), true)
}

// Each file in order: the object, then its guide_files row. A file that fails either step is handed back and the
// rest still go.
// shortcut: an object whose row was refused stays in Storage, readable by nobody; sweep them if they pile up.
// A file hangs on a version (`revisionId`, and `stepId` for a step photo), a review request (`reviewId`) or a tip (`commentId`).
export async function uploadGuideFiles(db: SupabaseClient<Database>, a: { guideId: string; revisionId: string | null; stepId: string | null;
  reviewId?: string; commentId?: string; kind: 'photo' | 'attachment'; files: File[]; onProgress?: (file: File, percent: number) => void }): Promise<File[]> {
  const failed: File[] = []
  // each uploader has their own folder: a file row may only name an upload in it (guide_files_insert*)
  const uid = (await db.auth.getSession()).data.session?.user.id
  for (const file of a.files) {
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('over 5 GB')
      if (!uid) throw new Error('signed out')
      const storage_path = `guides/${a.guideId}/${uid}/${crypto.randomUUID()}-${safeName(file.name)}`
      const uploaded = await uploadFile(db, GUIDE_FILES_BUCKET, storage_path, file, { contentType: file.type || undefined, onProgress: (p) => a.onProgress?.(file, p) })
      if (uploaded.error) throw uploaded.error
      const { error } = await db.from('guide_files').insert({ guide_id: a.guideId, revision_id: a.revisionId, step_id: a.stepId, review_id: a.reviewId ?? null, comment_id: a.commentId ?? null, kind: a.kind,
        file_name: file.name, storage_path, mime_type: file.type || null, size_bytes: file.size })
      if (error) throw error
    } catch {
      failed.push(file)
    }
  }
  return failed
}

// ---- A photo on a step: added by anyone, waits for the office or a supervisor, then shows under the step

export type StepPhoto = Database['public']['Tables']['guide_step_photos']['Row'] & { url: string | null }
export type PendingStepPhoto = StepPhoto & { title: string; stepNo: number | null }
export const pendingStepPhotosKey = ['guides', 'step-photos', 'pending'] as const

// The object in the adder's own folder, then its row; a row refused leaves the object unread by anyone (as uploadGuideFiles).
export async function addStepPhoto(db: SupabaseClient<Database>, a: { guideId: string; stepKey: string; file: File }): Promise<void> {
  if (a.file.size > MAX_FILE_BYTES) throw new Error('That photo is over 5 GB.')
  const uid = (await db.auth.getSession()).data.session?.user.id
  if (!uid) throw new Error('Signed out. Sign in again to add a photo.')
  const storage_path = `guides/${a.guideId}/${uid}/${crypto.randomUUID()}-${safeName(a.file.name)}`
  const uploaded = await uploadFile(db, GUIDE_FILES_BUCKET, storage_path, a.file, { contentType: a.file.type || undefined })
  if (uploaded.error) throw new Error(uploaded.error.message, { cause: uploaded.error })
  check(await db.from('guide_step_photos').insert({ guide_id: a.guideId, step_key: a.stepKey, file_name: a.file.name, storage_path,
    mime_type: a.file.type || null, size_bytes: a.file.size }).select('id'), true, 'This guide changed. Reload it and try again.')
}

// The photos waiting, oldest first, each with its guide's title and the step's number on the live version.
export async function fetchPendingStepPhotos(db: SupabaseClient<Database>): Promise<PendingStepPhoto[]> {
  const { data, error } = await db.from('guide_step_photos').select('*').eq('status', 'pending').order('created_at')
  if (error) throw error
  if (!data.length) return []
  const guides = await db.from('guides').select('id, published_revision_id').in('id', [...new Set(data.map((p) => p.guide_id))])
  if (guides.error) throw guides.error
  const live = guides.data.flatMap((g) => g.published_revision_id ?? [])
  const [revs, steps, signed] = await Promise.all([
    db.from('guide_revisions').select('id, guide_id, title').in('id', live),
    db.from('guide_steps').select('revision_id, step_key, sort_order, created_at').in('revision_id', live),
    db.storage.from(GUIDE_FILES_BUCKET).createSignedUrls(data.map((p) => p.storage_path), LINK_SECONDS),
  ])
  if (revs.error) throw revs.error
  if (steps.error) throw steps.error
  const urls = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]))
  return data.map((p) => {
    const rev = revs.data.find((r) => r.guide_id === p.guide_id)
    const order = steps.data.filter((s) => s.revision_id === rev?.id)
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
    const at = order.findIndex((s) => s.step_key === p.step_key)
    return { ...p, url: urls.get(p.storage_path) ?? null, title: rev?.title ?? '', stepNo: at < 0 ? null : at + 1 }
  })
}

export async function approveStepPhoto(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.rpc('approve_step_photo', { p_id: id })
  if (error) throw new Error(error.code === 'P0002' ? error.message.replace(/^./, (c) => c.toUpperCase()) + '.' : error.message, { cause: error })
}

export async function rejectStepPhoto(db: SupabaseClient<Database>, id: string): Promise<void> {
  check(await db.from('guide_step_photos').update({ status: 'rejected' }).eq('id', id).eq('status', 'pending').select('id'), true,
    'This photo was already decided.')
}

// ---- Guides on tasks, and "I've read it"

export type GuideRead = Database['public']['Tables']['guide_reads']['Row']
export type TaskGuideLink = Pick<Database['public']['Tables']['task_guides']['Row'], 'task_id' | 'guide_id' | 'must_read'>
export interface TaskGuideRows { links: TaskGuideLink[]; live: { id: string; guide_id: string; title: string }[]; reads: GuideRead[] }
export interface TaskGuide { guideId: string; title: string; mustRead: boolean; liveRevisionId: string | null
  readRevisionId: string | null }   // my latest read of this guide

// updated: I read an older version than the one live now.
export const readState = (g: Pick<TaskGuide, 'liveRevisionId' | 'readRevisionId'>): 'unread' | 'read' | 'updated' =>
  g.readRevisionId === null ? 'unread' : g.readRevisionId === g.liveRevisionId ? 'read' : 'updated'

// A person's read of a guide: the live version when they have read it (re-opening an old one from the history does not
// undo that), else their latest.
export function readOf(reads: GuideRead[], guideId: string, liveRevisionId: string | null, userId: string): GuideRead | null {
  const mine = reads.filter((r) => r.guide_id === guideId && r.user_id === userId)
  return mine.find((r) => r.revision_id === liveRevisionId) ?? mine.sort((a, b) => b.read_at.localeCompare(a.read_at))[0] ?? null
}

// Each task's guides, A–Z, with `userId`'s reads.
export function taskGuides(rows: TaskGuideRows, userId: string): Record<string, TaskGuide[]> {
  const out: Record<string, TaskGuide[]> = {}
  for (const l of rows.links) {
    const live = rows.live.find((r) => r.guide_id === l.guide_id) ?? null
    const read = readOf(rows.reads, l.guide_id, live?.id ?? null, userId)
    ;(out[l.task_id] ??= []).push({ guideId: l.guide_id, title: live?.title ?? '', mustRead: l.must_read, liveRevisionId: live?.id ?? null,
      readRevisionId: read?.revision_id ?? null })
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.title.localeCompare(b.title))
  return out
}

export const taskGuidesKey = (jobId: string, taskId?: string) => ['task-guides', jobId, taskId ?? 'all'] as const

// The guides on a job's tasks (row-level security: a tech gets their own tasks'; or one task), their live versions,
// and the reads of `userIds` (a tech reads only their own).
export async function fetchTaskGuideRows(db: SupabaseClient<Database>, jobId: string, userIds: string[], taskId?: string): Promise<TaskGuideRows> {
  let q = db.from('task_guides').select('task_id, guide_id, must_read').eq('job_id', jobId)
  if (taskId) q = q.eq('task_id', taskId)
  // shortcut: one page (PostgREST's 1000 rows) for a job's task guides; page through fetchAll if a job ever holds more.
  const links = await q
  if (links.error) throw links.error
  const ids = [...new Set(links.data.map((l) => l.guide_id))]
  if (!ids.length) return { links: [], live: [], reads: [] }
  const [live, reads] = await Promise.all([
    db.from('guide_revisions').select('id, guide_id, title').eq('status', 'published').in('guide_id', ids),
    userIds.length ? db.from('guide_reads').select('*').in('guide_id', ids).in('user_id', userIds) : { data: [], error: null },
  ])
  if (live.error) throw live.error
  if (reads.error) throw reads.error
  return { links: links.data, live: live.data, reads: reads.data }
}

export const myGuideReadsKey = (guideId: string) => ['guides', guideId, 'my-reads'] as const

export async function fetchMyGuideReads(db: SupabaseClient<Database>, guideId: string, userId: string): Promise<GuideRead[]> {
  const { data, error } = await db.from('guide_reads').select('*').eq('guide_id', guideId).eq('user_id', userId)
  if (error) throw error
  return data
}

// A second tap, or a resend after a lost answer, is already saved.
export async function markGuideRead(db: SupabaseClient<Database>, guideId: string, revisionId: string): Promise<void> {
  const { error } = await db.from('guide_reads').upsert({ guide_id: guideId, revision_id: revisionId },
    { onConflict: 'revision_id,user_id', ignoreDuplicates: true })
  check({ error }, false, 'This version can no longer be marked read.')
}

// Leads only (row-level security): a published guide on a task by hand, must-read, and off again.
export async function addTaskGuide(db: SupabaseClient<Database>, taskId: string, jobId: string, guideId: string): Promise<void> {
  const { error } = await db.from('task_guides').insert({ task_id: taskId, job_id: jobId, guide_id: guideId })
  if (error?.code !== '23505') check({ error }, false, 'This guide cannot be put on this task.')   // 23505: already on it
}
export const setMustRead = async (db: SupabaseClient<Database>, taskId: string, guideId: string, mustRead: boolean) =>
  check(await db.from('task_guides').update({ must_read: mustRead }).eq('task_id', taskId).eq('guide_id', guideId).select('task_id'), true,
    'This guide is no longer on the task.')
// Zero rows is fine: already off.
export const removeTaskGuide = async (db: SupabaseClient<Database>, taskId: string, guideId: string) =>
  check(await db.from('task_guides').delete().eq('task_id', taskId).eq('guide_id', guideId).select('task_id'))

// ---- Catalogue links (leads only: a tech reads none). Names only; never a cost.

export interface GuideLink { id: string; itemId: string | null; assemblyId: string | null; name: string }
export const guideLinksKey = (guideId: string) => ['guides', guideId, 'links'] as const

export async function fetchGuideLinks(db: SupabaseClient<Database>, guideId: string): Promise<GuideLink[]> {
  const { data, error } = await db.from('guide_links').select('id, item_id, assembly_id, items(name, part_number), assemblies(name)')
    .eq('guide_id', guideId).order('created_at')
  if (error) throw error
  return data.map((l) => ({ id: l.id, itemId: l.item_id, assemblyId: l.assembly_id,
    name: l.items ? [l.items.name, l.items.part_number].filter(Boolean).join(' · ') : l.assemblies?.name ?? '' }))
}

export type LinkTarget = { itemId: string; assemblyId: null; name: string } | { itemId: null; assemblyId: string; name: string }

// Active items (by name or part number) and assemblies (by name) matching the words, 10 of each.
export async function searchLinkTargets(db: SupabaseClient<Database>, q: string): Promise<LinkTarget[]> {
  const term = q.replace(/[,()"*%\\:]/g, ' ').trim()   // characters PostgREST's or() and ilike would read as syntax
  if (!term) return []
  const [items, assemblies] = await Promise.all([
    db.from('items').select('id, name, part_number').eq('is_active', true)
      .or(`name.ilike."*${term}*",part_number.ilike."*${term}*"`).order('name').limit(10),
    db.from('assemblies').select('id, name').eq('is_active', true).ilike('name', `%${term}%`).order('name').limit(10),
  ])
  if (items.error) throw items.error
  if (assemblies.error) throw assemblies.error
  return [
    ...items.data.map((i) => ({ itemId: i.id, assemblyId: null, name: [i.name, i.part_number].filter(Boolean).join(' · ') })),
    ...assemblies.data.map((a) => ({ itemId: null, assemblyId: a.id, name: `${a.name} (assembly)` })),
  ]
}

// Already linked (23505) is linked.
export async function addGuideLink(db: SupabaseClient<Database>, guideId: string, t: Pick<LinkTarget, 'itemId' | 'assemblyId'>): Promise<void> {
  const { error } = await db.from('guide_links').insert({ guide_id: guideId, item_id: t.itemId, assembly_id: t.assemblyId })
  if (error?.code !== '23505') check({ error }, false, 'Only a published guide can be linked.')
}
export const removeGuideLink = async (db: SupabaseClient<Database>, id: string) =>
  check(await db.from('guide_links').delete().eq('id', id).select('id'))

// ---- Review requests, and This helped / This was wrong

export type GuideReviewReason = Database['public']['Enums']['guide_review_reason']
export type GuideReviewStatus = Database['public']['Enums']['guide_review_status']
export type GuideReview = Database['public']['Tables']['guide_reviews']['Row']
export type ReviewWithPhotos = GuideReview & { photos: GuideFile[] }

export const REVIEW_REASONS: { id: GuideReviewReason; label: string }[] = [
  { id: 'out_of_date', label: 'Out of date' }, { id: 'step_wrong', label: 'A step is wrong' }, { id: 'missing_step', label: 'A step is missing' },
  { id: 'unsafe', label: 'Unsafe' }, { id: 'other', label: 'Other' },
]
export const reviewReasonLabel = (id: GuideReviewReason) => REVIEW_REASONS.find((r) => r.id === id)?.label ?? id
export const reviewStatusLabel: Record<Exclude<GuideReviewStatus, 'open'>, string> = { updated: 'Updated', no_change: 'No change needed' }
export const REVIEW_REFUSED = 'This guide can no longer be reviewed: it is not published.'

export function validateReview(i: { reason: GuideReviewReason; body: string }): string | null {
  if (i.reason === 'other' && !i.body.trim()) return 'Say what is wrong.'
  return hasPrice(i.body) ? PRICE_MESSAGE : null
}

// The request (made once under the form's id, so a retry never asks twice), then its photos.
export async function requestReview(db: SupabaseClient<Database>, userId: string,
  i: { id: string; guideId: string; reason: GuideReviewReason; body: string; photos: File[] }): Promise<PostResult> {
  const message = validateReview(i) ?? await insertOnce(
    () => db.from('guide_reviews').insert({ id: i.id, guide_id: i.guideId, reason: i.reason, body: i.body.trim(), author_id: userId }),   // the database stamps the author itself
    () => db.from('guide_reviews').select('id').eq('id', i.id).maybeSingle(),
    REVIEW_REFUSED, 'Couldn’t send.')
  if (message) return { ok: false, message }
  return { ok: true, failedPhotos: await uploadGuideFiles(db, { guideId: i.guideId, revisionId: null, stepId: null, reviewId: i.id, kind: 'photo', files: i.photos }) }
}

// Leads only (row-level security); once.
export async function closeReview(db: SupabaseClient<Database>, id: string, status: 'updated' | 'no_change', reply: string): Promise<void> {
  if (!reply.trim()) throw new Error('Write a reply: the requester sees it.')
  if (hasPrice(reply)) throw new Error(PRICE_MESSAGE)
  check(await db.from('guide_reviews').update({ status, reply: reply.trim() }).eq('id', id).select('id'), true, 'This review request is already closed.')
}

// My vote on a version; null takes it back. Row-level security keeps it to my own row.
export async function setFeedback(db: SupabaseClient<Database>, guideId: string, revisionId: string, helpful: boolean | null): Promise<void> {
  const gone = 'This version is no longer the live one. Reload the guide.'
  if (helpful === null) return check(await db.from('guide_feedback').delete().eq('revision_id', revisionId).select('revision_id'), false, gone)
  check(await db.from('guide_feedback').upsert({ guide_id: guideId, revision_id: revisionId, helpful }, { onConflict: 'revision_id,user_id' }), false, gone)
}

export const feedbackCounts = (rows: { helpful: boolean }[]) =>
  ({ helped: rows.filter((r) => r.helpful).length, wrong: rows.filter((r) => !r.helpful).length })

export const guideReviewsKey = (guideId: string) => ['guides', guideId, 'reviews'] as const
export const guideFeedbackKey = (revisionId: string) => ['guides', 'feedback', revisionId] as const
export const openReviewsKey = ['guides', 'open-reviews'] as const

// Signed links for review photos, one call.
async function withPhotos(db: SupabaseClient<Database>, reviews: GuideReview[]): Promise<ReviewWithPhotos[]> {
  if (!reviews.length) return []
  // shortcut: one page (PostgREST's 1000 rows) of review photos; page through fetchAll if they ever hold more.
  const files = await db.from('guide_files').select('*').in('review_id', reviews.map((r) => r.id)).order('created_at')
  if (files.error) throw files.error
  const paths = [...new Set(files.data.map((f) => f.storage_path))]
  const signed = paths.length ? await db.storage.from(GUIDE_FILES_BUCKET).createSignedUrls(paths, LINK_SECONDS) : { data: [], error: null }
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
  return reviews.map((r) => ({ ...r, photos: files.data.filter((f) => f.review_id === r.id).map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null })) }))
}

// Every review request on a guide, newest first (everyone reads them all).
export async function fetchGuideReviews(db: SupabaseClient<Database>, guideId: string): Promise<ReviewWithPhotos[]> {
  const rows = await fetchAll((from, to) => db.from('guide_reviews').select('*').eq('guide_id', guideId)
    .order('created_at', { ascending: false }).order('id').range(from, to))
  return withPhotos(db, rows)
}

// The open requests on every guide, oldest first, with the guide's live title (leads' Review requests).
export async function fetchOpenReviews(db: SupabaseClient<Database>): Promise<(ReviewWithPhotos & { title: string })[]> {
  const rows = await fetchAll((from, to) => db.from('guide_reviews').select('*').eq('status', 'open')
    .order('created_at').order('id').range(from, to))
  if (!rows.length) return []
  const live = await db.from('guide_revisions').select('guide_id, title').eq('status', 'published').in('guide_id', [...new Set(rows.map((r) => r.guide_id))])
  if (live.error) throw live.error
  return (await withPhotos(db, rows)).map((r) => ({ ...r, title: live.data.find((l) => l.guide_id === r.guide_id)?.title ?? '' }))
}

// The votes on a version the reader may see: their own, or every one for the leads.
export const fetchFeedback = (db: SupabaseClient<Database>, revisionId: string): Promise<{ user_id: string; helpful: boolean }[]> =>
  fetchAll((from, to) => db.from('guide_feedback').select('user_id, helpful').eq('revision_id', revisionId).order('user_id').range(from, to))

// ---- Tips from the crew: one level of replies, photos, optionally pinned to a step (by step_key, so across versions)

export type GuideComment = Database['public']['Tables']['guide_comments']['Row']
export type TipReply = GuideComment & { photos: GuideFile[] }
export interface Tip extends GuideComment { photos: GuideFile[]; replies: TipReply[] }

export const TIP_REFUSED = 'This tip was not accepted: the guide is no longer published.'
const TIP_MINUTES = 15

// Top level newest first, replies oldest first. A reply whose parent is not in `rows` (hidden, so the reader cannot
// read it) is left out: hiding a tip hides its thread.
// shortcut: the replies stay readable through the API (moderation, not a secret; prices are refused anyway); a policy that
// reads the parent would recurse on guide_comments, so if that matters later, stamp hidden_at on the replies in the guard.
export function threadTips(rows: GuideComment[], photos: GuideFile[]): Tip[] {
  const withPhotos = (c: GuideComment) => ({ ...c, photos: photos.filter((p) => p.comment_id === c.id) })
  const replies = rows.filter((r) => r.parent_id !== null).sort((a, b) => a.created_at.localeCompare(b.created_at))
  return rows.filter((r) => r.parent_id === null).sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((t) => ({ ...withPhotos(t), replies: replies.filter((r) => r.parent_id === t.id).map(withPhotos) }))
}

export const canEditTip = (t: Pick<GuideComment, 'author_id' | 'created_at'>, me: string, now: Date) =>
  t.author_id === me && now.getTime() - new Date(t.created_at).getTime() <= TIP_MINUTES * 60_000

export const tipsOnStep = (tips: Tip[], stepKey: string) => tips.filter((t) => t.step_key === stepKey)

export const guideTipsKey = (guideId: string) => ['guides', guideId, 'tips'] as const

// Every tip the reader may read on a guide (row-level security: hidden ones only to their author and the leads), with photos.
export async function fetchTips(db: SupabaseClient<Database>, guideId: string): Promise<Tip[]> {
  const rows = await fetchAll((from, to) => db.from('guide_comments').select('*').eq('guide_id', guideId).order('created_at').order('id').range(from, to))
  if (!rows.length) return []
  const files = await fetchAll((from, to) => db.from('guide_files').select('*').eq('guide_id', guideId).not('comment_id', 'is', null)
    .order('created_at').order('id').range(from, to))
  const paths = [...new Set(files.map((f) => f.storage_path))]
  const signed = paths.length ? await db.storage.from(GUIDE_FILES_BUCKET).createSignedUrls(paths, LINK_SECONDS) : { data: [], error: null }
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((s) => [s.path, s.signedUrl || null]))
  return threadTips(rows, files.map((f) => ({ ...f, url: urls.get(f.storage_path) ?? null })))
}

// The tip (made once under the form's id, so a retry never posts twice), then its photos.
export async function postTip(db: SupabaseClient<Database>, userId: string,
  i: { id: string; guideId: string; parentId: string | null; stepKey: string | null; body: string; photos: File[] }): Promise<PostResult> {
  const body = i.body.trim()
  const message = !body ? 'Write the tip.' : hasPrice(body) ? PRICE_MESSAGE : await insertOnce(
    () => db.from('guide_comments').insert({ id: i.id, guide_id: i.guideId, parent_id: i.parentId, step_key: i.stepKey, body, author_id: userId }),   // the database stamps the author itself
    () => db.from('guide_comments').select('id').eq('id', i.id).maybeSingle(),
    TIP_REFUSED, 'Couldn’t post.')
  if (message) return { ok: false, message }
  return { ok: true, failedPhotos: await uploadGuideFiles(db, { guideId: i.guideId, revisionId: null, stepId: null, commentId: i.id, kind: 'photo', files: i.photos }) }
}

const TIP_GONE = 'This tip can no longer be changed.'
export async function editTip(db: SupabaseClient<Database>, id: string, body: string): Promise<void> {
  if (!body.trim()) throw new Error('Write the tip.')
  if (hasPrice(body)) throw new Error(PRICE_MESSAGE)
  check(await db.from('guide_comments').update({ body: body.trim() }).eq('id', id).select('id'), true, TIP_GONE)
}
export async function deleteTip(db: SupabaseClient<Database>, id: string): Promise<void> {
  const answer = await db.from('guide_comments').delete().eq('id', id).select('id')
  if (answer.error?.code === '23503') throw new Error('This tip has replies.', { cause: answer.error })
  check(answer, true, 'This tip can no longer be deleted.')
}
// Leads only (row-level security and the guard); the database stamps who and when.
export const hideTip = async (db: SupabaseClient<Database>, id: string, hidden: boolean) =>
  check(await db.from('guide_comments').update({ hidden_at: hidden ? new Date().toISOString() : null }).eq('id', id).select('id'), true, TIP_GONE)
export const sendTipToGuide = async (db: SupabaseClient<Database>, id: string) =>
  check(await db.from('guide_comments').update({ promoted_at: new Date().toISOString() }).eq('id', id).select('id'), true, TIP_GONE)

// ---- From the field (leads only: a tech reads nothing in the queue)

export type FieldSourceKind = Database['public']['Enums']['field_source']
export type PrefillPhoto = Pick<JobFile, 'id' | 'file_name' | 'mime_type' | 'url'> & { storage_path?: string }
// task_photo: a task's photos, named by the task (its id is the task's).
export type FieldSource = { kind: 'roadblock'; roadblock: Roadblock & { photos: JobFile[] } } | { kind: 'note'; note: NoteRow & { photos: JobFile[] } }
  | { kind: 'report'; report: ReportRow & { photos: JobFile[] } } | { kind: 'comment'; tip: Tip }
  | { kind: 'task_photo'; task: { id: string; title: string }; photos: JobFile[] }
export interface Prefill { title: string; summary: string; firstStep: string; photos: PrefillPhoto[]; priceCut: boolean }

export const PRICE_LEFT_OUT = 'A price was left out.'
const cutPrice = (t: string) => t.replace(/\$\s*\d[\d,.]*/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '').trim()
const firstLine = (t: string) => (t.split('\n').map((l) => l.trim()).find(Boolean) ?? '').slice(0, 80)

export const sourceId = (s: FieldSource) => s.kind === 'roadblock' ? s.roadblock.id : s.kind === 'note' ? s.note.id
  : s.kind === 'report' ? s.report.id : s.kind === 'comment' ? s.tip.id : s.task.id

// A new guide's start from what the field reported. Any dollar figure is cut, and priceCut says so.
export function prefillFrom(s: FieldSource): Prefill {
  const [text, fix, photos]: [string, string | null, PrefillPhoto[]] = s.kind === 'roadblock' ? [s.roadblock.reason, s.roadblock.resolution_note, s.roadblock.photos]
    : s.kind === 'note' ? [s.note.body, null, s.note.photos]
    : s.kind === 'report' ? [s.report.team_note.trim() || s.report.work_done, null, s.report.photos]
    : s.kind === 'comment' ? [s.tip.body, null, s.tip.photos] : [s.task.title, null, s.photos]
  const problem = cutPrice(text)
  const fixed = fix === null ? null : cutPrice(fix)
  return { title: firstLine(problem), summary: fixed === null ? '' : `Problem: ${problem}\nFix: ${fixed}`,
    firstStep: s.kind === 'task_photo' ? '' : fixed ?? problem, photos, priceCut: hasPrice(text) || hasPrice(fix ?? '') }
}

// Each photo fetched through its link and uploaded as a step photo; the ones that failed are handed back.
// shortcut: one by one, through the browser; copy in Storage server side if photos get large or many.
export async function copyPhotosToGuide(db: SupabaseClient<Database>, a: { guideId: string; revisionId: string; stepId: string; photos: PrefillPhoto[] }): Promise<PrefillPhoto[]> {
  const failed: PrefillPhoto[] = []
  for (const photo of a.photos) {
    try {
      const res = await fetch(photo.url!)
      if (!res.ok) throw new Error(res.statusText)
      const file = new File([await res.blob()], photo.file_name, { type: photo.mime_type ?? '' })
      if ((await uploadGuideFiles(db, { guideId: a.guideId, revisionId: a.revisionId, stepId: a.stepId, kind: 'photo', files: [file] })).length) throw new Error('not saved')
    } catch {
      failed.push(photo)
    }
  }
  return failed
}

type QueueRef = { roadblock_id: string } | { job_note_id: string } | { daily_report_id: string } | { guide_comment_id: string } | { job_file_id: string }
const queueRef = (kind: FieldSourceKind, id: string): QueueRef => kind === 'roadblock' ? { roadblock_id: id } : kind === 'note' ? { job_note_id: id }
  : kind === 'report' ? { daily_report_id: id } : kind === 'comment' ? { guide_comment_id: id } : { job_file_id: id }

// The source's queue row is used for this guide: made so, or moved there when it was already waiting.
async function markUsed(db: SupabaseClient<Database>, s: FieldSource, guideId: string): Promise<void> {
  const used = { status: 'used', guide_id: guideId }
  if (s.kind === 'task_photo') {
    if (s.photos.length) check(await db.from('guide_queue').update(used).in('job_file_id', s.photos.map((p) => p.id)).eq('status', 'open'))
    return
  }
  const ref = queueRef(s.kind, sourceId(s))
  const { error } = await db.from('guide_queue').insert({ source: s.kind, ...ref, ...used })
  if (error?.code !== '23505') return check({ error })
  const [col, id] = Object.entries(ref)[0] as [keyof QueueRef & string, string]
  check(await db.from('guide_queue').update(used).eq(col as 'roadblock_id', id))
}

// A new guide (into null) or my working copy of a published one, with the prefill: the summary (new guide only), the
// step at the end, the chosen photos on it; then the source is marked used. Photos that did not copy are handed back.
// `done` records what is saved as it goes: a Retry passes the same object and resumes (same version, same step id),
// so a failure part way never makes a second guide, step or set of photos.
export interface StartProgress { revisionId?: string; stepId?: string | null; failed?: PrefillPhoto[] }
export async function startFromSource(db: SupabaseClient<Database>, s: FieldSource, into: { guideId: string } | null,
  photos: PrefillPhoto[], category: GuideCategory = 'company', done: StartProgress = {}): Promise<{ revisionId: string; guideId: string; stepId: string | null; failed: PrefillPhoto[] }> {
  const p = prefillFrom(s)
  const revisionId = done.revisionId ??= into ? await startRevision(db, into.guideId) : await startGuide(db, p.title || 'New guide', category)
  const draft = await fetchDraft(db, revisionId)
  if (!draft) throw new Error(EDIT_REFUSED)
  if (!into && p.summary) await saveGuideEdit(db, revisionId, { type: 'revision.update', patch: { summary: p.summary } })
  const stepId = done.stepId === undefined ? (done.stepId = p.firstStep || photos.length ? crypto.randomUUID() : null) : done.stepId
  // resent with the same id after a failure: the insert's 23505 reads as already saved
  if (stepId) await saveGuideEdit(db, revisionId, { type: 'step.add', step: { id: stepId, revision_id: revisionId, step_key: crypto.randomUUID(),
    sort_order: Math.max(0, ...draft.steps.map((x) => x.sort_order)) + 1, body: p.firstStep, created_at: new Date().toISOString() } })
  const failed = done.failed ??= stepId ? await copyPhotosToGuide(db, { guideId: draft.guide_id, revisionId, stepId, photos }) : []
  await markUsed(db, s, draft.guide_id)
  return { revisionId, guideId: draft.guide_id, stepId, failed }
}

export interface RecurringGroup { category: GuideCategory | null; words: string[]; roadblockIds: string[]; jobs: number; count: number }
type RecurringRow = Pick<Roadblock, 'id' | 'job_id' | 'reason' | 'category' | 'guide_id' | 'created_at' | 'kind'>

const STOP = new Set(['that', 'this', 'with', 'from', 'have', 'there', 'they', 'were', 'when', 'what', 'just', 'into', 'been', 'will',
  'some', 'again', 'still', 'need', 'needs', 'dont', 'does', 'after', 'before', 'about', 'your', 'their', 'them', 'then', 'than', 'also', 'only'])
const wordsOf = (t: string) => new Set((t.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4 && !STOP.has(w)))
const jaccard = (a: Set<string>, b: Set<string>) => {
  const shared = [...a].filter((w) => b.has(w)).length
  return shared / (a.size + b.size - shared || 1)
}

// Problems of the last 30 days that keep coming back: same category (or both none) and words that overlap (Jaccard
// >= 0.5, single link). Shown when a group spans 2+ jobs and none of it is linked to a guide; most jobs first.
export function groupRecurring(rows: RecurringRow[], now: Date): RecurringGroup[] {
  const since = now.getTime() - 30 * 86_400_000
  const list = rows.filter((r) => r.kind === 'problem' && new Date(r.created_at).getTime() >= since)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const words = list.map((r) => wordsOf(r.reason))
  const root = list.map((_, i) => i)
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])))
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (list[i].category === list[j].category && jaccard(words[i], words[j]) >= 0.5) root[find(j)] = find(i)
  }
  const groups = new Map<number, number[]>()
  list.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]))
  return [...groups.values()].filter((m) => m.every((i) => list[i].guide_id === null)).map((m): RecurringGroup => {
    const seen = m.flatMap((i) => [...words[i]])
    return { category: list[m[0]].category, words: [...new Set(seen.filter((w, k) => seen.indexOf(w) !== k))].sort(),
      roadblockIds: m.map((i) => list[i].id), jobs: new Set(m.map((i) => list[i].job_id)).size, count: m.length }
  }).filter((g) => g.jobs >= 2).sort((a, b) => b.jobs - a.jobs || b.count - a.count)
}

export const recurringLabel = (g: RecurringGroup) => `came up ${g.count} times this month on ${g.jobs} jobs — no guide yet`

export interface FieldItem { source: FieldSource; where: string; who: string; text: string }
export interface QueueItem extends FieldItem { id: string; kind: FieldSourceKind; addedByName: string; createdAt: string }
export type RecurringWithRows = RecurringGroup & { roadblocks: { id: string; reason: string; where: string; created_at: string }[] }
export const fieldQueueKey = ['guides', 'field'] as const
export const openQueueCountKey = ['guides', 'field', 'count'] as const

const rowsOf = async <T>(p: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
  const { data, error } = await p
  if (error) throw error
  return data ?? []
}
async function signFiles<R extends { storage_path: string }>(db: SupabaseClient<Database>, bucket: string, rows: R[]): Promise<(R & { url: string | null })[]> {
  const paths = [...new Set(rows.map((r) => r.storage_path))]
  const signed = paths.length ? await db.storage.from(bucket).createSignedUrls(paths, LINK_SECONDS) : { data: [], error: null }
  if (signed.error) throw signed.error
  const urls = new Map(signed.data.map((x) => [x.path, x.signedUrl || null]))
  return rows.map((r) => ({ ...r, url: urls.get(r.storage_path) ?? null }))
}
const jobWhere = (job: { job_number: number; phase_no: number | null; title: string } | null) => (job ? `${jobLabel(job.job_number, job.phase_no)} · ${job.title}` : '')

// Sources by kind and id (a task_photo by its task's id), each with where it came from, who and its words. A source
// the reader cannot read (or gone) is left out. Keys are `${kind}:${id}`.
// shortcut: one page (PostgREST's 1000 rows) per kind; page through fetchAll if the queue ever holds more.
export async function loadFieldSources(db: SupabaseClient<Database>, refs: { kind: FieldSourceKind; id: string }[]): Promise<Map<string, FieldItem>> {
  const ids = (k: FieldSourceKind) => [...new Set(refs.filter((r) => r.kind === k).map((r) => r.id))]
  const none = Promise.resolve([])
  const [rb, nt, rp, tp, tk] = [ids('roadblock'), ids('note'), ids('report'), ids('comment'), ids('task_photo')]
  const jobPhoto = (col: 'roadblock_id' | 'job_note_id' | 'daily_report_id' | 'task_id', of: string[]) =>
    of.length ? rowsOf(db.from('job_files').select('*').eq('kind', 'photo').in(col, of)) : none
  const [roadblocks, notes, reports, tips, tasks, photos, tipFiles] = await Promise.all([
    rb.length ? rowsOf(db.from('roadblocks').select('*, job:jobs(job_number, phase_no, title)').in('id', rb)) : none,
    nt.length ? rowsOf(db.from('job_notes').select('*, job:jobs(job_number, phase_no, title)').in('id', nt)) : none,
    rp.length ? rowsOf(db.from('daily_reports').select('*, job:jobs(job_number, phase_no, title)').in('id', rp)) : none,
    tp.length ? rowsOf(db.from('guide_comments').select('*').in('id', tp)) : none,
    tk.length ? rowsOf(db.from('tasks').select('id, title, job:jobs(job_number, phase_no, title)').in('id', tk)) : none,
    Promise.all([jobPhoto('roadblock_id', rb), jobPhoto('job_note_id', nt), jobPhoto('daily_report_id', rp), jobPhoto('task_id', tk)])
      .then((all) => signFiles(db, JOB_FILES_BUCKET, all.flat())),
    tp.length ? rowsOf(db.from('guide_files').select('*').in('comment_id', tp)).then((f) => signFiles(db, GUIDE_FILES_BUCKET, f)) : none,
  ])
  const guideIds = [...new Set(tips.map((t) => t.guide_id))]
  const titles = guideIds.length ? await rowsOf(db.from('guide_revisions').select('guide_id, title').eq('status', 'published').in('guide_id', guideIds)) : []
  const out = new Map<string, FieldItem>()
  for (const { job, ...r } of roadblocks) out.set(`roadblock:${r.id}`, { source: { kind: 'roadblock', roadblock: { ...r, photos: photos.filter((p) => p.roadblock_id === r.id) } },
    where: jobWhere(job), who: r.author_name, text: r.resolution_note ? `${r.reason}\nFix: ${r.resolution_note}` : r.reason })
  for (const { job, ...n } of notes) out.set(`note:${n.id}`, { source: { kind: 'note', note: { ...n, photos: photos.filter((p) => p.job_note_id === n.id) } },
    where: jobWhere(job), who: n.author_name, text: n.body })
  for (const { job, ...r } of reports) out.set(`report:${r.id}`, { source: { kind: 'report', report: { ...r, photos: photos.filter((p) => p.daily_report_id === r.id) } },
    where: jobWhere(job), who: r.author_name, text: r.team_note || r.work_done })
  for (const t of tips) out.set(`comment:${t.id}`, { source: { kind: 'comment', tip: { ...t, photos: tipFiles.filter((f) => f.comment_id === t.id), replies: [] } },
    where: `Tip on ${titles.find((g) => g.guide_id === t.guide_id)?.title ?? 'a guide'}`, who: t.author_name, text: t.body })
  for (const { job, ...k } of tasks) out.set(`task_photo:${k.id}`, { source: { kind: 'task_photo', task: k, photos: photos.filter((p) => p.task_id === k.id) },
    where: jobWhere(job), who: '', text: k.title })
  return out
}

const queueSourceId = (q: Database['public']['Tables']['guide_queue']['Row']) =>
  (q.roadblock_id ?? q.job_note_id ?? q.daily_report_id ?? q.guide_comment_id ?? q.job_file_id)!

// What From the field shows: guides waiting for approval, open review requests, open queue items newest first, and the
// recurring problems with the roadblocks behind each.
export async function fetchFieldQueue(db: SupabaseClient<Database>, now = new Date()): Promise<{ submissions: Submission[];
  reviews: Awaited<ReturnType<typeof fetchOpenReviews>>; items: QueueItem[]; recurring: RecurringWithRows[] }> {
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  const [submissions, reviews, queue, problems] = await Promise.all([
    fetchSubmissions(db), fetchOpenReviews(db),
    fetchAll((from, to) => db.from('guide_queue').select('*').eq('status', 'open').order('created_at', { ascending: false }).order('id').range(from, to)),
    fetchAll((from, to) => db.from('roadblocks').select('id, job_id, reason, category, guide_id, created_at, kind, job:jobs(job_number, phase_no, title)')
      .eq('kind', 'problem').gte('created_at', since).order('id').range(from, to)),
  ])
  // a task photo is listed under its task
  const fileIds = queue.filter((q) => q.source === 'task_photo').map((q) => q.job_file_id!)
  const files = fileIds.length ? await rowsOf(db.from('job_files').select('id, task_id').in('id', fileIds)) : []
  const refOf = (q: (typeof queue)[number]) => ({ kind: q.source, id: q.source === 'task_photo' ? files.find((f) => f.id === q.job_file_id)?.task_id ?? '' : queueSourceId(q) })
  const sources = await loadFieldSources(db, queue.map(refOf).filter((r) => r.id))
  const items = queue.flatMap((q): QueueItem[] => {
    const r = refOf(q)
    const s = sources.get(`${r.kind}:${r.id}`)
    return s ? [{ ...s, id: q.id, kind: q.source, addedByName: q.added_by_name, createdAt: q.created_at }] : []
  })
  const recurring = groupRecurring(problems, now).map((g) => ({ ...g, roadblocks: g.roadblockIds.map((id) => {
    const r = problems.find((p) => p.id === id)!
    return { id, reason: r.reason, where: jobWhere(r.job), created_at: r.created_at }
  }) }))
  return { submissions, reviews, items, recurring }
}

// open queue items plus the step photos waiting: both are decided on From the field
export async function fetchOpenQueueCount(db: SupabaseClient<Database>): Promise<number> {
  const [queue, photos] = await Promise.all([
    db.from('guide_queue').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    db.from('guide_step_photos').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ])
  if (queue.error) throw queue.error
  if (photos.error) throw photos.error
  return (queue.count ?? 0) + (photos.count ?? 0)
}

// Leads: a source is useful for the guide. Already in the queue (23505) is in it.
export async function markUseful(db: SupabaseClient<Database>, s: { kind: FieldSourceKind; id: string }): Promise<void> {
  const { error } = await db.from('guide_queue').insert({ source: s.kind, ...queueRef(s.kind, s.id) })
  if (error?.code !== '23505') check({ error }, false, 'Only the office and supervisors fill From the field.')
}

export const dismissQueueItem = async (db: SupabaseClient<Database>, id: string) =>
  check(await db.from('guide_queue').update({ status: 'dismissed' }).eq('id', id).eq('status', 'open').select('id'), true,
    'This item was already used or dismissed.')
