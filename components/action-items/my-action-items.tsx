'use client'

// Crew-safe: my open meeting action items (or the person viewed as), on the office, supervisor and tech home screens,
// plus the team's ("ALV Operations") for the office and supervisors. Nothing shows when there are none.
// Never imports lib/meetings (office and supervisors only).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { dueLabel, fetchMyActionItems, linkMyActionItems, myActionItemsKey, myActionList, setActionItemDone, type ActionItem } from '@/lib/action-items'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'

type Props = {
  userId: string | undefined
  withTeam: boolean
  reportBase: '/meetings' | '/field/meetings' | null
  readOnly?: boolean   // viewing as someone: the ticks render, disabled
  showEmpty?: boolean  // the office dashboard card: stays put with a short line when nothing is open
  className?: string
}

export function MyActionItems({ userId, withTeam, reportBase, readOnly, showEmpty, className }: Props) {
  const queryClient = useQueryClient()
  const key = myActionItemsKey(userId ?? '')
  const load = useQuery({ queryKey: key, queryFn: () => fetchMyActionItems(createClient(), userId!), enabled: !!userId, staleTime: 30_000 })

  // Someone named in a report before they had a login: their items link to them the first time they open Home.
  const linked = useRef(false)
  useEffect(() => {
    if (readOnly || !userId || linked.current) return
    linked.current = true
    linkMyActionItems(createClient()).then((n) => { if (n > 0) void queryClient.invalidateQueries({ queryKey: key }) }, () => {})
  }, [readOnly, userId, queryClient, key])

  const tick = useMutation({
    mutationFn: (id: string) => setActionItemDone(createClient(), id, true),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData<ActionItem[]>(key)
      queryClient.setQueryData<ActionItem[]>(key, (rows) => rows?.map((r) => (r.id === id ? { ...r, status: 'done' } : r)))
      return { before }
    },
    onSuccess: (_d, id) => toast('Done', { duration: 5000, action: { label: 'Undo', onClick: () => void setActionItemDone(createClient(), id, false)
      .then(() => queryClient.invalidateQueries({ queryKey: key }), (e: Error) => toast.error(`Not saved: ${e.message}`)) } }),
    onError: (e, _id, ctx) => { queryClient.setQueryData(key, ctx?.before); toast.error(`Not saved: ${e.message}`) },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['action-items'] }),
  })

  const allLink = reportBase && (
    <Link href={`${reportBase}/items`} className="inline-flex min-h-11 items-center rounded px-1.5 text-navy underline-offset-2 hover:underline">All action items</Link>
  )
  const empty = (text: string) => showEmpty ? (
    <div className={className}><StudioCard title="My action items" actions={allLink}><p className="px-4 py-3 text-sm text-ink-muted">{text}</p></StudioCard></div>
  ) : null
  if (load.isError) return empty('Couldn’t load your action items.')
  if (!userId || !load.data) return empty('Loading…')
  const today = localToday()
  const { mine, team } = myActionList(load.data, userId, today, withTeam)
  if (!mine.length && !team.length) return empty('Nothing open. Items from meeting reports land here.')

  const row = (i: ActionItem) => {
    const due = dueLabel(i, today)
    const sub = [i.site, due?.text, i.priority === 'high' ? 'High' : null].filter((s): s is string => !!s)
    return (
      <li key={i.id} className="flex items-center">
        <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
          <input type="checkbox" className="size-5 accent-primary" checked={false} disabled={readOnly || tick.isPending}
            onChange={() => tick.mutate(i.id)} aria-label={`Done: ${i.title}`} />
        </label>
        {reportBase ? (
          <Link href={`${reportBase}/${i.report_id}`} className={`${CARD_ROW} min-h-11 min-w-0 flex-1 pl-0 hover:bg-sunken max-sm:text-base`}>
            <Body i={i} sub={sub} overdue={!!due?.overdue} />
            <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
          </Link>
        ) : (
          <div className={`${CARD_ROW} min-h-11 min-w-0 flex-1 pl-0 max-sm:text-base`}><Body i={i} sub={sub} overdue={!!due?.overdue} /></div>
        )}
      </li>
    )
  }

  return (
    <div className={className}>
      <StudioCard title="My action items" count={mine.length + team.length} actions={showEmpty ? allLink : undefined}>
        <ul className={CARD_ROWS}>{mine.map(row)}</ul>
        {team.length > 0 && (
          <>
            <h3 className="px-4 pt-3 pb-1 text-xs font-semibold tracking-wide text-ink-muted uppercase">Team</h3>
            <ul className={CARD_ROWS}>{team.map(row)}</ul>
          </>
        )}
      </StudioCard>
    </div>
  )
}

function Body({ i, sub, overdue }: { i: ActionItem; sub: string[]; overdue: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="font-semibold [overflow-wrap:anywhere]">{i.title}</span>
      {sub.length > 0 && (
        <span className="truncate text-sm text-ink-muted max-sm:text-base">
          {sub.map((s, n) => <span key={n} className={overdue && s === 'Overdue' ? 'font-semibold text-status-block-ink' : undefined}>{n ? ' · ' : ''}{s}</span>)}
        </span>
      )}
    </span>
  )
}
