'use client'

// Office and supervisors: one meeting report: its PDF and its items, grouped by who has each.
import { DeleteRecordButton } from '@/components/trash/delete-record-button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Upload } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button, buttonVariants } from '@/components/ui/button'
import { CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { reportName, type ActionItem } from '@/lib/action-items'
import { fetchReport, meetingReportKey, pdfUrl, uploadReportPdf } from '@/lib/meetings'
import { createClient } from '@/lib/supabase/client'
import { Head, ItemRow, reportDay, type Base } from './shared'

export function ReportPage({ base, id }: { base: Base; id: string }) {
  const queryClient = useQueryClient()
  const load = useQuery({ queryKey: meetingReportKey(id), queryFn: () => fetchReport(createClient(), id), staleTime: 30_000 })
  const path = load.data?.report.pdf_path
  const link = useQuery({ queryKey: [...meetingReportKey(id), 'pdf', path], queryFn: () => pdfUrl(createClient(), path!), enabled: !!path, staleTime: 5 * 60_000 })
  const input = useRef<HTMLInputElement>(null)
  const addPdf = useMutation({
    mutationFn: async (f: File) => {
      const want = `${load.data!.report.file_base}.pdf`
      if (f.name.toLowerCase() !== want.toLowerCase()) throw new Error(`that PDF isn't ${want}`)
      return uploadReportPdf(createClient(), id, f)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meetingReportKey(id) }),
    onError: (e: Error) => toast.error(`PDF not saved: ${e.message}`),
  })

  if (load.isError) return <LoadError what="this report" phone={base === '/field/meetings'} onRetry={() => load.refetch()} />
  if (!load.data) return load.isPending ? null : <p className="text-ink-muted">This report is gone.</p>
  const { report, items } = load.data

  // Grouped by first owner, in the order they first appear in the report.
  const groups = new Map<string, ActionItem[]>()
  for (const i of items) {
    const who = [...i.owners].sort((a, b) => a.position - b.position)[0]?.name || 'No owner'
    groups.set(who, [...(groups.get(who) ?? []), i])
  }
  const pdf = path ? (
    <a href={link.data} target="_blank" rel="noopener" aria-disabled={!link.data} className={buttonVariants({ variant: 'outline', className: 'max-lg:min-h-11 pointer-coarse:min-h-11' })}>
      <FileText className="mr-1.5 size-4" aria-hidden />Open PDF
    </a>
  ) : (
    <>
      <input ref={input} type="file" accept=".pdf,application/pdf" hidden aria-label="Report PDF"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) addPdf.mutate(f) }} />
      <Button variant="outline" className="max-lg:min-h-11 pointer-coarse:min-h-11" disabled={addPdf.isPending} onClick={() => input.current?.click()}>
        <Upload className="mr-1.5 size-4" aria-hidden />{addPdf.isPending ? 'Uploading…' : 'Add PDF'}
      </Button>
    </>
  )
  const open = items.filter((i) => i.status === 'open').length
  return (
    <div className="flex flex-col gap-4">
      <Head base={base} title={reportName(report.report) || report.file_base} eyebrow={`${reportDay(report.report_date)} · ${open} open / ${items.length}`}
        back={{ href: base, label: 'Meeting reports' }}
        actions={base === '/meetings' ? <>{pdf}<DeleteRecordButton kind="meeting_report" id={report.id} name={reportName(report.report) || report.file_base} /></> : pdf} />
      {[...groups].map(([who, rows]) => (
        <StudioCard key={who} title={who} count={rows.filter((r) => r.status === 'open').length}>
          <ul className={CARD_ROWS}>{rows.map((i) => <ItemRow key={i.id} item={i} showOwner={false} />)}</ul>
        </StudioCard>
      ))}
    </div>
  )
}
