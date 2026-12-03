'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker } from '@/components/customer-picker'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { phoenixToday } from '@/lib/az-clock'
import { profilesQuery } from '@/lib/job-common'
import {
  bookingProblem, fetchRequests, REQUEST_SOURCES, REQUEST_STATUSES, requestsKey, requestSite, requestStatusLabel,
  startEstimate, startWalk, whoCalled, type RequestListRow, type WalkBooking,
} from '@/lib/requests'
import { formatShortTime } from '@/lib/schedule'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

// Phone sizes: 44 px controls, 16 px text in fields.
const field = 'h-11 text-base sm:h-9 sm:text-sm'
const select = `${field} w-full rounded-md border bg-background px-2`

type Form = {
  customerId: string | null; propertyId: string | null; contact_name: string; contact_phone: string; contact_email: string
  site_address: string; what_for: string; source: string; notes: string; estimator_id: string; status: string
}
const blank: Form = { customerId: null, propertyId: null, contact_name: '', contact_phone: '', contact_email: '', site_address: '',
  what_for: '', source: 'call', notes: '', estimator_id: '', status: 'new' }
const formOf = (r: RequestListRow): Form => ({ customerId: r.customer_id, propertyId: r.property_id, contact_name: r.contact_name,
  contact_phone: r.contact_phone, contact_email: r.contact_email, site_address: r.site_address, what_for: r.what_for,
  source: r.source, notes: r.notes, estimator_id: r.estimator_id ?? '', status: r.status })

function RequestDialog({ request, onClose }: { request: RequestListRow | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { data: profiles } = useQuery(profilesQuery)
  const [f, setF] = useState<Form>(request ? formOf(request) : blank)
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }))
  const save = useMutation({
    mutationFn: async () => {
      const row = {
        customer_id: f.customerId, property_id: f.propertyId, contact_name: f.contact_name.trim(), contact_phone: f.contact_phone.trim(),
        contact_email: f.contact_email.trim(), site_address: f.propertyId ? '' : f.site_address.trim(), what_for: f.what_for.trim(),
        source: f.source, notes: f.notes, estimator_id: f.estimator_id || null, status: f.status,
      }
      const db = createClient()
      const { error } = request ? await db.from('customer_requests').update(row).eq('id', request.id) : await db.from('customer_requests').insert(row)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: requestsKey })
      toast.success(request ? 'Request saved' : 'Request added')
      onClose()
    },
    onError: () => toast.error('Couldn’t save the request'),
  })
  const hasWho = !!f.customerId || !!(f.contact_name.trim() || f.contact_phone.trim() || f.contact_email.trim())
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{request ? `Request R-${request.request_number}` : 'New request'}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label>Customer (if they are one already)</Label>
          <CustomerPicker value={{ customerId: f.customerId, propertyId: f.propertyId }}
            onChange={(v) => set({ customerId: v.customerId, propertyId: v.propertyId })} />
          {f.customerId && <Button variant="outline" size="sm" className="self-start" onClick={() => set({ customerId: null, propertyId: null })}>Clear customer</Button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5"><Label htmlFor="rq-name">Who called</Label>
            <Input id="rq-name" className={field} value={f.contact_name} onChange={(e) => set({ contact_name: e.target.value })} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="rq-phone">Phone</Label>
            <Input id="rq-phone" type="tel" inputMode="tel" className={field} value={f.contact_phone} onChange={(e) => set({ contact_phone: e.target.value })} /></div>
          <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="rq-email">Email</Label>
            <Input id="rq-email" type="email" inputMode="email" className={field} value={f.contact_email} onChange={(e) => set({ contact_email: e.target.value })} /></div>
          {!f.propertyId && (
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="rq-site">Site address</Label>
              <Input id="rq-site" className={field} value={f.site_address} onChange={(e) => set({ site_address: e.target.value })} /></div>
          )}
          <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="rq-what">What for</Label>
            <Input id="rq-what" className={field} value={f.what_for} onChange={(e) => set({ what_for: e.target.value })} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="rq-source">Source</Label>
            <select id="rq-source" className={select} value={f.source} onChange={(e) => set({ source: e.target.value })}>
              {REQUEST_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="rq-estimator">Estimator</Label>
            <select id="rq-estimator" className={select} value={f.estimator_id} onChange={(e) => set({ estimator_id: e.target.value })}>
              <option value="">Not assigned</option>
              {(profiles ?? []).filter((p) => p.role === 'office' || p.role === 'supervisor').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select></div>
          {request && (
            <div className="flex flex-col gap-1.5"><Label htmlFor="rq-status">Status</Label>
              <select id="rq-status" className={select} value={f.status} onChange={(e) => set({ status: e.target.value })}>
                {REQUEST_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select></div>
          )}
          <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="rq-notes">Notes</Label>
            <Textarea id="rq-notes" rows={4} className="text-base sm:text-sm" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
        </div>
        <DialogFooter>
          {!hasWho && <p className="text-sm text-muted-foreground">Pick a customer, or enter who called.</p>}
          <Button className="h-11 sm:h-9" disabled={!hasWho || save.isPending} onClick={() => save.mutate()}>{request ? 'Save' : 'Add request'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Start walk: book it on the schedule now (day, time, estimator or supervisor), or leave the booking for later.
function StartWalkDialog({ request, onClose }: { request: RequestListRow; onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: profiles } = useQuery(profilesQuery)
  const [book, setBook] = useState<WalkBooking>({ day: phoenixToday(), start: '09:00', end: '10:00', assigneeId: request.estimator_id })
  const [booked, setBooked] = useState(true)
  const problem = booked ? bookingProblem(book) : null
  const start = useMutation({
    mutationFn: () => startWalk(createClient(), request, booked ? book : null),
    onSuccess: (walkId) => {
      for (const k of [requestsKey, ['job-walks'], ['schedules']]) queryClient.invalidateQueries({ queryKey: k })
      toast.success(booked ? 'Walk booked on the schedule' : 'Walk started')
      router.push(`/walks/${walkId}`)
    },
    onError: () => toast.error('Couldn’t start the walk'),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Start walk</DialogTitle></DialogHeader>
        <p className="break-words">{whoCalled(request)}{requestSite(request) ? ` · ${requestSite(request)}` : ''}</p>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-4" checked={booked} onChange={(e) => setBooked(e.target.checked)} />
          Book it on the schedule
        </label>
        {booked && (
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex flex-col gap-1.5"><Label htmlFor="wk-day">Day</Label>
              <Input id="wk-day" type="date" className={field} value={book.day} onChange={(e) => setBook((b) => ({ ...b, day: e.target.value }))} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="wk-start">Start</Label>
              <Input id="wk-start" type="time" className={field} value={book.start} onChange={(e) => setBook((b) => ({ ...b, start: e.target.value }))} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="wk-end">End</Label>
              <Input id="wk-end" type="time" className={field} value={book.end} onChange={(e) => setBook((b) => ({ ...b, end: e.target.value }))} /></div>
            <div className="col-span-2 flex flex-col gap-1.5"><Label htmlFor="wk-who">Who walks it</Label>
              <select id="wk-who" className={select} value={book.assigneeId ?? ''} onChange={(e) => setBook((b) => ({ ...b, assigneeId: e.target.value || null }))}>
                <option value="">Not assigned</option>
                {(profiles ?? []).filter((p) => p.role === 'office' || p.role === 'supervisor').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select></div>
          </div>
        )}
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
        <DialogFooter>
          <Button className="h-11 sm:h-9" disabled={!!problem || start.isPending} onClick={() => start.mutate()}>{booked ? 'Book walk' : 'Start walk'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function RequestsPage({ openId }: { openId?: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const load = useQuery({ queryKey: requestsKey, queryFn: () => fetchRequests(createClient()) })
  const [editing, setEditing] = useState<RequestListRow | 'new' | null>(null)
  const [walking, setWalking] = useState<RequestListRow | null>(null)
  const [q, setQ] = useState('')
  const [showClosed, setShowClosed] = useState(false)
  const [opened, setOpened] = useState(false)
  // ?open=<id> (from Home, quick search or an estimate) opens that request once it has loaded
  if (openId && !opened && load.data) {
    setOpened(true)
    const r = load.data.find((x) => x.id === openId)
    if (r) setEditing(r)
  }
  const estimate = useMutation({
    mutationFn: (r: RequestListRow) => startEstimate(createClient(), r),
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: requestsKey })
      router.push(`/estimates/${id}`)
    },
    onError: (e) => toast.error(e instanceof Error && e.message ? e.message : 'Couldn’t start the estimate'),
  })

  if (load.isError && !load.data) return <LoadError what="requests" onRetry={() => load.refetch()} />
  const rows = (load.data ?? []).filter((r) => (showClosed || (r.status !== 'won' && r.status !== 'lost'))
    && matchesAll([`R-${r.request_number}`, whoCalled(r), requestSite(r), r.what_for, r.contact_phone, r.contact_email, r.notes], q))

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Requests</h1>
        <Button className="h-11 sm:h-9" onClick={() => setEditing('new')}><Plus className="mr-1 size-4" aria-hidden />New request</Button>
      </header>
      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label="Search requests" placeholder="Search requests" className={`${field} max-w-sm`} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show won and lost
        </label>
      </div>
      {load.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open requests. Add one when a customer calls.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Requests">
          {rows.map((r) => {
            const estimateId = r.estimate?.id ?? r.walk?.converted_estimate_id ?? null
            return (
              <li key={r.id} className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(r)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">R-{r.request_number}</span>
                    <span className="font-medium break-words">{whoCalled(r)}</span>
                    <Badge variant={r.status === 'new' ? 'default' : 'secondary'}>{requestStatusLabel(r.status)}</Badge>
                  </div>
                  <div className="text-sm break-words">{r.what_for || 'No description'}</div>
                  <div className="text-sm text-muted-foreground break-words">
                    {[requestSite(r), r.estimator?.full_name,
                      r.walk?.visit_starts_at ? `walk ${new Date(r.walk.visit_starts_at).toLocaleDateString([], { timeZone: 'America/Phoenix', month: 'short', day: 'numeric' })} ${formatShortTime(r.walk.visit_starts_at)}` : '']
                      .filter(Boolean).join(' · ')}
                  </div>
                </button>
                <div className="flex flex-wrap gap-2">
                  {r.walk ? (
                    <Button variant="outline" className="h-11 sm:h-9" nativeButton={false} render={<Link href={`/walks/${r.walk.id}`} />}>Open walk</Button>
                  ) : !estimateId && (
                    <Button variant="outline" className="h-11 sm:h-9" onClick={() => setWalking(r)}>Start walk</Button>
                  )}
                  {estimateId ? (
                    <Button variant="outline" className="h-11 sm:h-9" nativeButton={false} render={<Link href={`/estimates/${estimateId}`} />}>Open estimate</Button>
                  ) : (
                    <Button className="h-11 sm:h-9" disabled={estimate.isPending} onClick={() => estimate.mutate(r)}>Start estimate</Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && <RequestDialog request={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {walking && <StartWalkDialog request={walking} onClose={() => setWalking(null)} />}
    </div>
  )
}
