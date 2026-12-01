'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { CloseoutChecklist } from '@/components/closeout/closeout-checklist'
import { PunchItemForm } from '@/components/closeout/punch-item-form'
import { WalkthroughForm } from '@/components/closeout/walkthrough-form'
import { LoadError } from '@/components/load-error'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { closeoutKey, fetchCloseout, signOff, type CloseoutRowKind } from '@/lib/closeout'
import { createClient } from '@/lib/supabase/client'

// The supervisor's and the tech's closeout: the checklist, Sign test and aim and Get customer signature.
// `crew` (supervisor) adds the punch form; `mine` (tech) labels the punch row for their own items.
// No Not needed and no Complete job here: those are the office's. Crew-safe: no money.
export function CrewCloseout({ jobId, userId, crew, mine = false }: {
  jobId: string; userId: string; crew?: { id: string; full_name: string }[]; mine?: boolean
}) {
  const queryClient = useQueryClient()
  const key = closeoutKey(jobId)
  // A signature link works for 10 minutes; re-read every 5.
  const load = useQuery({ queryKey: key, queryFn: () => fetchCloseout(createClient(), jobId), refetchInterval: 5 * 60_000 })
  const [signing, setSigning] = useState<'test_aim' | 'walkthrough' | null>(null)
  const punchForm = useRef<HTMLDivElement>(null)
  const sign = useMutation({
    mutationFn: () => signOff(createClient(), { jobId, kind: 'test_aim' }),
    onSuccess: () => setSigning(null),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  })

  if (!load.data) return load.isError ? <LoadError phone what="the closeout" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
  const active = load.data.job.status === 'active'
  const canAct = (k: CloseoutRowKind) => k === 'test_aim' || k === 'walkthrough' || (k === 'punch' && !!crew)
  const act = (k: CloseoutRowKind) => {
    if (k === 'punch') punchForm.current?.querySelector('input')?.focus()
    else if (k !== 'as_builts') { sign.reset(); setSigning(k) }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 text-base">
      <CloseoutChecklist data={load.data} mine={mine} canAct={canAct} onAction={active ? act : undefined} />
      {crew && active && <div ref={punchForm}><PunchItemForm jobId={jobId} crew={crew} /></div>}

      <TechSheet open={signing === 'test_aim'} onOpenChange={(o) => !o && setSigning(null)} title="Sign test and aim"
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" className="h-11 px-4 text-base" onClick={() => setSigning(null)}>Not yet</Button>
            <Button className="h-11 px-4 text-base" disabled={sign.isPending} onClick={() => sign.mutate()}>
              {sign.isPending ? 'Signing…' : 'Sign test and aim'}
            </Button>
          </div>
        )}>
        <div className="flex flex-col gap-3">
          <p>I tested every camera and aimed it as agreed.</p>
          {sign.error && <p role="alert" className="break-words text-destructive">{sign.error.message}</p>}
        </div>
      </TechSheet>

      <TechSheet open={signing === 'walkthrough'} onOpenChange={(o) => !o && setSigning(null)} title="Get customer signature">
        <WalkthroughForm jobId={jobId} userId={userId}
          onSaved={() => { setSigning(null); void queryClient.invalidateQueries({ queryKey: key }) }} />
      </TechSheet>
    </div>
  )
}
