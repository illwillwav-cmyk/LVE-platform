import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, it } from 'vitest'
import type { Database } from './database.types'
import type { NoteRow, ReportRow } from './field-log'
import { hasPrice, PRICE_MESSAGE } from './guide-text'
import {
  applyGuideEdit, canEditTip, compareFolders, groupByFolder, parseFolder, groupRecurring, prefillFrom, publishRevision, OlderBaseError, recurringLabel, feedbackCounts, threadTips, tipsOnStep, filterGuides, validateReview, guideHistory, readState, taskGuides, submissionFacts, keepUnsaved, moveStep, parseGuideFilter, parseTags, revisionChanges, saveGuideEdit, startFromSource, uploadGuideFiles,
  type GuideCard, type GuideComment, type GuideDraft, type GuideFile, type GuideEdit, type GuideRevision, type GuideStep, type RevisionParts,
} from './guides'
import type { JobFile } from './job-files'
import type { Roadblock } from './roadblocks'

it('reads tags: lower case, unique, at most ten', () => {
  expect(parseTags(' Cat6, cat6 Jacks,,  RJ45 ')).toEqual(['cat6', 'jacks', 'rj45'])
  expect(parseTags('')).toEqual([])
  expect(parseTags('a b c d e f g h i j k')).toBe('At most 10 tags.')
})
it('a tag over 30 characters is refused with a message', () =>
  expect(parseTags(`ok ${'x'.repeat(31)}`)).toBe(`A tag can be at most 30 characters: ${'x'.repeat(31)}`))

const parts = (over: Partial<RevisionParts> = {}): RevisionParts => ({
  title: 'Cat6', category: 'cabling', folder: null, tags: ['cat6'], summary: 'S', tools: 'crimper', done_looks_like: 'tested',
  steps: [{ step_key: 'k1', body: 'one', photoPaths: [] }, { step_key: 'k2', body: 'two', photoPaths: [] }, { step_key: 'k3', body: 'three', photoPaths: ['p'] }],
  attachmentPaths: ['a.pdf'], ...over,
})
it('lists what changed between versions by part', () => {
  expect(revisionChanges(parts(), parts())).toEqual([])
  const p = parts()
  expect(revisionChanges(p, parts({
    title: 'Cat6A', tools: 'crimper\ntester', done_looks_like: 'passes',
    steps: [p.steps[0], { ...p.steps[1], body: 'two!' }, { ...p.steps[2], photoPaths: ['p', 'q'] }, { step_key: 'k4', body: 'four', photoPaths: [] }],
    attachmentPaths: [],
  }))).toEqual(['Title', 'Tools and materials', 'Steps 2, 3', 'New step 4', 'Done looks like', 'Attachments'])
  expect(revisionChanges(p, parts({ steps: [p.steps[0], p.steps[2]] }))).toEqual(['Step removed'])
})
it('the history lists published versions newest first, each against the one before it', () => {
  const rev = (id: string, published_at: string, title: string) =>
    ({ id, published_at, title, category: 'cabling', tags: [], summary: '', tools: '', done_looks_like: '', author_name: 'Jo', decided_by_name: 'Sam' }) as unknown as GuideDraft
  const step = (id: string, revision_id: string, step_key: string, body: string) => ({ id, revision_id, step_key, body, sort_order: 1, created_at: '' }) as GuideStep
  const history = guideHistory(
    [rev('r2', '2026-11-14T10:00:00Z', 'Cat6'), rev('r1', '2026-11-01T10:00:00Z', 'Cat6')],
    [step('s1', 'r1', 'k1', 'one'), step('s2', 'r2', 'k1', 'one'), step('s3', 'r2', 'k2', 'two')],
    [{ revision_id: 'r2', step_id: 's2', kind: 'photo', storage_path: 'guides/g/p.jpg' }])
  expect(history.map((h) => [h.revision.id, h.changes])).toEqual([['r2', ['Step 1', 'New step 2']], ['r1', ['New guide']]])
})
it('a first version is a New guide', () => expect(revisionChanges(null, parts())).toEqual(['New guide']))
it('a step keeps its number by step_key, so a moved step reads as Steps 2, 3', () => {
  const p = parts()
  expect(revisionChanges(p, parts({ steps: [p.steps[0], p.steps[2], p.steps[1]] }))).toEqual(['Steps 2, 3'])
})

const card = (guideId: string, title: string, category: GuideCard['category'], tags: string[]): GuideCard =>
  ({ guideId, revisionId: `r${guideId}`, title, category, folder: null, tags, summary: '', authorName: 'Jo', approvedBy: 'Sam', publishedAt: '2026-11-15', underReview: false })
const cards = [card('1', 'Zip ties', 'cabling', ['cat6']), card('2', 'Aiming a camera', 'cameras', []), card('3', 'Bonding', 'cabling', ['ground'])]
it('filters by category and tag; a search keeps its own order', () => {
  expect(filterGuides(cards, { category: null, tag: null, ids: null }).map((c) => c.guideId)).toEqual(['2', '3', '1'])
  expect(filterGuides(cards, { category: 'cabling', tag: null, ids: null }).map((c) => c.guideId)).toEqual(['3', '1'])
  expect(filterGuides(cards, { category: null, tag: 'cat6', ids: null }).map((c) => c.guideId)).toEqual(['1'])
  expect(filterGuides(cards, { category: 'cabling', tag: null, ids: new Set(['1', '2', '3']) }).map((c) => c.guideId)).toEqual(['1', '3'])
  expect(parseGuideFilter(new URLSearchParams('q=+jack+&category=cameras&tag=Cat6'))).toEqual({ q: 'jack', category: 'cameras', tag: 'cat6' })
  expect(parseGuideFilter(new URLSearchParams('category=boats'))).toEqual({ q: '', category: null, tag: null })
})

// saveGuideEdit against a fake db that records each call and answers with `answer`
let calls: unknown[] = []
let answer: { error: { code: string; message: string } | null; rows: number } = { error: null, rows: 1 }
beforeEach(() => { calls = []; answer = { error: null, rows: 1 } })
const result = () => ({ data: answer.error ? null : Array.from({ length: answer.rows }, () => ({ id: 'x' })), error: answer.error })
const db = {
  from: (table: string) => ({
    insert: async (row: unknown) => { calls.push({ table, op: 'insert', row }); return { error: answer.error } },
    update: (patch: unknown) => ({ eq: (_c: string, id: string) => ({ select: async () => { calls.push({ table, op: 'update', patch, id }); return result() } }) }),
    delete: () => ({ eq: (_c: string, id: string) => ({ select: async () => { calls.push({ table, op: 'delete', id }); return result() } }) }),
  }),
} as unknown as SupabaseClient<Database>

const step = (id: string, sort_order: number, body = id): GuideStep =>
  ({ id, revision_id: 'r1', step_key: `k${id}`, sort_order, body, created_at: '2026-11-15T00:00:00Z' })

it('a guide edit with a price is refused before it is sent', async () => {
  await expect(saveGuideEdit(db, 'r1', { type: 'step.add', step: step('a', 1, 'Use the $ 5 punch tool') })).rejects.toThrow(PRICE_MESSAGE)
  await expect(saveGuideEdit(db, 'r1', { type: 'revision.update', patch: { tags: ['$40'] } })).rejects.toThrow(PRICE_MESSAGE)
  expect(calls).toEqual([])
  await saveGuideEdit(db, 'r1', { type: 'revision.update', patch: { title: 'Cat6' } })
  expect(calls).toEqual([{ table: 'guide_revisions', op: 'update', patch: { title: 'Cat6' }, id: 'r1' }])
})
it("the database's price refusal reads the same", async () => {
  answer = { error: { code: '23514', message: 'new row violates check constraint "guide_steps_body_check"' }, rows: 0 }
  await expect(saveGuideEdit(db, 'r1', { type: 'step.update', id: 'a', patch: { body: 'x' } })).rejects.toThrow(PRICE_MESSAGE)
  answer = { error: { code: '42501', message: 'this version of the guide cannot be changed' }, rows: 0 }
  await expect(saveGuideEdit(db, 'r1', { type: 'revision.update', patch: { title: 'x' } })).rejects.toThrow('This version can no longer be edited.')
  answer = { error: null, rows: 0 }   // row-level security hides a version that is no longer mine to edit
  await expect(saveGuideEdit(db, 'r1', { type: 'step.update', id: 'a', patch: { body: 'x' } })).rejects.toThrow('This version can no longer be edited.')
})
it('a step resent after a lost answer is not an error', async () => {
  answer = { error: { code: '23505', message: 'duplicate key value' }, rows: 0 }
  await expect(saveGuideEdit(db, 'r1', { type: 'step.add', step: step('a', 1) })).resolves.toBeUndefined()
})

it('moving a step up puts it between its new neighbours', () => {
  const steps = [step('a', 1), step('b', 2), step('c', 3), step('d', 4)]
  expect(moveStep(steps, 'c', -1)).toEqual([{ type: 'step.update', id: 'c', patch: { sort_order: 1.5 } }])
  expect(moveStep(steps, 'b', -1)).toEqual([{ type: 'step.update', id: 'b', patch: { sort_order: 0 } }])
  expect(moveStep(steps, 'c', 1)).toEqual([{ type: 'step.update', id: 'c', patch: { sort_order: 5 } }])
  expect(moveStep(steps, 'a', -1)).toEqual([]); expect(moveStep(steps, 'd', 1)).toEqual([])
  // steps that share a number are renumbered in their new order
  expect(moveStep([step('a', 0), step('b', 0), step('c', 0)], 'c', -1)).toEqual([
    { type: 'step.update', id: 'a', patch: { sort_order: 1 } }, { type: 'step.update', id: 'c', patch: { sort_order: 2 } },
    { type: 'step.update', id: 'b', patch: { sort_order: 3 } }])
})

it('a failed edit stays for Retry until a newer edit writes the same field, or Retry sends it again', () => {
  const step1: GuideEdit = { type: 'step.update', id: 's1', patch: { body: 'a paragraph' } }
  const title: GuideEdit = { type: 'revision.update', patch: { title: 'T' } }
  const added: GuideEdit = { type: 'step.add', step: step('s3', 3) }
  const failed = [step1, title, added]
  // An edit somewhere else (the review's case: Step 2 after a failed Step 1) loses nothing.
  expect(keepUnsaved(failed, { type: 'step.update', id: 's2', patch: { body: 'two' } })).toEqual(failed)
  expect(keepUnsaved(failed, { type: 'revision.update', patch: { summary: 'S' } })).toEqual(failed)
  // A newer save of the same field wins, so Retry never writes the older text over it.
  expect(keepUnsaved(failed, { type: 'step.update', id: 's1', patch: { body: 'newer' } })).toEqual([title, added])
  expect(keepUnsaved([{ type: 'revision.update', patch: { title: 'T', summary: 'S' } }], { type: 'revision.update', patch: { title: 'U' } }))
    .toEqual([{ type: 'revision.update', patch: { summary: 'S' } }])
  expect(keepUnsaved(failed, { type: 'step.update', id: 's1', patch: { sort_order: 9 } }))
    .toEqual(failed)
  expect(keepUnsaved(failed, { type: 'step.delete', id: 's1' })).toEqual([title, added])
  expect(keepUnsaved(failed, { type: 'step.delete', id: 's3' })).toEqual([step1, title])
  // Retry sends each again: each leaves the list (and comes back only if it fails again).
  expect(failed.reduce(keepUnsaved, failed)).toEqual([])
})

it('applyGuideEdit is idempotent', () => {
  const d: GuideDraft = {
    id: 'r1', created_at: '', guide_id: 'g1', base_revision_id: null, author_id: 'u1', author_name: 'Jo', status: 'draft', title: 'T', summary: '',
    tools: '', done_looks_like: '', category: 'company', folder: null, tags: [], submitted_at: null, decided_at: null, published_at: null, decided_by_name: '',
    decision_note: '', steps: [step('a', 1)], files: [],
  }
  const edits = [
    { type: 'step.add', step: step('b', 2) }, { type: 'step.update', id: 'a', patch: { body: 'A' } },
    { type: 'revision.update', patch: { title: 'U' } }, { type: 'step.delete', id: 'b' },
  ] as const
  for (const e of edits) expect(applyGuideEdit(applyGuideEdit(d, e), e)).toEqual(applyGuideEdit(d, e))
  expect(applyGuideEdit(d, edits[0]).steps.map((s) => s.id)).toEqual(['a', 'b'])
  expect(applyGuideEdit(d, edits[3]).steps.map((s) => s.id)).toEqual(['a'])
})

it('a file that fails is handed back and the rest still go', async () => {
  const uploads: string[] = []
  const rows: { storage_path: string }[] = []
  let fail = [true, false]
  const fdb = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    storage: { from: (bucket: string) => ({ upload: async (path: string) => {
      if (fail.shift()) return { error: { message: 'timed out' } }
      uploads.push(`${bucket}:${path}`); return { error: null }
    } }) },
    from: () => ({ insert: async (row: { storage_path: string }) => { rows.push(row); return { error: null } } }),
  } as unknown as SupabaseClient<Database>
  const one = new File(['1'], 'one.jpg'); const two = new File(['2'], 'my photo.jpg')
  expect(await uploadGuideFiles(fdb, { guideId: 'g1', revisionId: 'r1', stepId: 's1', kind: 'photo', files: [one, two] })).toEqual([one])
  expect(uploads).toHaveLength(1); expect(uploads[0]).toMatch(/^guide-files:guides\/g1\/u1\/[0-9a-f-]{36}-my_photo\.jpg$/)
  expect(rows).toEqual([expect.objectContaining({ guide_id: 'g1', revision_id: 'r1', step_id: 's1', kind: 'photo', file_name: 'my photo.jpg', storage_path: uploads[0].slice(12) })])
  fail = []
})

const version = (id: string, over: Partial<GuideRevision> = {}): GuideRevision => ({
  id, created_at: '2026-11-01T00:00:00Z', guide_id: 'g1', base_revision_id: null, author_id: 'u1', author_name: 'Jordan', status: 'published',
  title: 'Cat6', summary: 'S', tools: '', done_looks_like: '', category: 'cabling', folder: null, tags: [], submitted_at: null, decided_at: null,
  published_at: '2026-11-14T10:00:00Z', decided_by_name: 'Sam', decision_note: '', ...over,
})
const sub = (base: string | null, over: Partial<GuideRevision> = {}) =>
  version('v9', { base_revision_id: base, status: 'submitted', published_at: null, submitted_at: '2026-11-15T09:00:00Z', ...over })

it('a submission says when it was written against an older version', () => {
  const live = version('v2', { author_name: 'Sam' })
  const older = submissionFacts(sub('v1'), live, [], [])
  expect(older).toMatchObject({ revisionId: 'v9', guideId: 'g1', title: 'Cat6', authorName: 'Jordan', submittedAt: '2026-11-15T09:00:00Z',
    isNew: false, olderBase: true, live: { authorName: 'Sam', publishedAt: '2026-11-14T10:00:00Z' } })
  expect(submissionFacts(sub('v2'), live, [], [])).toMatchObject({ isNew: false, olderBase: false })
  expect(submissionFacts(sub(null), null, [], [])).toMatchObject({ isNew: true, olderBase: false, live: null, changes: ['New guide'] })
})

it('an edit lists its changes against the live version', () => {
  const live = version('v2')
  const steps = [
    { id: 's1', revision_id: 'v2', step_key: 'k1', sort_order: 1, body: 'one', created_at: '' },
    { id: 's2', revision_id: 'v9', step_key: 'k1', sort_order: 1, body: 'one, better', created_at: '' },
  ]
  const files = [{ revision_id: 'v9', step_id: null, kind: 'attachment' as const, storage_path: 'guides/g1/a.pdf' }]
  expect(submissionFacts(sub('v2', { title: 'Terminating Cat6' }), live, steps, files).changes).toEqual(['Title', 'Step 1', 'Attachments'])
})

it('read state: unread, read, and updated after a newer version', () => {
  const read = (revision_id: string, guide_id: string, user_id: string, read_at: string) => ({ revision_id, guide_id, user_id, read_at })
  const byTask = taskGuides({
    links: [{ task_id: 't1', guide_id: 'g1', must_read: true }, { task_id: 't1', guide_id: 'g2', must_read: false }, { task_id: 't2', guide_id: 'g3', must_read: false }],
    live: [{ id: 'g1v2', guide_id: 'g1', title: 'Cat6' }, { id: 'g2v1', guide_id: 'g2', title: 'Aiming' }, { id: 'g3v1', guide_id: 'g3', title: 'Bonding' }],
    // g1: read v1, then v2 went live; g2: read the live one before an older one's later re-read; someone else read g3
    reads: [read('g1v1', 'g1', 'me', '2026-11-01'), read('g2v1', 'g2', 'me', '2026-11-01'), read('g2v0', 'g2', 'me', '2026-11-02'), read('g3v1', 'g3', 'ann', '2026-11-01')],
  }, 'me')
  expect(byTask.t1.map((g) => [g.title, g.mustRead, readState(g)])).toEqual([['Aiming', false, 'read'], ['Cat6', true, 'updated']])
  expect(byTask.t2.map(readState)).toEqual(['unread'])
  expect(readState({ liveRevisionId: 'v1', readRevisionId: null })).toBe('unread')
})

it('a review request says why: Other needs words, and no price', () => {
  expect(validateReview({ reason: 'out_of_date', body: '' })).toBeNull()
  expect(validateReview({ reason: 'other', body: '  ' })).toBe('Say what is wrong.')
  expect(validateReview({ reason: 'other', body: 'The photo is of the old jack' })).toBeNull()
  expect(validateReview({ reason: 'step_wrong', body: 'Costs $12 now' })).toBe(PRICE_MESSAGE)
})

it('counts This helped and This was wrong', () => {
  expect(feedbackCounts([])).toEqual({ helped: 0, wrong: 0 })
  expect(feedbackCounts([{ helpful: true }, { helpful: false }, { helpful: true }])).toEqual({ helped: 2, wrong: 1 })
})

const tip = (id: string, created_at: string, over: Partial<GuideComment> = {}): GuideComment => ({
  id, created_at, guide_id: 'g1', parent_id: null, step_key: null, author_id: 'u1', author_name: 'Jo', body: id, edited_at: null,
  hidden_at: null, promoted_at: null, hidden_by_name: '', promoted_by_name: '', ...over,
})
const tipPhoto = (id: string, comment_id: string) => ({ id, comment_id, storage_path: `guides/g1/${id}.jpg`, url: null }) as unknown as GuideFile

it('threads tips with one level of replies', () => {
  const tips = threadTips([
    tip('a', '2026-11-15T09:00:00Z'), tip('b', '2026-11-15T10:00:00Z'),
    tip('a2', '2026-11-15T11:30:00Z', { parent_id: 'a' }), tip('a1', '2026-11-15T11:00:00Z', { parent_id: 'a' }),
  ], [tipPhoto('p1', 'a'), tipPhoto('p2', 'a1')])
  expect(tips.map((t) => [t.id, t.replies.map((r) => r.id)])).toEqual([['b', []], ['a', ['a1', 'a2']]])
  expect(tips[1].photos.map((p) => p.id)).toEqual(['p1'])
  expect(tips[1].replies[0].photos.map((p) => p.id)).toEqual(['p2'])
})
it("a hidden tip's replies are not shown to the crew", () => {
  // the reader cannot read the hidden tip `a`, so its reply comes back alone
  expect(threadTips([tip('a1', '2026-11-15T11:00:00Z', { parent_id: 'a' }), tip('b', '2026-11-15T10:00:00Z')], []).map((t) => [t.id, t.replies.length]))
    .toEqual([['b', 0]])
})
it('a tip is editable for 15 minutes by its author only', () => {
  const t = tip('a', '2026-11-15T10:00:00Z')
  expect(canEditTip(t, 'u1', new Date('2026-11-15T10:14:59Z'))).toBe(true)
  expect(canEditTip(t, 'u1', new Date('2026-11-15T10:15:01Z'))).toBe(false)
  expect(canEditTip(t, 'u2', new Date('2026-11-15T10:01:00Z'))).toBe(false)
})
it('tips pinned to a step follow its step_key', () => {
  const tips = threadTips([tip('a', '2026-11-15T09:00:00Z', { step_key: 'k2' }), tip('b', '2026-11-15T10:00:00Z'),
    tip('a1', '2026-11-15T11:00:00Z', { parent_id: 'a', step_key: 'k1' })], [])
  // a new version's step 2 keeps the step_key, so the pin follows it wherever it moves
  expect(tipsOnStep(tips, 'k2').map((t) => t.id)).toEqual(['a'])
  expect(tipsOnStep(tips, 'k1')).toEqual([])
})

// ---- From the field
const fieldPhoto = (id: string) => ({ id, file_name: `${id}.jpg`, mime_type: 'image/jpeg', url: `https://files.test/${id}` }) as JobFile
const problem = (over: Partial<Roadblock> = {}) => ({ id: 'r1', job_id: 'j1', kind: 'problem', reason: 'Reader has no power\nat the north gate',
  resolution_note: 'Reset the breaker in panel B', category: null, guide_id: null, created_at: '2026-11-10T10:00:00Z', ...over }) as Roadblock

it('prefills a guide from a resolved roadblock: title, problem and fix, the fix as step one, its photos', () => {
  expect(prefillFrom({ kind: 'roadblock', roadblock: { ...problem(), photos: [fieldPhoto('p1')] } })).toEqual({
    title: 'Reader has no power', summary: 'Problem: Reader has no power\nat the north gate\nFix: Reset the breaker in panel B',
    firstStep: 'Reset the breaker in panel B', photos: [fieldPhoto('p1')], priceCut: false })
  expect(prefillFrom({ kind: 'roadblock', roadblock: { ...problem({ reason: 'x'.repeat(100) }), photos: [] } }).title).toHaveLength(80)
})
it('prefills from a note, a team note, a tip and a task\'s photos', () => {
  const note = { id: 'n1', body: 'Panel is behind the ice machine', photos: [fieldPhoto('p2')] } as unknown as NoteRow & { photos: JobFile[] }
  expect(prefillFrom({ kind: 'note', note })).toEqual({ title: 'Panel is behind the ice machine', summary: '',
    firstStep: 'Panel is behind the ice machine', photos: [fieldPhoto('p2')], priceCut: false })
  const report = { id: 'd1', work_done: 'Pulled drops', team_note: '  Gate code changed to 7788 ', photos: [] } as unknown as ReportRow & { photos: JobFile[] }
  expect(prefillFrom({ kind: 'report', report })).toMatchObject({ title: 'Gate code changed to 7788', firstStep: 'Gate code changed to 7788' })
  expect(prefillFrom({ kind: 'report', report: { ...report, team_note: '' } })).toMatchObject({ title: 'Pulled drops', firstStep: 'Pulled drops' })
  const t = { ...tip('t1', '2026-11-15T10:00:00Z'), body: 'Shim the base on brick', photos: [], replies: [] }
  expect(prefillFrom({ kind: 'comment', tip: t })).toMatchObject({ title: 'Shim the base on brick', firstStep: 'Shim the base on brick' })
  expect(prefillFrom({ kind: 'task_photo', task: { id: 'k1', title: 'Mount cameras' }, photos: [fieldPhoto('p3')] }))
    .toEqual({ title: 'Mount cameras', summary: '', firstStep: '', photos: [fieldPhoto('p3')], priceCut: false })
})
it('a Retry after a failure part way resumes the same guide and step, never a second one', async () => {
  const log: string[] = []
  const stepIds: string[] = []
  let queueFails = true
  const ok = (data: unknown) => Promise.resolve({ data, error: null })
  const sdb = {
    rpc: async (fn: string) => { log.push(fn); return { data: `rev${log.filter((x) => x === fn).length}`, error: null } },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => ok({ id: 'rev1', guide_id: 'g1' }), order: () => ({ order: () => ok([]) }) }),
      }),
      update: () => ({ eq: () => ({ select: () => ok([{ id: 'rev1' }]) }) }),
      insert: async (row: { id?: string }) => {
        log.push(`${table}.insert`)
        if (table === 'guide_steps') { stepIds.push(row.id!); return { error: stepIds.length > 1 ? { code: '23505', message: 'duplicate key value' } : null } }
        return { error: queueFails ? { code: '', message: 'Failed to fetch' } : null }
      },
    }),
  } as unknown as SupabaseClient<Database>
  const note = { id: 'n1', body: 'Panel is behind the ice machine', photos: [] } as unknown as NoteRow & { photos: JobFile[] }
  const done = {}
  await expect(startFromSource(sdb, { kind: 'note', note }, null, [], 'company', done)).rejects.toThrow('Failed to fetch')
  queueFails = false
  expect(await startFromSource(sdb, { kind: 'note', note }, null, [], 'company', done)).toMatchObject({ revisionId: 'rev1', guideId: 'g1' })
  expect(log.filter((x) => x === 'start_guide')).toHaveLength(1)
  expect(stepIds).toHaveLength(2); expect(stepIds[1]).toBe(stepIds[0])
})
it('leaves a price out of the prefill and says so', () => {
  const p = prefillFrom({ kind: 'roadblock', roadblock: { ...problem({ reason: 'Reader costs $ 45.50 to replace', resolution_note: 'Bought one for $45' }), photos: [] } })
  expect(p.priceCut).toBe(true)
  expect(p.title).toBe('Reader costs to replace')
  expect(hasPrice(`${p.title} ${p.summary} ${p.firstStep}`)).toBe(false)
})

const now = new Date('2026-11-15T12:00:00Z')
it('groups recurring problems by category and shared words across jobs', () => {
  const groups = groupRecurring([
    problem({ id: 'a', job_id: 'j1', reason: 'Gate reader has no power', created_at: '2026-11-01T10:00:00Z' }),
    problem({ id: 'b', job_id: 'j2', reason: 'No power at the gate reader', created_at: '2026-11-05T10:00:00Z' }),
    problem({ id: 'c', job_id: 'j3', reason: 'Gate reader no power again', created_at: '2026-11-12T10:00:00Z' }),
    problem({ id: 'd', job_id: 'j1', reason: 'Power out on the gate reader', created_at: '2026-11-14T10:00:00Z' }),
    problem({ id: 'e', job_id: 'j2', reason: 'Ceiling tiles missing in the lobby' }),
    problem({ id: 'f', job_id: 'j3', reason: 'Gate reader has no power', category: 'access_control' }),   // another category
  ], now)
  expect(groups).toEqual([{ category: null, words: ['gate', 'power', 'reader'], roadblockIds: ['d', 'c', 'b', 'a'], jobs: 3, count: 4 }])
})
it('one job, a linked guide, or older than 30 days is not recurring', () => {
  const pair = (over: Partial<Roadblock>) => groupRecurring([problem({ id: 'a', job_id: 'j1', reason: 'Gate reader has no power' }),
    problem({ id: 'b', job_id: 'j2', reason: 'Gate reader has no power', ...over })], now)
  expect(pair({})).toHaveLength(1)
  expect(pair({ job_id: 'j1' })).toEqual([])
  expect(pair({ guide_id: 'g1' })).toEqual([])
  expect(pair({ created_at: '2026-10-15T11:00:00Z' })).toEqual([])
  expect(pair({ kind: 'material' })).toEqual([])
})
it('labels a group: came up 4 times this month on 3 jobs — no guide yet', () =>
  expect(recurringLabel({ category: null, words: [], roadblockIds: [], jobs: 3, count: 4 })).toBe('came up 4 times this month on 3 jobs — no guide yet'))

it('publishing over a newer edit is refused with its own error until the lead says to publish anyway', async () => {
  const sent: unknown[] = []
  let error: { code: string; message: string } | null = { code: '55000', message: 'written against an older version' }
  const pdb = { rpc: async (_fn: string, args: unknown) => { sent.push(args); return { data: null, error } } } as unknown as SupabaseClient<Database>
  await expect(publishRevision(pdb, 'r1')).rejects.toBeInstanceOf(OlderBaseError)
  error = null
  await publishRevision(pdb, 'r1', true)
  expect(sent).toEqual([{ p_revision_id: 'r1', p_over_newer: false }, { p_revision_id: 'r1', p_over_newer: true }])
})

it('folders: Company first, Other (no folder) last, the rest A–Z; items keep their order', () => {
  const items = [{ id: 1, folder: 'unifi' }, { id: 2, folder: null }, { id: 3, folder: 'Company' }, { id: 4, folder: 'Aiphone intercoms' },
    { id: 5, folder: 'UniFi' }, { id: 6, folder: 'Verkada' }, { id: 7, folder: 'Aiphone intercoms' }]
  expect(groupByFolder(items).map((g) => [g.folder, g.items.map((i) => i.id)])).toEqual([
    ['Company', [3]], ['Aiphone intercoms', [4, 7]], ['unifi', [1]], ['UniFi', [5]], ['Verkada', [6]], ['Other', [2]]])
  expect(['Other', 'b', 'Company', 'A'].sort(compareFolders)).toEqual(['Company', 'A', 'b', 'Other'])
  expect(groupByFolder([])).toEqual([])
})
it('a folder name is trimmed, empty means none, at most 60 characters, no price', () => {
  expect(parseFolder('  UniFi ')).toEqual({ folder: 'UniFi' })
  expect(parseFolder('   ')).toEqual({ folder: null })
  expect(parseFolder('x'.repeat(60))).toEqual({ folder: 'x'.repeat(60) })
  expect(parseFolder('x'.repeat(61))).toBe('A folder name can be at most 60 characters.')
  expect(parseFolder('Kits $40')).toBe(PRICE_MESSAGE)
  expect(revisionChanges(parts(), parts({ folder: 'UniFi' }))).toEqual(['Folder'])
})
