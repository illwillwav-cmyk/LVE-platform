'use client'

// Crew-safe: This helped / This was wrong on the live version. Tap again to take the vote back. The leads see the counts.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { feedbackCounts, fetchFeedback, guideFeedbackKey, setFeedback } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

export function FeedbackButtons({ guideId, revisionId, me, lead, onWrong }: {
  guideId: string; revisionId: string; me: string; lead: boolean; onWrong: () => void
}) {
  const qc = useQueryClient()
  const key = guideFeedbackKey(revisionId)
  const votes = useQuery({ queryKey: key, queryFn: () => fetchFeedback(createClient(), revisionId) })
  const vote = useMutation({
    mutationFn: (helpful: boolean | null) => setFeedback(createClient(), guideId, revisionId, helpful),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
  if (!votes.data) return votes.isError ? <LoadError phone what="the votes" onRetry={() => votes.refetch()} /> : null
  // the tap shows at once; a failed save goes back to what is saved
  const saved = votes.data.find((v) => v.user_id === me)?.helpful ?? null
  const mine = vote.isPending ? vote.variables : saved
  const tap = (helpful: boolean) => {
    vote.mutate(mine === helpful ? null : helpful)
    if (!helpful && mine !== false) onWrong()
  }
  const { helped, wrong } = feedbackCounts(votes.data)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button variant={mine === true ? 'default' : 'outline'} aria-pressed={mine === true} className="h-11 flex-1 px-4 text-base"
          disabled={vote.isPending} onClick={() => tap(true)}>This helped</Button>
        <Button variant={mine === false ? 'default' : 'outline'} aria-pressed={mine === false} className="h-11 flex-1 px-4 text-base"
          disabled={vote.isPending} onClick={() => tap(false)}>This was wrong</Button>
      </div>
      {lead && <p className="text-muted-foreground">Helped {helped} · Wrong {wrong}</p>}
      {vote.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not saved: {vote.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => vote.mutate(vote.variables!)}>Retry</Button>
        </p>
      )}
    </div>
  )
}
