'use client'

// Crew-safe: review requests. On a guide: the Under review banner (to everyone) and my own requests with their answers;
// for the leads: every open request with Updated / No change needed and a reply.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  closeReview, fetchGuideReviews, fetchOpenReviews, GUIDE_FILES_BUCKET, guideCardsKey, guideReviewsKey, openReviewsKey, reviewReasonLabel, reviewStatusLabel,
  type ReviewWithPhotos,
} from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const day = (at: string) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

function Photos({ r }: { r: ReviewWithPhotos }) {
  return r.photos.length > 0 && <ul className="flex flex-wrap gap-2">{r.photos.map((p) => <li key={p.id}><Thumb photo={p} bucket={GUIDE_FILES_BUCKET} /></li>)}</ul>
}

// A photo link works for 10 minutes; re-reading every 5 keeps the ones on screen good.
export const useGuideReviews = (guideId: string) =>
  useQuery({ queryKey: guideReviewsKey(guideId), queryFn: () => fetchGuideReviews(createClient(), guideId), refetchInterval: 5 * 60_000 })

export function UnderReview({ reviews }: { reviews: ReviewWithPhotos[] }) {
  const open = reviews.filter((r) => r.status === 'open')
  if (!open.length) return null
  return (
    <div role="note" className="mb-3 flex flex-col rounded-md border border-amber-300 bg-amber-50 px-3 py-2 dark:bg-amber-950">
      <p className="font-semibold">Under review</p>
      <ul>{open.map((r) => <li key={r.id} className="break-words">{reviewReasonLabel(r.reason)} · {day(r.created_at)}</li>)}</ul>
    </div>
  )
}

export function MyReviews({ reviews, me }: { reviews: ReviewWithPhotos[]; me: string }) {
  const mine = reviews.filter((r) => r.author_id === me)
  if (!mine.length) return null
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">My review requests</h2>
      <ul className="flex flex-col gap-3">
        {mine.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 break-words">
            <span>{reviewReasonLabel(r.reason)} · {day(r.created_at)}{r.body && `: ${r.body}`}</span>
            <Photos r={r} />
            <span className="text-muted-foreground">
              {r.status === 'open' ? 'Waiting for an answer' : `${r.closed_by_name}: ${r.reply} (${reviewStatusLabel[r.status]})`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function CloseReview({ review }: { review: ReviewWithPhotos & { title: string } }) {
  const uid = useId()
  const qc = useQueryClient()
  const [reply, setReply] = useState('')
  const close = useMutation({
    mutationFn: (status: 'updated' | 'no_change') => closeReview(createClient(), review.id, status, reply),
    onSuccess: (_r, status) => {
      toast.success(`${reviewStatusLabel[status]}: ${review.title}`)
      void qc.invalidateQueries({ queryKey: openReviewsKey })
      void qc.invalidateQueries({ queryKey: guideReviewsKey(review.guide_id) })
      void qc.invalidateQueries({ queryKey: guideCardsKey })
    },
  })
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${uid}reply`} className="font-medium">Reply</label>
      <Textarea id={`${uid}reply`} value={reply} onChange={(e) => setReply(e.target.value)} aria-describedby={`${uid}hint`} className="text-base md:text-base" />
      <p id={`${uid}hint`} className="text-muted-foreground">The requester sees this. Visible to the crew. No prices.</p>
      {close.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">{close.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => close.mutate(close.variables!)}>Retry</Button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 flex-1 px-4 text-base" disabled={close.isPending} onClick={() => close.mutate('updated')}>Updated</Button>
        <Button variant="outline" className="h-11 flex-1 px-4 text-base" disabled={close.isPending} onClick={() => close.mutate('no_change')}>No change needed</Button>
      </div>
    </div>
  )
}

export function OpenReviews() {
  const list = useQuery({ queryKey: openReviewsKey, queryFn: () => fetchOpenReviews(createClient()), refetchInterval: 15_000 })
  if (list.isError) return <LoadError phone what="the review requests" onRetry={() => list.refetch()} />
  if (!list.data) return <p className="text-muted-foreground">Loading…</p>
  if (!list.data.length) return <p className="text-muted-foreground">No review requests are open.</p>
  return (
    <ul className="flex flex-col">
      {list.data.map((r) => (
        <li key={r.id} className="flex flex-col gap-2 border-b py-3 break-words">
          <Link href={`/guides/${r.guide_id}`} className="flex min-h-11 items-center text-lg font-semibold underline-offset-4 hover:underline">{r.title || 'A guide'}</Link>
          <span>{reviewReasonLabel(r.reason)} · {r.author_name} · {day(r.created_at)}</span>
          {r.body && <span>{r.body}</span>}
          <Photos r={r} />
          <CloseReview review={r} />
        </li>
      ))}
    </ul>
  )
}
