import { FileQuestion, OctagonAlert, Package, PackageX } from 'lucide-react'
import Link from 'next/link'
import { StatusChip, STATUS_EDGE } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_ROW, CARD_ROWS, StudioCard, TOUCH } from '@/components/ui/studio-page'
import type { RequestWithPhotos } from '@/lib/material-requests'
import type { PinTone } from '@/lib/plans'
import type { RfiListRow } from '@/lib/rfi-queries'
import type { RoadblockWithPhotos } from '@/lib/roadblocks'

const CAP = 6
const WEEK_MS = 7 * 86_400_000
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { timeZone: iso.length === 10 ? 'UTC' : 'America/Phoenix', month: 'short', day: 'numeric' })

interface Item { key: string; tone: PinTone; icon: typeof Package; title: string; sub: string; pill: string; href: string; tab: string }

// What is waiting on someone: open problems, RFIs, material requests and material not on a PO.
export function OpenItems({ jobId, roadblocks, rfis, requests, unordered, now }: {
  jobId: string; roadblocks: RoadblockWithPhotos[]; rfis: RfiListRow[]; requests: RequestWithPhotos[]
  unordered: number; now: Date
}) {
  const tab = (t: string) => `/jobs/${jobId}?tab=${t}`
  // the estimate's RFIs open read-only from a job, as in the RFIs tab
  const rfiHref = (r: RfiListRow) => `/rfis/${r.id}${r.estimate_id ? '?readonly=1' : ''}`
  const items: Item[] = [
    ...roadblocks.filter((r) => r.kind === 'problem' && r.status === 'open').map((r): Item => ({
      key: r.id, tone: 'block', icon: OctagonAlert, title: r.reason, sub: ['Problem', r.author_name, r.task?.title].filter(Boolean).join(' · '),
      pill: 'Open', href: tab('roadblocks'), tab: 'Problems',
    })),
    ...rfis.filter((r) => r.status === 'sent' || (r.status === 'answered' && r.answered_at && now.getTime() - Date.parse(r.answered_at) < WEEK_MS)).map((r): Item => ({
      key: r.id, tone: r.status === 'sent' ? 'scheduled' : 'done', icon: FileQuestion, title: r.subject || r.number || 'RFI',
      sub: r.status === 'sent'
        ? [r.number, r.sent_at && `sent ${day(r.sent_at)}`, r.response_needed_by && `due ${day(r.response_needed_by)}`].filter(Boolean).join(' · ')
        : [r.number, 'answered'].filter(Boolean).join(' · '),
      pill: r.status === 'sent' ? 'Open' : 'Answered', href: rfiHref(r), tab: 'RFIs',
    })),
    ...requests.filter((r) => r.status === 'requested' || r.status === 'ordered').map((r): Item => ({
      key: r.id, tone: 'prog', icon: Package, title: `${r.quantity} ${r.unit} ${r.description}`.replace(/\s+/g, ' '), sub: `Request · ${r.author_name}`,
      pill: r.status === 'requested' ? 'Requested' : 'Ordered', href: tab('materials'), tab: 'Materials',
    })),
    ...(unordered > 0 ? [{
      key: 'unordered', tone: 'todo' as const, icon: PackageX, title: `${unordered} material line${unordered === 1 ? '' : 's'} not on a PO`, sub: 'Materials',
      pill: 'To order', href: tab('materials'), tab: 'Materials',
    }] : []),
  ]
  const shown = items.slice(0, CAP)
  const cut = items[CAP]
  return (
    <StudioCard title="Open items" count={items.length}>
      {items.length === 0 ? (
        <p className={`${CARD_BODY} text-sm text-ink-muted max-sm:text-base`}>Nothing open. Problems, RFIs and material requests show here.</p>
      ) : (
        <ul className={CARD_ROWS}>
          {shown.map((it) => (
            <li key={it.key}>
              <Link href={it.href} className={`${CARD_ROW} border-l-[3px] hover:bg-sunken/50 focus-visible:outline-2 focus-visible:outline-ring ${STATUS_EDGE[it.tone]} ${TOUCH}`}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sunken text-ink2"><it.icon aria-hidden className="size-4" /></span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="text-[13px] font-semibold break-words text-ink max-sm:text-base">{it.title}</b>
                  <small className="truncate text-xs text-ink-muted max-sm:text-base">{it.sub}</small>
                </span>
                <StatusChip tone={it.tone}>{it.pill}</StatusChip>
              </Link>
            </li>
          ))}
          {cut && (
            <li><Link href={cut.href} className={`${CARD_ROW} text-sm font-medium text-navy hover:bg-sunken/50 max-sm:text-base ${TOUCH}`}>Show all on {cut.tab}</Link></li>
          )}
        </ul>
      )}
    </StudioCard>
  )
}
