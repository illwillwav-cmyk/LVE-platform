'use client'

// Crew-safe: writing one version of a guide, on a phone. Every field saves in the background as a GuideEdit, one at
// a time (the task views' optimistic pattern); a failed save puts the field back and says so with Retry.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { FileLink } from '@/components/guide/file-link'
import { StatusBanner } from '@/components/guide/status-banner'
import { StepEditor, TextBox, useGuideUpload } from '@/components/guide/step-editor'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { hasPrice, PRICE_MESSAGE } from '@/lib/guide-text'
import {
  applyGuideEdit, compareFolders, discardDraft, fetchDraft, fetchGuideCards, FOLDER_MAX, NO_FOLDER, parseFolder, GUIDE_CATEGORIES, guideCardsKey, guideDraftKey, keepUnsaved, moveStep, OlderBaseError, parseTags, publishRevision,
  saveGuideEdit, submitRevision, withdrawRevision, type GuideCategory, type GuideDraft, type GuideEdit,
} from '@/lib/guides'
import { optimisticMutationOptions, readOptimistic, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

type Draft = GuideDraft | null
type Move = 'submit' | 'publish' | 'publish_anyway' | 'withdraw' | 'discard'
const apply = (d: Draft, e: GuideEdit): Draft => d && applyGuideEdit(d, e)
const big = 'h-11 px-4 text-base'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Tags({ tags, onSave }: { tags: string[]; onSave: (tags: string[]) => void }) {
  const id = useId()
  const [problem, setProblem] = useState<string | null>(null)
  const value = tags.join(', ')
  const blur = (raw: string) => {
    const parsed = hasPrice(raw) ? PRICE_MESSAGE : parseTags(raw)
    setProblem(typeof parsed === 'string' ? parsed : null)
    if (typeof parsed !== 'string' && parsed.join(', ') !== value) onSave(parsed)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">Tags</label>
      <Input key={value} id={id} defaultValue={value} aria-describedby={`${id}hint`} onBlur={(e) => blur(e.currentTarget.value)}
        className="h-11 text-base md:text-base" />
      <p id={`${id}hint`} className="text-muted-foreground">Words, separated by commas. Up to 10. Visible to every tech. No prices.</p>
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </div>
  )
}

// The folders already in use (the live guides'), this version's own, and New folder… to type one.
function Folder({ folder, onSave }: { folder: string | null; onSave: (folder: string | null) => void }) {
  const id = useId()
  const cards = useQuery({ queryKey: guideCardsKey, queryFn: () => fetchGuideCards(createClient()) })
  const [typing, setTyping] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const names = [...new Set([...(cards.data ?? []).flatMap((c) => c.folder ?? []), ...(folder ? [folder] : [])])].sort(compareFolders)
  const NEW = '\u0000new'
  const save = (raw: string) => {
    const parsed = parseFolder(raw)
    setProblem(typeof parsed === 'string' ? parsed : null)
    if (typeof parsed === 'string') return
    setTyping(false)
    if (parsed.folder !== folder) onSave(parsed.folder)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">Folder</label>
      <select id={id} value={typing ? NEW : folder ?? ''} onChange={(e) => (e.target.value === NEW ? setTyping(true) : save(e.target.value))}
        aria-describedby={`${id}hint`} className="h-11 rounded-lg border bg-transparent px-3 text-base">
        <option value="">No folder (shows under {NO_FOLDER})</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        <option value={NEW}>New folder…</option>
      </select>
      {typing && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save(String(new FormData(e.currentTarget).get('folder') ?? '')) }}>
          <Input name="folder" aria-label="New folder name" maxLength={FOLDER_MAX} autoFocus className="h-11 min-w-0 flex-1 text-base md:text-base" />
          <Button type="submit" className={big}>Use folder</Button>
          <Button type="button" variant="outline" className={big} onClick={() => { setTyping(false); setProblem(null) }}>Cancel</Button>
        </form>
      )}
      <p id={`${id}hint`} className="text-muted-foreground">Where the guide is listed. Changing it goes for approval like any edit.</p>
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </div>
  )
}

export function GuideEditor({ revisionId, userId, lead }: { revisionId: string; userId: string; lead: boolean }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const queryKey = guideDraftKey(revisionId)
  const mutationKey = ['guide-edit', revisionId]
  const scope = JSON.stringify(mutationKey)   // the save queue every write of this screen joins
  // A photo's link works for 10 minutes; re-reading every 5 keeps the ones on screen good.
  const load = useQuery({ queryKey, queryFn: () => fetchDraft(createClient(), revisionId), refetchInterval: 5 * 60_000 })
  const draft = useOptimisticData<Draft, GuideEdit>(queryKey, mutationKey, apply)
  const options = optimisticMutationOptions<Draft, GuideEdit>({
    queryClient, queryKey, mutationKey, apply,
    mutationFn: (e) => saveGuideEdit(createClient(), revisionId, e),
    errorMessage: (_e, error) => `Not saved: ${error.message}`,
  })
  // Every failed edit is kept for Retry until a newer edit writes the same field (or Retry sends it again).
  const [failed, setFailed] = useState<{ edits: GuideEdit[]; message: string } | null>(null)
  const edit = useMutation({
    ...options,
    onMutate: (e) => setFailed((f) => {
      const edits = f ? keepUnsaved(f.edits, e) : []
      return edits.length ? { ...f!, edits } : null
    }),
    // The line beside the footer says it, with Retry; no toast as well. Edits made while this one waited its turn
    // already came through onMutate, so they are applied to it here.
    onError: (error, e) => {
      const pending = queryClient.getMutationCache().findAll({ mutationKey, status: 'pending' }).map((m) => m.state.variables as GuideEdit)
      const left = pending.slice(pending.indexOf(e) + 1).reduce((kept, n) => keepUnsaved(kept, n), [e])
      setFailed((f) => {
        const edits = [...(f?.edits ?? []), ...left]
        return edits.length ? { edits, message: error.message } : f
      })
    },
  })
  const [note, setNote] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const act = useMutation({
    scope: { id: scope },
    mutationFn: async (m: Move) => {
      const db = createClient()
      if (m === 'submit') return submitRevision(db, revisionId)
      if (m === 'publish' || m === 'publish_anyway') return publishRevision(db, revisionId, m === 'publish_anyway')
      if (m === 'withdraw') return withdrawRevision(db, revisionId)
      return discardDraft(db, revisionId)
    },
    onSuccess: (_r, m) => {
      if (m === 'discard') return router.replace('/guides/mine')
      if (m === 'publish' || m === 'publish_anyway') {
        void queryClient.invalidateQueries({ queryKey: guideCardsKey })
        return router.push(`/guides/${draft!.guide_id}`)
      }
      void queryClient.invalidateQueries({ queryKey })
    },
  })
  const attachments = useGuideUpload({ guideId: draft?.guide_id ?? '', revisionId, stepId: null, kind: 'attachment', scope })

  if (!draft) {
    if (load.isError) return <LoadError phone what="the guide" onRetry={() => load.refetch()} />
    if (draft === undefined) return <p className="text-muted-foreground">Loading…</p>
    return (
      <div className="flex flex-col gap-2">
        <p>This version is gone, or it is not yours to open.</p>
        <Link href="/guides/mine" className="flex min-h-11 items-center self-start underline">My drafts</Link>
      </div>
    )
  }

  const mine = draft.author_id === userId
  const editable = mine && (draft.status === 'draft' || draft.status === 'sent_back')
  const save = (e: GuideEdit) => edit.mutate(e)
  const patch = (p: Extract<GuideEdit, { type: 'revision.update' }>['patch']) => save({ type: 'revision.update', patch: p })
  // Built on what the screen shows at the tap, every unsaved edit included, so quick taps never undo each other.
  const now = () => readOptimistic<Draft, GuideEdit>(queryClient, queryKey, mutationKey, apply) ?? draft
  const addStep = () => save({ type: 'step.add', step: { id: crypto.randomUUID(), step_key: crypto.randomUUID(), revision_id: revisionId,
    sort_order: (now().steps.at(-1)?.sort_order ?? 0) + 1, body: '', created_at: new Date().toISOString() } })
  const send = (m: 'submit' | 'publish') => {
    if (!now().title.trim()) return setNote('Give the guide a title first.')
    setNote(null)
    act.mutate(m)
  }

  return (
    <div className="flex flex-col gap-6 text-base">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold break-words">{draft.title || 'New guide'}</h1>
        <StatusBanner revision={draft} />
      </div>
      {/* A version that is no longer editable is shown as it was sent, every control off. */}
      <fieldset disabled={!editable} className="flex min-w-0 flex-col gap-6">
        <Section title="About">
          <TextBox label="Title" value={draft.title} onSave={(title) => patch({ title })} />
          <div className="flex flex-col gap-1">
            <label htmlFor="guide-category" className="font-medium">Category</label>
            <select id="guide-category" value={draft.category} onChange={(e) => patch({ category: e.target.value as GuideCategory })}
              className="h-11 rounded-lg border bg-transparent px-3 text-base">
              {GUIDE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <Folder folder={draft.folder} onSave={(folder) => patch({ folder })} />
          <Tags tags={draft.tags} onSave={(tags) => patch({ tags })} />
          <TextBox label="Summary" value={draft.summary} onSave={(summary) => patch({ summary })} multiline />
          <TextBox label="Tools and materials" value={draft.tools} onSave={(tools) => patch({ tools })} multiline
            hint="One per line. Visible to every tech. No prices." />
        </Section>
        <Section title="Steps">
          <ol className="flex flex-col gap-3">
            {draft.steps.map((s, i) => (
              <StepEditor key={s.id} step={s} n={i + 1} last={i === draft.steps.length - 1} guideId={draft.guide_id} scope={scope} editable={editable}
                photos={draft.files.filter((f) => f.step_id === s.id)}
                onBody={(body) => save({ type: 'step.update', id: s.id, patch: { body } })}
                onMove={(delta) => moveStep(now().steps, s.id, delta).forEach(save)}
                onRemove={() => save({ type: 'step.delete', id: s.id })} />
            ))}
          </ol>
          {editable && <Button type="button" variant="outline" className={`${big} self-start`} onClick={addStep}>Add a step</Button>}
        </Section>
        <Section title="Done looks like">
          <TextBox label="Done looks like" value={draft.done_looks_like} onSave={(done_looks_like) => patch({ done_looks_like })} multiline
            hint="One per line. Visible to every tech. No prices." />
        </Section>
        <Section title="Attachments">
          {draft.files.some((f) => f.kind === 'attachment') && (
            <ul className="flex flex-col">
              {draft.files.filter((f) => f.kind === 'attachment').map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-x-2">
                  <div className="min-w-0 flex-1"><FileLink file={f} /></div>
                  {editable && <Button type="button" variant="ghost" className="h-11 px-3 text-base" aria-label={`Remove ${f.file_name}`} onClick={() => attachments.remove(f.id)}>Remove</Button>}
                </li>
              ))}
            </ul>
          )}
          {editable && (
            <label className="flex h-11 cursor-pointer items-center justify-center self-start rounded-lg border px-4 font-medium hover:bg-muted focus-within:ring-3 focus-within:ring-ring/50">
              Add a PDF or video
              <input type="file" accept="application/pdf,video/*" multiple className="sr-only" onChange={(e) => {
                attachments.add([...(e.target.files ?? [])])
                e.target.value = ''
              }} />
            </label>
          )}
          {attachments.uploading && <p className="text-muted-foreground">Uploading…</p>}
          {attachments.problems}
        </Section>
      </fieldset>

      {mine && (
        <footer className="sticky bottom-0 flex flex-col gap-2 border-t bg-background py-3">
          {failed && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <span className="min-w-0 break-words">
                {failed.edits.length > 1 ? `${failed.edits.length} changes not saved` : 'Not saved'}: {failed.message}
              </span>
              <Button type="button" variant="outline" className={big} onClick={() => failed.edits.forEach((e) => edit.mutate(e))}>Retry</Button>
            </p>
          )}
          {note && <p role="alert" className="text-destructive">{note}</p>}
          {act.isError && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <span className="min-w-0 break-words">{act.error.message}</span>
              {act.error instanceof OlderBaseError
                ? <Button type="button" variant="outline" className={big} onClick={() => act.mutate('publish_anyway')}>Publish anyway</Button>
                : <Button type="button" variant="outline" className={big} onClick={() => act.mutate(act.variables!)}>Retry</Button>}
            </p>
          )}
          {discarding ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>Discard this draft? Everything in it is lost.</span>
              <Button type="button" variant="destructive" className={big} disabled={act.isPending} onClick={() => act.mutate('discard')}>Yes, discard</Button>
              <Button type="button" variant="outline" className={big} onClick={() => setDiscarding(false)}>Keep it</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {editable && (lead
                ? <Button type="button" className={`${big} flex-1`} disabled={act.isPending} onClick={() => send('publish')}>Publish</Button>
                : <Button type="button" className={`${big} flex-1`} disabled={act.isPending} onClick={() => send('submit')}>Submit for approval</Button>)}
              {draft.status === 'submitted' && (
                <Button type="button" variant="outline" className={`${big} flex-1`} disabled={act.isPending} onClick={() => act.mutate('withdraw')}>Withdraw</Button>
              )}
              {editable && <Button type="button" variant="outline" className={`${big} flex-1`} onClick={() => setDiscarding(true)}>Discard draft</Button>}
            </div>
          )}
        </footer>
      )}
    </div>
  )
}
