'use client'

// Crew-safe: "I've read it" for the live version of a guide on one of my tasks.
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { markGuideRead, readState, type TaskGuide } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

export function ReadButton({ guide, onRead }: { guide: Pick<TaskGuide, 'guideId' | 'title' | 'liveRevisionId' | 'readRevisionId'>; onRead: () => void }) {
  const mark = useMutation({
    mutationFn: (revisionId: string) => markGuideRead(createClient(), guide.guideId, revisionId),
    onSuccess: onRead,
  })
  const state = readState(guide)
  if (!guide.liveRevisionId) return null
  // the tap shows at once; a newer version going live later asks again
  if (state === 'read' || (mark.isSuccess && mark.variables === guide.liveRevisionId)) return <span className="flex min-h-11 items-center">Read ✓</span>
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="h-11 px-4 text-base" disabled={mark.isPending}
        onClick={() => mark.mutate(guide.liveRevisionId!)}>{state === 'updated' ? 'Updated — read it again' : 'I\'ve read it'}</Button>
      {mark.isError && (
        <span role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not saved: {mark.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => mark.mutate(mark.variables!)}>Retry</Button>
        </span>
      )}
    </span>
  )
}
