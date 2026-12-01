'use client'
// Office only: the job's "Billed to date", typed when the office invoices in Jobber. WIP compares it with earned.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { fetchJobBilled, jobBilledKey, saveJobBilled } from '@/lib/job-costing'
import { formatCents, parseMoneyToCents } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'
import { localDay } from '@/lib/time'

const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function BilledToDate({ jobId }: { jobId: string }) {
  const queryClient = useQueryClient()
  const load = useQuery({ queryKey: jobBilledKey(jobId), queryFn: () => fetchJobBilled(createClient(), jobId), refetchInterval: 30_000 })
  const [form, setForm] = useState<{ amount: string; asOf: string } | null>(null)
  const billed = load.data?.get(jobId) ?? null
  const cents = form ? parseMoneyToCents(form.amount) : null
  const save = useMutation({
    mutationFn: () => saveJobBilled(createClient(), { job_id: jobId, billed_cents: cents!, as_of: form!.asOf }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['job-billed'] })
      setForm(null)
    },
    onError: () => toast.error('Couldn’t save billed to date'),
  })
  if (load.isError) return <LoadError what="billed to date" onRetry={() => load.refetch()} />
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Billed to date (from Jobber):</span>
      <span className="tabular-nums" data-testid="billed-to-date">
        {!load.data ? 'Loading…' : billed ? `${formatCents(billed.billed_cents)} as of ${dayFmt.format(new Date(billed.as_of))}` : 'Not entered'}
      </span>
      <Button size="sm" variant="outline" disabled={!load.data}
        onClick={() => setForm({ amount: billed ? (billed.billed_cents / 100).toFixed(2) : '', asOf: localDay(new Date().toISOString()) })}>
        Update billed
      </Button>
      {form && (
        <Dialog open onOpenChange={(o) => !o && setForm(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Update billed to date</DialogTitle></DialogHeader>
            <label className="flex flex-col gap-1 text-sm">
              Amount billed
              <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </label>
            {form.amount.trim() !== '' && (cents === null || cents < 0) && <p className="text-sm text-destructive">Type an amount like 1,250.00</p>}
            <label className="flex flex-col gap-1 text-sm">
              As of
              <Input type="date" value={form.asOf} onChange={(e) => setForm({ ...form, asOf: e.target.value })} />
            </label>
            <DialogFooter>
              <Button disabled={cents === null || cents < 0 || !form.asOf || save.isPending} onClick={() => save.mutate()}>Save billed</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
