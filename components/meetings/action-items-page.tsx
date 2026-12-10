'use client'

// Office and supervisors: every action item from every meeting, with filters; Clover's (and anyone else's outside ALV)
// in "Waiting on" at the bottom.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { LoadError } from '@/components/load-error'
import { CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { isTeamItem, isWaitingOn, reportName } from '@/lib/action-items'
import { fetchAllItems, ITEMS_LIMIT, meetingItemsKey, type ItemWithReport } from '@/lib/meetings'
import { createClient } from '@/lib/supabase/client'
import { Head, ItemRow, reportDay, Tabs, type Base } from './shared'

const SELECT = 'h-9 min-w-0 rounded-md border border-line bg-surface px-2 text-sm max-lg:h-11 pointer-coarse:h-11 max-sm:text-base'
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b))

export function ActionItemsPage({ base }: { base: Base }) {
  const [person, setPerson] = useState('')
  const [site, setSite] = useState('')
  const [report, setReport] = useState('')
  const [state, setState] = useState<'open' | 'done' | 'all'>('open')
  const load = useQuery({ queryKey: meetingItemsKey(state), queryFn: () => fetchAllItems(createClient(), state), staleTime: 30_000 })

  const rows = load.data ?? []
  const people = uniq(rows.flatMap((i) => i.owners.filter((o) => o.email?.toLowerCase() !== 'ops@acme-lv.test').map((o) => o.name)))
  const shown = rows.filter((i) => (!person || (person === 'Team' ? isTeamItem(i) : i.owners.some((o) => o.name === person)))
    && (!site || i.site === site) && (!report || i.report_id === report))
  const ours = shown.filter((i) => !isWaitingOn(i))
  const theirs = shown.filter(isWaitingOn)
  const reports = [...new Map(rows.filter((i) => i.report).map((i) => [i.report_id, i.report!])).values()]
    .sort((a, b) => (b.report_date ?? '').localeCompare(a.report_date ?? ''))
  const reportLink = (i: ItemWithReport) => i.report && (
    <Link href={`${base}/${i.report_id}`} className="inline-flex min-h-11 items-center rounded px-1.5 text-navy underline-offset-2 hover:underline">
      {reportName(i.report.report)} · {reportDay(i.report.report_date)}
    </Link>
  )

  return (
    <div className="flex flex-col gap-4">
      <Head base={base} title="Action items" eyebrow="From every meeting" />
      <Tabs base={base} on="items" />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <select aria-label="Person" className={SELECT} value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Everyone</option><option value="Team">Team</option>
          {people.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select aria-label="Site" className={SELECT} value={site} onChange={(e) => setSite(e.target.value)}>
          <option value="">Every site</option>{uniq(rows.map((i) => i.site)).map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Report" className={SELECT} value={report} onChange={(e) => setReport(e.target.value)}>
          <option value="">Every report</option>
          {reports.map((r) => <option key={r.id} value={r.id}>{reportName(r.report)} · {reportDay(r.report_date)}</option>)}
        </select>
        <select aria-label="Open or done" className={SELECT} value={state} onChange={(e) => setState(e.target.value as typeof state)}>
          <option value="open">Open</option><option value="done">Done</option><option value="all">Open and done</option>
        </select>
      </div>
      {rows.length >= ITEMS_LIMIT && <p className="text-sm text-ink-muted max-sm:text-base">Showing the first {ITEMS_LIMIT.toLocaleString()}. Pick a report or site to narrow it.</p>}
      {load.isError ? <LoadError what="action items" phone={base === '/field/meetings'} onRetry={() => load.refetch()} /> : load.data && (
        <>
          <StudioCard title="ALV" count={ours.length}>
            {ours.length ? <ul className={CARD_ROWS}>{ours.map((i) => <ItemRow key={i.id} item={i} showOwner extra={reportLink(i)} />)}</ul>
              : <p className="px-4 py-3 text-ink-muted">Nothing here.</p>}
          </StudioCard>
          {theirs.length > 0 && (
            <StudioCard title="Waiting on Clover" count={theirs.length}>
              <ul className={CARD_ROWS}>{theirs.map((i) => <ItemRow key={i.id} item={i} showOwner extra={reportLink(i)} />)}</ul>
            </StudioCard>
          )}
        </>
      )}
    </div>
  )
}
