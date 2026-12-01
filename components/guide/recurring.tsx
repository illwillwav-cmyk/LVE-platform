'use client'

// Crew-safe (no money import), though only the leads reach it: problems that keep coming back with no guide yet.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { GuidePicker, startHref } from '@/components/guide/field-queue'
import { categoryLabel } from '@/components/guide/guide-list'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { fetchFieldQueue, fieldQueueKey, recurringLabel, type RecurringWithRows } from '@/lib/guides'
import { linkRoadblocksToGuide, roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

const big = 'h-11 px-4 text-base'
const day = (at: string) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

export function Recurring() {
  const load = useQuery({ queryKey: fieldQueueKey, queryFn: () => fetchFieldQueue(createClient()), refetchInterval: 15_000 })
  if (load.isError) return <LoadError phone what="the recurring problems" onRetry={() => load.refetch()} />
  if (!load.data) return <p className="text-muted-foreground">Loading…</p>
  if (!load.data.recurring.length) return <p className="text-muted-foreground">No problem has come up on several jobs this month without a guide.</p>
  return (
    <ul aria-label="Recurring problems" className="flex flex-col">
      {load.data.recurring.map((g) => <Group key={g.roadblockIds.join()} g={g} />)}
    </ul>
  )
}

function Group({ g }: { g: RecurringWithRows }) {
  const qc = useQueryClient()
  const [picking, setPicking] = useState(false)
  const link = useMutation({
    mutationFn: (guideId: string) => linkRoadblocksToGuide(createClient(), g.roadblockIds, guideId),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: fieldQueueKey }); void qc.invalidateQueries({ queryKey: roadblocksKey }) },
  })
  return (
    <li className="flex flex-col gap-2 border-b py-3 break-words">
      <p className="font-medium">{[g.category && categoryLabel(g.category), g.words.join(', ')].filter(Boolean).join(' · ') || 'Similar problems'}</p>
      <p>{recurringLabel(g)}</p>
      <ul className="flex flex-col gap-1 text-muted-foreground">
        {g.roadblocks.map((r) => <li key={r.id}>{r.where} · {day(r.created_at)}: {r.reason}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Link href={startHref('roadblock', g.roadblockIds[0])} className={`inline-flex items-center rounded-lg bg-primary font-medium text-primary-foreground ${big}`}>
          Start a guide from this
        </Link>
        <Button type="button" variant="outline" className={big} aria-expanded={picking} onClick={() => setPicking((x) => !x)}>Link to a guide</Button>
      </div>
      {picking && <GuidePicker label="Which guide covers it?" disabled={link.isPending} onPick={(guideId) => link.mutate(guideId)} />}
      {link.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not linked: {link.error.message}</span>
          <Button type="button" variant="outline" className={big} onClick={() => link.mutate(link.variables!)}>Retry</Button>
        </p>
      )}
    </li>
  )
}
