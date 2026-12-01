'use client'

// Crew-safe (no money import), though only the leads reach it: From the field, and what turns a field item into a guide.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState } from 'react'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  copyPhotosToGuide, dismissQueueItem, fetchFieldQueue, fetchGuideCards, fieldQueueKey, GUIDE_CATEGORIES, GUIDE_FILES_BUCKET, guideCardsKey, loadFieldSources, markUseful,
  openQueueCountKey, prefillFrom, PRICE_LEFT_OUT, sourceId, startFromSource, type FieldSource, type FieldSourceKind, type GuideCategory, type PrefillPhoto, type StartProgress,
} from '@/lib/guides'
import { JOB_FILES_BUCKET } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'

const big = 'h-11 px-4 text-base'
const KINDS: FieldSourceKind[] = ['roadblock', 'note', 'report', 'comment', 'task_photo']
const KIND_LABEL: Record<FieldSourceKind, string> = { roadblock: 'Roadblock', note: 'Note', report: 'Team note', comment: 'Tip', task_photo: 'Task photos' }
const when = (at: string) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
export const startHref = (kind: FieldSourceKind, id: string, add = false) => `/guides/new?from=${kind}:${id}${add ? '&add=1' : ''}`

// Beside a resolved roadblock, a note or a report: Useful for the guide (into From the field) and Start a guide from this.
export function SourceActions({ kind, id, phone }: { kind: FieldSourceKind; id: string; phone?: boolean }) {
  const size = phone ? big : 'h-8 px-3 text-sm'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <UsefulButton kind={kind} id={id} size={size} />
      <Link href={startHref(kind, id)} className={`inline-flex items-center rounded-lg border font-medium hover:bg-muted ${size}`}>Start a guide from this</Link>
    </div>
  )
}

// Puts a source in From the field (a task's photos go in by one photo's id; the queue lists them under the task).
export function UsefulButton({ kind, id, size }: { kind: FieldSourceKind; id: string; size: string }) {
  const qc = useQueryClient()
  const useful = useMutation({
    mutationFn: () => markUseful(createClient(), { kind, id }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: fieldQueueKey }) },
  })
  return (
    <>
      {useful.isSuccess ? <span role="status" className="text-muted-foreground">In From the field</span> : (
        <Button type="button" variant="outline" className={size} disabled={useful.isPending} onClick={() => useful.mutate()}>Useful for the guide</Button>
      )}
      {useful.isError && <span role="alert" className="break-words text-destructive">{useful.error.message}</span>}
    </>
  )
}

// A search of the published guides by title; picks one.
export function GuidePicker({ label, onPick, disabled }: { label: string; onPick: (guideId: string) => void; disabled?: boolean }) {
  const uid = useId()
  const [q, setQ] = useState('')
  const cards = useQuery({ queryKey: guideCardsKey, queryFn: () => fetchGuideCards(createClient()) })
  const hits = (cards.data ?? []).filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.title.localeCompare(b.title)).slice(0, 8)
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${uid}q`} className="font-medium">{label}</label>
      <Input id={`${uid}q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guides" className="h-11 text-base md:text-base" />
      {cards.isError ? <LoadError phone what="the guides" onRetry={() => cards.refetch()} />
        : !cards.data ? <p className="text-muted-foreground">Loading…</p>
        : !hits.length ? <p className="text-muted-foreground">No published guide matches.</p> : (
          <ul aria-label="Guides" className="flex flex-col gap-1">
            {hits.map((c) => (
              <li key={c.guideId}>
                <Button type="button" variant="outline" className={`${big} w-full justify-start`} disabled={disabled} onClick={() => onPick(c.guideId)}>
                  <span className="truncate">{c.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

// The open queue items and the recurring problems.
export function FieldQueue() {
  const qc = useQueryClient()
  const load = useQuery({ queryKey: fieldQueueKey, queryFn: () => fetchFieldQueue(createClient()), refetchInterval: 15_000 })
  const dismiss = useMutation({
    mutationFn: (id: string) => dismissQueueItem(createClient(), id),
    onSettled: () => { void qc.invalidateQueries({ queryKey: fieldQueueKey }); void qc.invalidateQueries({ queryKey: openQueueCountKey }) },
  })
  if (load.isError) return <LoadError phone what="From the field" onRetry={() => load.refetch()} />
  if (!load.data) return <p className="text-muted-foreground">Loading…</p>
  const { items } = load.data
  return (
    <>
      {dismiss.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not dismissed: {dismiss.error.message}</span>
          <Button type="button" variant="outline" className={big} onClick={() => dismiss.mutate(dismiss.variables!)}>Retry</Button>
        </p>
      )}
      {!items.length ? <p className="text-muted-foreground">Nothing from the field is waiting.</p> : (
        <ul aria-label="From the field" className="flex flex-col">
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-2 border-b py-3 break-words">
              <p className="flex flex-wrap gap-x-3 text-muted-foreground">
                <span className="font-medium text-foreground">{KIND_LABEL[i.kind]}</span>
                {i.where && <span>{i.where}</span>}
                {i.who && <span>{i.who}</span>}
                <span>{when(i.createdAt)}</span>
              </p>
              <p className="whitespace-pre-wrap">{i.text}</p>
              <Photos photos={prefillFrom(i.source).photos} bucket={i.source.kind === 'comment' ? GUIDE_FILES_BUCKET : JOB_FILES_BUCKET} />
              <div className="flex flex-wrap gap-2">
                <Link href={startHref(i.source.kind, sourceId(i.source))} className={`inline-flex items-center rounded-lg bg-primary font-medium text-primary-foreground ${big}`}>
                  Start a guide from this
                </Link>
                <Link href={startHref(i.source.kind, sourceId(i.source), true)} className={`inline-flex items-center rounded-lg border font-medium hover:bg-muted ${big}`}>
                  Add to guide …
                </Link>
                <Button type="button" variant="outline" className={big} disabled={dismiss.isPending} onClick={() => dismiss.mutate(i.id)}>Dismiss</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Photos({ photos, bucket }: { photos: PrefillPhoto[]; bucket: string }) {
  if (!photos.length) return null
  return <ul className="flex flex-wrap gap-2">{photos.map((p) => <li key={p.id}><Thumb photo={p} bucket={bucket} /></li>)}</ul>
}

// /guides/new?from=<kind>:<id>: the prefill, the photos to use, then a new guide or an edit of a published one.
export function FromSource({ from, add }: { from: string; add: boolean }) {
  const uid = useId()
  const router = useRouter()
  const qc = useQueryClient()
  const [kind, id] = from.split(':') as [FieldSourceKind, string | undefined]
  const valid = KINDS.includes(kind) && !!id
  const load = useQuery({
    queryKey: ['guides', 'source', from], enabled: valid, staleTime: 5 * 60_000,
    queryFn: async () => (await loadFieldSources(createClient(), [{ kind, id: id! }])).get(from)?.source ?? null,
  })
  const [unticked, setUnticked] = useState<Set<string>>(new Set())
  const [category, setCategory] = useState<GuideCategory | null>(null)
  const [picking, setPicking] = useState(add)
  const [left, setLeft] = useState<{ revisionId: string; guideId: string; stepId: string; failed: PrefillPhoto[] } | null>(null)
  const done = (revisionId: string) => {
    void qc.invalidateQueries({ queryKey: fieldQueueKey })
    void qc.invalidateQueries({ queryKey: openQueueCountKey })
    router.replace(`/guides/edit/${revisionId}`)   // replace: Back from the editor does not start a second guide
  }
  // What a start already saved, per target: Retry (or tapping the same target again) resumes it instead of making a second guide.
  const progress = useRef(new Map<string, StartProgress>())
  const start = useMutation({
    mutationFn: (into: { guideId: string } | null) => {
      const s = load.data!
      const key = into?.guideId ?? 'new'
      const done = progress.current.get(key) ?? {}
      progress.current.set(key, done)
      return startFromSource(createClient(), s, into, prefillFrom(s).photos.filter((p) => !unticked.has(p.id)), category ?? defaultCategory(s), done)
    },
    onSuccess: (r) => (r.failed.length && r.stepId ? setLeft({ ...r, stepId: r.stepId }) : done(r.revisionId)),
  })
  const retry = useMutation({
    mutationFn: () => copyPhotosToGuide(createClient(), { ...left!, photos: left!.failed }),
    onSuccess: (failed) => (failed.length ? setLeft({ ...left!, failed }) : done(left!.revisionId)),
  })

  if (!valid) return <p>This link does not name anything from the field.</p>
  if (load.isError) return <LoadError phone what="what the field reported" onRetry={() => load.refetch()} />
  if (load.data === undefined) return <p className="text-muted-foreground">Loading…</p>
  if (load.data === null) return <p>This is no longer available.</p>
  const p = prefillFrom(load.data)
  const sourceBucket = load.data.kind === 'comment' ? GUIDE_FILES_BUCKET : JOB_FILES_BUCKET

  if (left) return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Guide started</h1>
      <p role="alert" className="text-destructive">{left.failed.length === 1 ? 'A photo' : `${left.failed.length} photos`} didn’t copy: {left.failed.map((f) => f.file_name).join(', ')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className={big} disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? 'Copying…' : 'Retry'}</Button>
        <Link href={`/guides/edit/${left.revisionId}`} replace className={`inline-flex items-center rounded-lg border font-medium hover:bg-muted ${big}`}>Open the editor</Link>
      </div>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Start a guide from this</h1>
      {p.priceCut && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 dark:bg-amber-950">{PRICE_LEFT_OUT}</p>}
      <dl className="flex flex-col gap-2 break-words">
        <dt className="font-medium">Title</dt><dd>{p.title || 'New guide'}</dd>
        {p.summary && <><dt className="font-medium">Summary</dt><dd className="whitespace-pre-wrap">{p.summary}</dd></>}
        {p.firstStep && <><dt className="font-medium">Step</dt><dd className="whitespace-pre-wrap">{p.firstStep}</dd></>}
      </dl>
      {p.photos.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">Use as step photos</legend>
          <ul className="flex flex-wrap gap-3">
            {p.photos.map((ph) => (
              <li key={ph.id} className="flex flex-col items-start gap-1">
                <Thumb photo={ph} bucket={sourceBucket} />
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="size-5" checked={!unticked.has(ph.id)} onChange={(e) => setUnticked((u) => {
                    const next = new Set(u)
                    if (e.target.checked) next.delete(ph.id); else next.add(ph.id)
                    return next
                  })} />
                  Use {ph.file_name}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <fieldset disabled={start.isPending} className="flex min-w-0 flex-col gap-3">
        <label htmlFor={`${uid}category`} className="font-medium">Category of a new guide</label>
        <select id={`${uid}category`} value={category ?? defaultCategory(load.data)} onChange={(e) => setCategory(e.target.value as GuideCategory)}
          className="h-11 rounded-lg border bg-transparent px-3 text-base">
          {GUIDE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <div className="flex flex-wrap gap-2">
          <Button type="button" className={big} onClick={() => start.mutate(null)}>{start.isPending && start.variables === null ? 'Starting…' : 'Start a new guide'}</Button>
          <Button type="button" variant="outline" className={big} aria-expanded={picking} onClick={() => setPicking((x) => !x)}>Add to guide …</Button>
        </div>
        {picking && <GuidePicker label="Add it to which guide?" disabled={start.isPending} onPick={(guideId) => start.mutate({ guideId })} />}
      </fieldset>
      {start.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not started: {start.error.message}</span>
          <Button type="button" variant="outline" className={big} onClick={() => start.mutate(start.variables!)}>Retry</Button>
        </p>
      )}
      <p className="text-muted-foreground">Visible to every tech once published. No prices.</p>
    </div>
  )
}

const defaultCategory = (s: FieldSource): GuideCategory => (s.kind === 'roadblock' && s.roadblock.category) || 'company'
