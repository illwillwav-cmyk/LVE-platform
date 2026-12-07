import Link from 'next/link'
import { CARD_BODY, StudioCard, TOUCH } from '@/components/ui/studio-page'
import { whenText, type Activity } from '@/lib/job-overview'

// What happened on the job lately: problems, check-ins, RFIs, requests, POs, reports and notes.
export function RecentActivity({ items, now }: { items: Activity[]; now: Date }) {
  return (
    <StudioCard title="Recent activity">
      {items.length === 0 ? (
        <p className={`${CARD_BODY} text-sm text-ink-muted max-sm:text-base`}>No activity in the last 30 days.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line2">
          {items.map((a, i) => {
            const body = (
              <>
                <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${a.tone === 'block' ? 'bg-status-block-50 text-status-block-ink' : 'bg-navy-50 text-navy'}`}>
                  {a.who ? a.initials : '·'}
                </span>
                <span className="min-w-0 flex-1 text-[13px] break-words text-ink2 max-sm:text-base">
                  {a.parts.map((p, j) => (p.b ? <b key={j} className="font-semibold text-ink">{p.t}</b> : <span key={j}>{p.t}</span>))}
                  <small className="block text-xs text-ink-muted max-sm:text-base">{[whenText(a.at, now), a.sub].filter(Boolean).join(' · ')}</small>
                </span>
              </>
            )
            const row = `flex items-start gap-3 px-4 py-2.5 ${TOUCH}`
            return (
              <li key={`${a.at}${i}`}>
                {a.href ? <Link href={a.href} className={`${row} hover:bg-sunken/50 focus-visible:outline-2 focus-visible:outline-ring`}>{body}</Link> : <div className={row}>{body}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </StudioCard>
  )
}
