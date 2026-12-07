import { createClient } from '@supabase/supabase-js'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import type { Database } from '@/lib/database.types'
import type { RfiAnswers, RfiImpact, RfiSnapshot } from '@/lib/rfi'
import { AnswerForm } from './answer-form'
import { MarkViewed } from './mark-viewed'

// The token in the URL is the only key: keep it out of search engines and other sites' Referer headers.
export const metadata: Metadata = { title: 'Request for Information', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' })
const IMPACT: Record<string, string> = { yes: 'Yes', no: 'No', tbd: 'To be determined' }
const impact = (v: RfiImpact) => (v ? IMPACT[v] : '')

// Public, no login. Reads only the stored snapshot (and answers) through get_rfi_by_token; this GET never records a view.
export default async function RfiPage({ params }: PageProps<'/r/[token]'>) {
  await connection() // rendered per request, so the response is no-store
  const { token } = await params
  // A publishable-key client with no session: the page reads as anon whoever opens it.
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('get_rfi_by_token', { p_token: token })
  if (error) throw error
  if (!data) notFound()
  const r = data as unknown as { snapshot: RfiSnapshot; status: string; answers: RfiAnswers | null; answered_name: string | null; answered_at: string | null }
  const s = r.snapshot
  const pairs: [string, string][] = [
    ['To', s.to], ['From', s.from], ['Project', s.project], ['Contact', s.contact], ['Site', s.site], ['ALV job no.', s.jobNo],
    ['Subject', s.subject], ['Response needed by', s.responseNeededBy ? longDate(s.responseNeededBy) : ''],
    ['Cost impact', impact(s.costImpact)], ['Schedule impact', impact(s.scheduleImpact)],
  ]
  const paragraphs = s.background.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  const bullets = s.responsibility.split('\n').map((x) => x.trim()).filter(Boolean)
  const answered = r.status === 'answered' ? { answers: r.answers ?? {}, name: r.answered_name ?? '', at: r.answered_at ?? '' } : null

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-2 bg-white p-0 pb-[env(safe-area-inset-bottom)] text-neutral-900 sm:gap-4 sm:p-4">
      <a className="self-end px-3 py-3 text-sm underline sm:px-0 sm:py-0" href={`/r/${token}/pdf`}>Download PDF</a>
      <article className="flex flex-col gap-6 p-3 sm:p-8" aria-label="Request for Information">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex min-w-0 flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
            <img src="/logo.png" alt="LVE" className="h-10 w-auto max-w-full self-start object-contain object-left sm:h-12" />
            <h1 className="text-xl font-semibold">Request for Information</h1>
            <div className="text-base break-words">{s.project}</div>
            {s.customerLine && <div className="text-sm break-words text-neutral-600">{s.customerLine}</div>}
          </div>
          <div className="text-sm tabular-nums sm:text-right">
            <div className="text-lg font-semibold">{s.number}</div>
            {s.issued && <div>Issued {longDate(s.issued)}</div>}
          </div>
        </header>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 border-y py-3 text-sm sm:grid-cols-2">
          {pairs.map(([k, v]) => (
            <div key={k} className="flex min-w-0 gap-3">
              <dt className="w-32 shrink-0 text-xs font-semibold text-neutral-500 uppercase">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>

        {paragraphs.length > 0 && (
          <section className="flex flex-col gap-2 text-base">
            <h2 className="text-sm font-semibold text-red-700 uppercase">Background</h2>
            {paragraphs.map((p, i) => <p key={i} className="break-words whitespace-pre-wrap">{p}</p>)}
          </section>
        )}
        {bullets.length > 0 && (
          <section className="flex flex-col gap-2 text-base">
            <h2 className="text-sm font-semibold text-red-700 uppercase">Division of responsibility</h2>
            <ul className="list-disc pl-6">{bullets.map((b, i) => <li key={i} className="break-words">{b}</li>)}</ul>
          </section>
        )}

        <AnswerForm token={token} snapshot={s} answered={answered} />
      </article>
      <MarkViewed token={token} />
    </main>
  )
}
