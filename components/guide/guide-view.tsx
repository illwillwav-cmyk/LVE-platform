// Crew-safe: one version of a guide, drawn for a phone. Text is drawn by <GuideText>, never as HTML.
import Link from 'next/link'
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

// preview: a version waiting for approval, drawn for its approver: no approver, no date, no older-version note, no history.
// tipsOnStep: how many tips are pinned to a step (by step_key), each count linking down to the tips.
export function GuideView({ guide, revision: r, preview = false, tipsOnStep }: {
  guide: Pick<GuideRow, 'id' | 'published_revision_id'>; revision: GuideDraft; preview?: boolean; tipsOnStep?: (stepKey: string) => number
}) {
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
                    {photos.length > 0 && <ul className="flex flex-wrap gap-2">{photos.map((p) => <li key={p.id}><Thumb photo={p} bucket={GUIDE_FILES_BUCKET} /></li>)}</ul>}
                    {tips > 0 && <a href="#tips" className="inline-flex min-h-11 items-center self-start underline">{tips} tip{tips === 1 ? '' : 's'} on this step</a>}
                  </div>
                </li>
              )
            })}
          </ol>
        </Section>
      )}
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
    </article>
  )
}
