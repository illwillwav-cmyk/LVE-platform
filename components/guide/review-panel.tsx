'use client'

// Crew-safe (no money import), though only the leads reach it: the guides waiting for approval, and one opened.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { FolderGroups } from '@/components/guide/folder-groups'
import { GuideView } from '@/components/guide/guide-view'
import { LoadError } from '@/components/load-error'
import { meQuery } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { decline, fetchDraft, fetchSubmissions, guideCardsKey, guideDraftKey, publishRevision, sendBack, submissionsKey, type Submission }
  from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

type Decision = 'publish' | 'send_back' | 'decline'
const big = 'h-11 px-4 text-base'
const day = (at: string) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

export function ReviewPanel({ submission: s, onDone }: { submission: Submission; onDone: () => void }) {
  const uid = useId()
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const draft = useQuery({ queryKey: guideDraftKey(s.revisionId), queryFn: () => fetchDraft(createClient(), s.revisionId) })
  const decide = useMutation({
    mutationFn: (d: Decision) => {
      const db = createClient()
      // the warning above is what the approver decided on; a newer edit published since is refused until it shows
      return d === 'publish' ? publishRevision(db, s.revisionId, s.olderBase) : d === 'send_back' ? sendBack(db, s.revisionId, note) : decline(db, s.revisionId, note)
    },
    onSuccess: (_r, d) => {
      toast.success(d === 'publish' ? `Published: ${s.title}` : d === 'send_back' ? `Sent back to ${s.authorName}` : `Declined: ${s.title}`)
      void qc.invalidateQueries({ queryKey: submissionsKey })
      void qc.invalidateQueries({ queryKey: guideCardsKey })
      onDone()
    },
    // refused as written against an older version: re-read, so the warning shows before Retry
    onError: () => void qc.invalidateQueries({ queryKey: submissionsKey }),
  })

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      {s.olderBase && s.live && (
        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 break-words dark:bg-amber-950">
          Written against an older version ({s.live.authorName}&rsquo;s edit was published on {day(s.live.publishedAt)})
        </p>
      )}
      <p className="break-words">{s.isNew ? 'A new guide' : `Changed: ${s.changes.join(', ') || 'nothing'}`}</p>
      {draft.isError ? <LoadError phone what="the guide" onRetry={() => draft.refetch()} />
        : draft.data === undefined ? <p className="text-muted-foreground">Loading…</p>
        : draft.data === null ? <p>This version has been withdrawn or decided.</p>
        : <GuideView guide={{ id: s.guideId, published_revision_id: null }} revision={draft.data} preview />}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}note`} className="font-medium">Note for {s.authorName}</label>
        <Textarea id={`${uid}note`} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${uid}hint`} className="text-base md:text-base" />
        <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew. Needed to send back or decline. No prices.</p>
      </div>
      {decide.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">{decide.error.message}</span>
          <Button type="button" variant="outline" className={big} onClick={() => decide.mutate(decide.variables!)}>Retry</Button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className={`${big} flex-1`} disabled={decide.isPending} onClick={() => decide.mutate('publish')}>Approve and publish</Button>
        <Button type="button" variant="outline" className={`${big} flex-1`} disabled={decide.isPending} onClick={() => decide.mutate('send_back')}>Send back</Button>
        <Button type="button" variant="outline" className={`${big} flex-1`} disabled={decide.isPending} onClick={() => decide.mutate('decline')}>Decline</Button>
      </div>
    </div>
  )
}

export function ReviewQueue() {
  const [open, setOpen] = useState<string | null>(null)
  const { data: me } = useQuery(meQuery)
  const list = useQuery({ queryKey: submissionsKey, queryFn: () => fetchSubmissions(createClient()), refetchInterval: 15_000 })
  if (list.isError) return <LoadError phone what="the guides waiting for approval" onRetry={() => list.refetch()} />
  if (!list.data) return <p className="text-muted-foreground">Loading…</p>
  if (list.data.length === 0) return <p className="text-muted-foreground">Nothing is waiting for approval.</p>
  return (
    <FolderGroups items={list.data} storageKey={me ? `lve.guide.review-folders.${me}` : null} label="Folders waiting for approval" openByDefault>
      {(items) => (
        <ul className="flex flex-col">
          {items.map((s) => (
            <li key={s.revisionId} className="flex flex-col gap-2 border-b py-2">
              <button type="button" aria-expanded={open === s.revisionId} onClick={() => setOpen(open === s.revisionId ? null : s.revisionId)}
                className="flex min-h-11 flex-col items-start rounded-md px-2 py-1 text-left hover:bg-muted">
                <span className="text-lg font-semibold break-words">{s.title}</span>
                <span className="text-muted-foreground">
                  {s.authorName} · {s.isNew ? 'new guide' : 'an edit'} · sent {day(s.submittedAt)}{s.olderBase ? ' · written against an older version' : ''}
                </span>
              </button>
              {open === s.revisionId && <ReviewPanel submission={s} onDone={() => setOpen(null)} />}
            </li>
          ))}
        </ul>
      )}
    </FolderGroups>
  )
}
