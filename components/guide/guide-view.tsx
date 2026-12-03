'use client'

// Crew-safe: one version of a guide, drawn for a phone. Text is drawn by <GuideText>, never as HTML.
import Link from 'next/link'
import { useSyncExternalStore, type ReactNode } from 'react'
import { Thumb } from '@/components/job/field-log'
import { categoryLabel } from '@/components/guide/guide-list'
import { FileLink } from '@/components/guide/file-link'
import { GuideHistory } from '@/components/guide/guide-history'
import { GuideText } from '@/components/guide/guide-text'
import { lines } from '@/lib/guide-text'
import { GUIDE_FILES_BUCKET, type GuideDraft, type GuideRow } from '@/lib/guides'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

// Quick (the steps' words only) or Full, remembered per person on this device. Read through useSyncExternalStore so
// the server render (Full) and the browser's first render agree (as the sidebar in components/nav.tsx).
const viewKey = (me: string) => `lve.guide.view.${me}`
const viewListeners = new Set<() => void>()
function readQuick(me: string): boolean {
  try { return window.localStorage.getItem(viewKey(me)) === 'quick' } catch { return false }
}
function writeQuick(me: string, quick: boolean) {
  try { window.localStorage.setItem(viewKey(me), quick ? 'quick' : 'full') } catch { /* private mode: this screen only */ }
  viewListeners.forEach((f) => f())
}
const subscribeView = (f: () => void) => { viewListeners.add(f); return () => { viewListeners.delete(f) } }

function ViewToggle({ quick, onChange }: { quick: boolean; onChange: (quick: boolean) => void }) {
  return (
    <div role="group" aria-label="How much to show" className="mt-3 flex self-start overflow-hidden rounded-lg border">
      {([['Quick', true], ['Full', false]] as const).map(([label, q]) => (
        <button key={label} type="button" aria-pressed={quick === q} onClick={() => onChange(q)}
          className={`h-11 px-4 text-base font-medium ${quick === q ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>{label}</button>
      ))}
    </div>
  )
}

// A step's pictures in order, each opening the full image, with its caption (source, "Illustration — not a real
// screenshot", or "Photo by <name>, <date>").
function StepPhotos({ photos }: { photos: GuideDraft['files'] }) {
  return (
    <ul className="flex flex-col gap-2">
      {photos.map((p) => (
        <li key={p.id}>
          <figure className="flex items-start gap-3">
            <Thumb photo={p} bucket={GUIDE_FILES_BUCKET} />
            {p.caption && <figcaption className="min-w-0 flex-1 text-sm break-words text-muted-foreground">{p.caption}</figcaption>}
          </figure>
        </li>
      ))}
    </ul>
  )
}

// preview: a version waiting for approval, drawn for its approver: no approver, no date, no older-version note, no history.
// tipsOnStep: how many tips are pinned to a step (by step_key), each count linking down to the tips.
// me: shows Quick / Full, remembered for this person. stepExtra: more under a step (Add photo on the live version).
export function GuideView({ guide, revision: r, preview = false, tipsOnStep, me, stepExtra }: {
  guide: Pick<GuideRow, 'id' | 'published_revision_id'>; revision: GuideDraft; preview?: boolean; tipsOnStep?: (stepKey: string) => number
  me?: string; stepExtra?: (stepKey: string, stepNo: number) => ReactNode
}) {
  const stored = useSyncExternalStore(subscribeView, () => (me ? readQuick(me) : false), () => false)
  const quick = !preview && !!me && stored
  const at = r.published_at ? new Date(r.published_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  const byline = preview ? `Written by ${r.author_name}`
    : [`Written by ${r.author_name}`, r.decided_by_name && `approved by ${r.decided_by_name}`, at].filter(Boolean).join(' · ')
  const tools = lines(r.tools)
  const done = lines(r.done_looks_like)
  const attachments = r.files.filter((f) => f.kind === 'attachment')
  return (
    <article className="flex flex-col">
      {!preview && r.id !== guide.published_revision_id && (
        <p role="note" className="mb-3 flex flex-wrap items-center gap-x-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-1 dark:bg-amber-950">
          An older version ·
          <Link href={`/guides/${guide.id}`} className="inline-flex min-h-11 items-center underline">see the current one</Link>
        </p>
      )}
      <h1 className="text-xl font-semibold break-words">{r.title}</h1>
      {!preview && me && <ViewToggle quick={quick} onChange={(q) => writeQuick(me, q)} />}
      {!quick && <>
      <p className="text-muted-foreground">{categoryLabel(r.category)}</p>
      {r.tags.length > 0 && (
        <p className="flex flex-wrap gap-x-3">
          {r.tags.map((t) => <Link key={t} href={`/guides?tag=${encodeURIComponent(t)}`} className="inline-flex min-h-11 items-center underline">#{t}</Link>)}
        </p>
      )}
      <p className="text-muted-foreground">{byline}</p>
      {r.summary && <div className="mt-3 break-words"><GuideText text={r.summary} /></div>}

      {tools.length > 0 && (
        <Section title="Tools and materials">
          <ul className="list-disc space-y-1 pl-6 break-words">{tools.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </Section>
      )}
      </>}
      {r.steps.length > 0 && (
        <Section title="Steps">
          <ol className="flex flex-col gap-4">
            {r.steps.map((s, i) => {
              const photos = r.files.filter((f) => f.step_id === s.id && f.kind === 'photo')
              const tips = tipsOnStep?.(s.step_key) ?? 0
              return (
                <li key={s.id} className="flex gap-3">
                  <span className="font-semibold tabular-nums">{i + 1}.</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2 break-words">
                    <GuideText text={s.body} />
                    {!quick && photos.length > 0 && <StepPhotos photos={photos} />}
                    {!quick && tips > 0 && <a href="#tips" className="inline-flex min-h-11 items-center self-start underline">{tips} tip{tips === 1 ? '' : 's'} on this step</a>}
                    {!quick && stepExtra?.(s.step_key, i + 1)}
                  </div>
                </li>
              )
            })}
          </ol>
        </Section>
      )}
      {!quick && <>
      {done.length > 0 && (
        <Section title="Done looks like">
          {/* The ticks are only on this screen: nothing is saved. */}
          <ul className="flex flex-col">
            {done.map((d, i) => (
              <li key={i}>
                <label className="flex min-h-11 items-center gap-3 break-words">
                  <input type="checkbox" className="size-5 shrink-0" />
                  {d}
                </label>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {attachments.length > 0 && (
        <Section title="Attachments">
          <ul className="flex flex-col">{attachments.map((f) => <li key={f.id}><FileLink file={f} /></li>)}</ul>
        </Section>
      )}
      {!preview && (
        <Section title="History">
          <GuideHistory guideId={guide.id} shownId={r.id} />
        </Section>
      )}
      </>}
    </article>
  )
}
