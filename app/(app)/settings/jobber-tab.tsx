'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { JobberStatus } from '@/app/api/jobber/status/route'
import { PHOENIX } from '@/lib/az-clock'
import { jobberDataAsOf } from '@/lib/jobber/freshness'
import { runJobsImport, type ImportPage, type ImportPhase, type ImportProgress } from '@/lib/jobber/import-loop'
import { invalidateCatalogue } from '@/lib/library'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { timeZone: PHOENIX }) : 'Never')

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`)
  return json
}

export function JobberTab() {
  const load = useQuery({
    queryKey: ['jobber-status'],
    queryFn: async (): Promise<JobberStatus> => {
      const res = await fetch('/api/jobber/status')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    },
  })
  const s = load.data
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const importItems = useMutation({
    mutationFn: () => post<{ imported: number; skippedExisting: number; missingCost: number }>('/api/jobber/import-items'),
    onSuccess: () => setConfirming(false),
    onError: (e) => toast.error(`Import failed, nothing was changed: ${e.message}`),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['jobber-status'] })
      invalidateCatalogue(queryClient)
    },
  })
  const sync = useMutation({
    mutationFn: () => post('/api/jobber/sync', { force: true }),
    // The error itself shows in red under "Last sync error".
    onError: () => toast.error('Customer sync failed, nothing was changed'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['jobber-status'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
  })
  const result = importItems.data
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [running, setRunning] = useState(false)
  const [jobsError, setJobsError] = useState<string | null>(null)
  const stop = useRef(false)
  useEffect(() => () => { stop.current = true }, [])
  const importJobs = async (restart: boolean, startPhase: ImportPhase = 'jobs') => {
    stop.current = false
    setRunning(true)
    setJobsError(null)
    try {
      await runJobsImport(
        (body) => post<ImportPage>('/api/jobber/import-jobs', body),
        setProgress,
        () => stop.current,
        restart,
        // Not forced: customers synced in the last 15 minutes are skipped, so a second try goes straight to the jobs.
        () => post<{ skipped?: boolean }>('/api/jobber/sync', { force: false }),
        undefined,
        (body) => post<ImportPage>('/api/jobber/import-details', body),
        startPhase,
      )
    } catch (e) {
      setJobsError(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setRunning(false)
      queryClient.invalidateQueries({ queryKey: ['jobber-status'] })
    }
  }
  if (load.isError && !s) return <LoadError what="the Jobber connection" onRetry={() => load.refetch()} />
  if (!s) return null
  const fresh = jobberDataAsOf(s)

  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm max-sm:text-base">
      <StudioCard title="Sync">
      <div className={`${CARD_BODY} flex flex-col gap-4`}>
      {s.fake && <Badge variant="secondary">Using sample data</Badge>}
      <p>
        {s.connected ? <>Connected to <strong>{s.accountName}</strong></> : 'Not connected'}
        {s.needsReauth && <span className="text-destructive"> — Jobber needs to be reconnected</span>}
      </p>
      {s.connected && (
        <p className={fresh.stale ? 'text-destructive' : 'text-ink-muted'}>
          {fresh.asOf ? `Jobber jobs and customers as of ${when(fresh.asOf)}` : 'Jobber jobs and customers not fully imported yet'}
          {' · '}Syncs on its own every 15 minutes from 6 am to 6 pm, and overnight.
          <span className="block text-ink-muted">
            Job details (time and costs) last fully read {when(fresh.detailsAsOf)}. They are read a few jobs at a time, so a full pass takes a few days.
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setConfirming(true)}>
          Import items from Jobber
        </Button>
        <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? 'Syncing…' : 'Sync customers now'}
        </Button>
        {(s.jobsCursorSaved || s.detailsCursorSaved) && (
          <Button variant="outline" disabled={running} onClick={() => importJobs(false, s.jobsCursorSaved ? 'jobs' : 'details')}>
            Continue import
          </Button>
        )}
        <Button variant="outline" disabled={running} onClick={() => importJobs(true, 'jobs')}>
          Import all Jobber jobs
        </Button>
        {running && (
          <Button variant="outline" onClick={() => (stop.current = true)}>
            Stop
          </Button>
        )}
      </div>
      {progress && (
        <p>
          {progress.phase === 'details'
            ? `Importing job details ${progress.n} of ${progress.m}`
            : `Imported ${progress.n} of ${progress.m}`}
          {progress.missing ? ` · ${progress.missing} ${progress.missing === 1 ? 'job' : 'jobs'} Jobber did not return (deleted or hidden there), left as they were` : ''}
        </p>
      )}
      {jobsError && <p className="text-destructive">{jobsError}</p>}
      {result && (
        <p>
          Imported {result.imported}, already had {result.skippedExisting},{' '}
          <Link className="underline" href="/library/items?filter=missingCost">
            {result.missingCost} have no cost in Jobber
          </Link>
        </p>
      )}
      {/* A full navigation on purpose: OAuth leaves the app for Jobber and comes back. */}
      <a href="/api/jobber/connect" className={buttonVariants({ className: 'w-fit' })}>
        {s.connected ? 'Reconnect Jobber' : 'Connect Jobber'}
      </a>
      </div>
      </StudioCard>
      <StudioCard title="Last sync">
      <dl className={`${CARD_BODY} grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5`}>
        <dt className="text-ink-muted">Items imported</dt>
        <dd>{when(s.itemsImportedAt)}</dd>
        <dt className="text-ink-muted">Customers synced</dt>
        <dd>{when(s.customersSyncedAt)}</dd>
        <dt className="text-ink-muted">Jobs imported</dt>
        <dd>{when(s.jobsSyncedAt)}</dd>
        <dt className="text-ink-muted">Job details imported</dt>
        <dd>{when(s.detailsSyncedAt)}</dd>
        {s.lastSyncError && (
          <>
            <dt className="text-ink-muted">Last sync error</dt>
            <dd className="text-destructive">{s.lastSyncError}</dd>
          </>
        )}
      </dl>
      </StudioCard>
      <Dialog open={confirming} onOpenChange={(o) => !importItems.isPending && setConfirming(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import items from Jobber</DialogTitle>
            <DialogDescription>
              Adds every Jobber product and service that is not already in your item list, at Jobber&apos;s cost (not its
              price). Safe to repeat: items already imported are never overwritten, so your edits are kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={importItems.isPending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button disabled={importItems.isPending} onClick={() => importItems.mutate()}>
              Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
