'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createRfi, listRfiTemplates } from '@/app/(app)/rfis/actions'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { phoenixDay, phoenixToday } from '@/lib/az-clock'
import { formatDay } from '@/lib/closeout'
import { fetchRfiList, rfiListKey, rfiStatusLabel } from '@/lib/rfi-queries'
import { createClient } from '@/lib/supabase/client'

// On an estimate pass estimateId; on a job pass jobId and the job's estimate_id (its estimate's RFIs show read-only).
export function RfiList({ estimateId, jobId }: { estimateId?: string | null; jobId?: string }) {
  const router = useRouter()
  const load = useQuery({ queryKey: rfiListKey(estimateId, jobId), queryFn: () => fetchRfiList(createClient(), { estimateId, jobId }) })
  const create = useMutation({
    mutationFn: (templateId?: string) => createRfi({ ...(jobId ? { jobId } : { estimateId: estimateId! }), templateId }),
    onSuccess: (r) => (r.ok ? router.push(`/rfis/${r.id}`) : toast.error(r.message)),
    onError: () => toast.error('Couldn’t create the RFI'),
  })
  const templates = useQuery({ queryKey: ['rfi-templates'], queryFn: listRfiTemplates })
  const today = phoenixToday()

  return (
    <section className="flex flex-col gap-3" aria-label="RFIs">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold">RFIs</h2>
        <div className="ml-auto flex">
          <Button size="sm" className="rounded-r-none" disabled={create.isPending} onClick={() => create.mutate(undefined)}>New RFI</Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" className="rounded-l-none border-l border-l-primary-foreground/30 px-2" aria-label="New RFI from a template" disabled={create.isPending} />}>▾</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-48">
              {!templates.data ? <DropdownMenuItem disabled>{templates.isError ? 'Couldn’t load templates' : 'Loading…'}</DropdownMenuItem>
                : !templates.data.ok ? <DropdownMenuItem disabled>{templates.data.message}</DropdownMenuItem>
                : templates.data.templates.length === 0 ? <DropdownMenuItem disabled>No templates yet</DropdownMenuItem>
                : templates.data.templates.map((t) => <DropdownMenuItem key={t.id} onClick={() => create.mutate(t.id)}>{t.name}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {load.isError ? <LoadError what="the RFIs" onRetry={() => load.refetch()} />
        : !load.data ? <p className="text-sm text-muted-foreground">Loading…</p>
        : load.data.length === 0 ? <p className="text-sm text-muted-foreground">No RFIs yet.</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Number</th>
                  <th className="py-1 pr-3 font-medium">Subject</th>
                  <th className="py-1 pr-3 font-medium">Status</th>
                  <th className="py-1 pr-3 font-medium">Sent</th>
                  <th className="py-1 font-medium">Response needed by</th>
                </tr>
              </thead>
              <tbody>
                {load.data.map((r) => {
                  const overdue = !!r.response_needed_by && r.response_needed_by < today && r.status !== 'answered'
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        <Link className="underline" href={jobId && r.estimate_id ? `/rfis/${r.id}?readonly=1` : `/rfis/${r.id}`}>{r.number ?? 'Draft'}</Link>
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.subject || <span className="text-muted-foreground">No subject</span>}
                        {jobId && r.estimate_id && <Badge variant="outline" className="ml-2">From the estimate</Badge>}
                      </td>
                      <td className="py-1.5 pr-3">{rfiStatusLabel(r)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.sent_at ? formatDay(phoenixDay(new Date(r.sent_at))) : ''}</td>
                      <td className={`py-1.5 whitespace-nowrap ${overdue ? 'font-medium text-red-600' : ''}`}>
                        {r.response_needed_by ? formatDay(r.response_needed_by) : ''}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
    </section>
  )
}
