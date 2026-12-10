'use client'

// Office and supervisors: every meeting report, newest first, and the Upload button.
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, FileText } from 'lucide-react'
import Link from 'next/link'
import { LoadError } from '@/components/load-error'
import { CARD_ROW, CARD_ROWS, EmptyState, StudioCard } from '@/components/ui/studio-page'
import { reportName } from '@/lib/action-items'
import { fetchReports, meetingReportsKey } from '@/lib/meetings'
import { createClient } from '@/lib/supabase/client'
import { Head, reportDay, Tabs, type Base } from './shared'
import { UploadReport } from './upload-report'

export function MeetingsPage({ base }: { base: Base }) {
  const load = useQuery({ queryKey: meetingReportsKey, queryFn: () => fetchReports(createClient()), staleTime: 30_000 })
  return (
    <div className="flex flex-col gap-4">
      <Head base={base} title="Meeting reports" eyebrow="After each meeting" actions={<UploadReport base={base} />} />
      <Tabs base={base} on="reports" />
      {load.isError ? <LoadError what="meeting reports" phone={base === '/field/meetings'} onRetry={() => load.refetch()} />
        : load.data && !load.data.length ? (
          <EmptyState icon={<FileText aria-hidden />}>No meeting reports yet. Upload the PDF and .actions.json from Teams.</EmptyState>
        ) : load.data && (
          <StudioCard title="Reports" count={load.data.length}>
            <ul className={CARD_ROWS}>
              {load.data.map((r) => (
                <li key={r.id}>
                  <Link href={`${base}/${r.id}`} className={`${CARD_ROW} min-h-11 hover:bg-sunken max-sm:text-base`}>
                    <FileText className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-semibold">{reportName(r.report) || r.file_base}</span>
                      <span className="truncate text-sm text-ink-muted max-sm:text-base">{reportDay(r.report_date)}{r.report_type ? ` · ${r.report_type}` : ''}</span>
                    </span>
                    <span className="shrink-0 text-sm text-ink-muted tabular-nums max-sm:text-base">{r.open} open / {r.total}</span>
                    <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </StudioCard>
        )}
    </div>
  )
}
