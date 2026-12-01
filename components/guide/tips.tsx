'use client'

// Crew-safe: Tips from the crew on a published guide. Each tip: who, when, its words, photos; Reply (one level);
// Edit / Delete for its author for 15 minutes; the leads Hide / Show it and send it to From the field.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { GuideText } from '@/components/guide/guide-text'
import { TipForm } from '@/components/guide/tip-form'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { canEditTip, deleteTip, editTip, fetchTips, GUIDE_FILES_BUCKET, guideTipsKey, hideTip, sendTipToGuide, type TipReply } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

const when = (at: string) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export const useGuideTips = (guideId: string) =>
  useQuery({ queryKey: guideTipsKey(guideId), queryFn: () => fetchTips(createClient(), guideId), refetchInterval: 15_000 })

// The clock, re-read every 30 s, so Edit and Delete go when the 15 minutes are up.
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

type Act = { type: 'edit'; body: string } | { type: 'delete' } | { type: 'hide'; hidden: boolean } | { type: 'promote' }

function TipBody({ tip, guideId, me, lead, now, stepLabel, children }: {
  tip: TipReply; guideId: string; me: string; lead: boolean; now: Date; stepLabel: string | null; children?: React.ReactNode
}) {
  const uid = useId()
  const qc = useQueryClient()
  const [editing, setEditing] = useState<string | null>(null)
  const act = useMutation({
    mutationFn: (a: Act) => {
      const db = createClient()
      return a.type === 'edit' ? editTip(db, tip.id, a.body) : a.type === 'delete' ? deleteTip(db, tip.id)
        : a.type === 'hide' ? hideTip(db, tip.id, a.hidden) : sendTipToGuide(db, tip.id)
    },
    onSuccess: (_r, a) => {
      if (a.type === 'edit') setEditing(null)
      void qc.invalidateQueries({ queryKey: guideTipsKey(guideId) })
    },
  })
  const mine = canEditTip(tip, me, now)
  const hidden = tip.hidden_at !== null
  return (
    <div className={`flex min-w-0 flex-col gap-2 break-words ${hidden ? 'opacity-60' : ''}`}>
      <p className="text-muted-foreground">
        {tip.author_name} · {when(tip.created_at)}{tip.edited_at && ' · edited'}{stepLabel && ` · On ${stepLabel.toLowerCase()}`}
      </p>
      {hidden && <p className="font-medium">Hidden by {tip.hidden_by_name}</p>}
      {editing === null ? <GuideText text={tip.body} /> : (
        <>
          <label htmlFor={`${uid}edit`} className="sr-only">Edit your tip</label>
          <Textarea id={`${uid}edit`} value={editing} onChange={(e) => setEditing(e.target.value)} className="text-base md:text-base" />
        </>
      )}
      {tip.photos.length > 0 && <ul className="flex flex-wrap gap-2">{tip.photos.map((p) => <li key={p.id}><Thumb photo={p} bucket={GUIDE_FILES_BUCKET} /></li>)}</ul>}
      {lead && tip.promoted_at && <p className="text-muted-foreground">Sent to From the field</p>}
      <div className="flex flex-wrap gap-2">
        {children}
        {editing !== null ? (
          <>
            <Button className="h-11 px-4 text-base" disabled={act.isPending} onClick={() => act.mutate({ type: 'edit', body: editing })}>Save</Button>
            <Button variant="outline" className="h-11 px-4 text-base" onClick={() => { setEditing(null); act.reset() }}>Cancel</Button>
          </>
        ) : mine && (
          <>
            <Button variant="outline" className="h-11 px-4 text-base" onClick={() => setEditing(tip.body)}>Edit</Button>
            <Button variant="outline" className="h-11 px-4 text-base" disabled={act.isPending} onClick={() => act.mutate({ type: 'delete' })}>Delete</Button>
          </>
        )}
        {lead && (
          <Button variant="outline" className="h-11 px-4 text-base" disabled={act.isPending} onClick={() => act.mutate({ type: 'hide', hidden: !hidden })}>
            {hidden ? 'Show' : 'Hide'}
          </Button>
        )}
        {lead && !tip.promoted_at && (
          <Button variant="outline" className="h-11 px-4 text-base" disabled={act.isPending} onClick={() => act.mutate({ type: 'promote' })}>Add to guide</Button>
        )}
      </div>
      {act.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not saved: {act.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => act.mutate(act.variables!)}>Retry</Button>
        </p>
      )}
    </div>
  )
}

// `steps`: the live version's step keys in order, to name a pin "Step 2" and offer "Pin to a step".
export function Tips({ guideId, me, lead, steps }: { guideId: string; me: string; lead: boolean; steps: string[] }) {
  const tips = useGuideTips(guideId)
  const now = useNow()
  const [replying, setReplying] = useState<string | null>(null)
  const stepLabel = (key: string | null) => {
    const i = key ? steps.indexOf(key) : -1
    return i < 0 ? null : `Step ${i + 1}`
  }
  return (
    <section id="tips" className="mt-6 flex scroll-mt-4 flex-col gap-3">
      <h2 className="text-lg font-semibold">Tips from the crew</h2>
      {tips.isError ? <LoadError phone what="the tips" onRetry={() => tips.refetch()} />
        : !tips.data ? <p className="text-muted-foreground">Loading…</p>
        : !tips.data.length ? <p className="text-muted-foreground">No tips yet.</p>
        : (
          <ul className="flex flex-col">
            {tips.data.map((t) => (
              <li key={t.id} className="flex flex-col gap-3 border-b py-3">
                <TipBody tip={t} guideId={guideId} me={me} lead={lead} now={now} stepLabel={stepLabel(t.step_key)}>
                  {replying !== t.id && <Button variant="outline" className="h-11 px-4 text-base" onClick={() => setReplying(t.id)}>Reply</Button>}
                </TipBody>
                {t.replies.length > 0 && (
                  <ul aria-label="Replies" className="flex flex-col gap-3 border-l-2 pl-3">
                    {t.replies.map((r) => (
                      <li key={r.id}><TipBody tip={r} guideId={guideId} me={me} lead={lead} now={now} stepLabel={null} /></li>
                    ))}
                  </ul>
                )}
                {replying === t.id && <div className="border-l-2 pl-3"><TipForm guideId={guideId} userId={me} parentId={t.id} onClose={() => setReplying(null)} /></div>}
              </li>
            ))}
          </ul>
        )}
      <TipForm guideId={guideId} userId={me} steps={steps} />
    </section>
  )
}
