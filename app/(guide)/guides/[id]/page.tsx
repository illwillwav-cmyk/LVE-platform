'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, use, useState } from 'react'
import { FeedbackButtons } from '@/components/guide/feedback-buttons'
import { GuideLinks } from '@/components/guide/guide-links'
import { GuideView } from '@/components/guide/guide-view'
import { ReadButton } from '@/components/guide/read-button'
import { MyReviews, UnderReview, useGuideReviews } from '@/components/guide/review-list'
import { ReviewRequestForm } from '@/components/guide/review-request-form'
import { AddStepPhoto } from '@/components/guide/step-photos'
import { Tips, useGuideTips } from '@/components/guide/tips'
import { LoadError } from '@/components/load-error'
import { meQuery } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { fetchGuide, fetchMyGuideReads, myGuideReadsKey, readOf, startRevision, tipsOnStep, type GuideReviewReason } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

// Everyone may suggest an edit; with a working copy already, the same button opens it (start_guide_revision hands it back).
function SuggestEdit({ guideId }: { guideId: string }) {
  const router = useRouter()
  const { data: me } = useQuery(meQuery)
  const mine = useQuery({
    queryKey: ['guides', guideId, 'my-copy', me], enabled: !!me,
    queryFn: async () => {
      const { data, error } = await createClient().from('guide_revisions').select('id').eq('guide_id', guideId).eq('author_id', me!)
        .in('status', ['draft', 'submitted', 'sent_back']).limit(1)
      if (error) throw error
      return data.length > 0
    },
  })
  const start = useMutation({
    mutationFn: () => startRevision(createClient(), guideId),
    onSuccess: (revisionId) => router.push(`/guides/edit/${revisionId}`),
  })
  return (
    <div className="mt-6 flex flex-col gap-2">
      <Button className="h-11 self-start px-4 text-base" disabled={start.isPending} onClick={() => start.mutate()}>
        {mine.data ? 'Continue my edit' : 'Suggest an edit'}
      </Button>
      {start.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Could not start the edit: {start.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => start.mutate()}>Retry</Button>
        </p>
      )}
    </div>
  )
}

// Opened from one of my tasks (?task=…): "I've read it" for the live version.
function ReadIt({ guideId, liveRevisionId, me }: { guideId: string; liveRevisionId: string; me: string }) {
  const queryClient = useQueryClient()
  const reads = useQuery({ queryKey: myGuideReadsKey(guideId), queryFn: () => fetchMyGuideReads(createClient(), guideId, me) })
  if (!reads.data) return reads.isError ? <LoadError phone what="whether you have read it" onRetry={() => reads.refetch()} /> : null
  const readRevisionId = readOf(reads.data, guideId, liveRevisionId, me)?.revision_id ?? null
  return (
    <div className="mt-6">
      <ReadButton guide={{ guideId, title: '', liveRevisionId, readRevisionId }} onRead={() => {
        void queryClient.invalidateQueries({ queryKey: myGuideReadsKey(guideId) })
        void queryClient.invalidateQueries({ queryKey: ['my', 'job'] })   // the task card's read mark
      }} />
    </div>
  )
}

// On the live version: This helped / This was wrong, Request review, and my requests with their answers.
function Talk({ guideId, revisionId, me, lead }: { guideId: string; revisionId: string; me: string; lead: boolean }) {
  const reviews = useGuideReviews(guideId)
  const [form, setForm] = useState<GuideReviewReason | null>(null)
  return (
    <section className="mt-6 flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Was this guide right?</h2>
      <FeedbackButtons guideId={guideId} revisionId={revisionId} me={me} lead={lead} onWrong={() => setForm('step_wrong')} />
      {form === null && <Button variant="outline" className="h-11 self-start px-4 text-base" onClick={() => setForm('out_of_date')}>Request review</Button>}
      <ReviewRequestForm guideId={guideId} userId={me} open={form !== null} reason={form ?? undefined} onClose={() => setForm(null)} />
      {reviews.isError ? <LoadError phone what="the review requests" onRetry={() => reviews.refetch()} />
        : reviews.data && <MyReviews reviews={reviews.data} me={me} />}
    </section>
  )
}

function Guide({ id }: { id: string }) {
  const params = useSearchParams()
  const revision = params.get('revision') ?? undefined
  const fromTask = params.has('task')
  const { data: me } = useQuery(meQuery)
  // The leads link the guide to the catalogue; anyone else is never shown the section.
  const { data: role } = useQuery({ queryKey: ['me', 'role', me], enabled: !!me, staleTime: Infinity, queryFn: async () => {
    const { data, error } = await createClient().from('profiles').select('role').eq('id', me!).maybeSingle()
    if (error) throw error
    return data?.role ?? null
  } })
  const lead = role === 'office' || role === 'supervisor'
  // A link to a photo or attachment works for 10 minutes; re-reading every 5 (and on window focus) keeps the ones on screen good.
  const load = useQuery({ queryKey: ['guides', id, revision ?? 'live'], queryFn: () => fetchGuide(createClient(), id, revision), refetchInterval: 5 * 60_000 })
  const reviews = useGuideReviews(id)
  const tips = useGuideTips(id)
  if (load.data === undefined) {
    return load.isError ? <LoadError phone what="the guide" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
  }
  if (load.data === null) {
    return (
      <div className="flex flex-col gap-2">
        <p>This guide is not published yet.</p>
        <Link href="/guides" className="flex min-h-11 items-center self-start underline">Back to the field guide</Link>
      </div>
    )
  }
  const live = load.data.revision.id === load.data.guide.published_revision_id
  return (
    <>
      {reviews.data && <UnderReview reviews={reviews.data} />}
      <GuideView guide={load.data.guide} revision={load.data.revision}
        tipsOnStep={live && tips.data ? (key) => tipsOnStep(tips.data, key).length : undefined} me={me ?? undefined}
        stepExtra={me && live ? (key, no) => <AddStepPhoto guideId={id} stepKey={key} stepNo={no} /> : undefined} />
      {fromTask && me && live && (
        <ReadIt guideId={id} liveRevisionId={load.data.revision.id} me={me} />
      )}
      {me && live && <Talk guideId={id} revisionId={load.data.revision.id} me={me} lead={lead} />}
      {me && live && <Tips guideId={id} me={me} lead={lead} steps={load.data.revision.steps.map((s) => s.step_key)} />}
      <SuggestEdit guideId={id} />
      {lead && load.data.guide.published_revision_id && <GuideLinks guideId={id} />}
    </>
  )
}

export default function GuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}><Guide id={id} /></Suspense>
}
