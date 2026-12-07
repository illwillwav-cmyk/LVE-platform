'use client'

// Crew-safe material pickup & site inventory status card.
// Imports only lib/purchasing (zero pricing, cost, or money imports).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, ChevronRight, MapPin, PackageCheck, Truck } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { confirmMaterialFulfillment, fetchJobPurchaseOrders, jobPosKey, poLogistics, poStatusMeta, type PoWithItems } from '@/lib/purchasing'
import { useReadOnly } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'

function fmtWhen(iso: string | null) {
  return iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
}

function CrewPoItem({ po, jobId }: { po: PoWithItems; jobId: string }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const meta = poStatusMeta(po.status)
  const logistics = poLogistics(po)
  const { readOnly } = useReadOnly()

  const confirm = useMutation({
    mutationFn: (action: 'picked_up' | 'on_site') => confirmMaterialFulfillment(createClient(), po.id, action),
    onSuccess: (_data, action) => {
      queryClient.invalidateQueries({ queryKey: jobPosKey(jobId) })
      toast.success(action === 'picked_up' ? `Marked ${po.vendor_name} picked up` : `Verified ${po.vendor_name} on site`)
    },
    onError: () => toast.error('Couldn’t update material status'),
  })

  const canPickup = po.status === 'ready_pickup' || po.status === 'received_shop'
  const canVerifyOnSite = po.status === 'pushed_site' || po.status === 'picked_up' || po.status === 'ready_pickup'

  return (
    <div className="flex flex-col gap-2 rounded-md border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="inline-flex min-h-9 items-center gap-1 text-left font-semibold" onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          <span>{po.vendor_name || 'Materials'}</span>
          {po.po_number && <span className="ml-1 font-mono text-base font-normal text-ink-muted">PO #{po.po_number}</span>}
        </button>
        <Badge variant="outline" className={meta.tone}>{meta.label}</Badge>
      </div>

      <div className="flex flex-col gap-1 text-base text-ink-muted">
        {logistics && (
          <div className="inline-flex items-start gap-1.5 text-foreground">
            {po.sent_how === 'pickup' ? <MapPin className="mt-1 h-4 w-4 shrink-0 text-ink-muted" /> : <Truck className="mt-1 h-4 w-4 shrink-0 text-ink-muted" />}
            <span className="break-words">{logistics}</span>
          </div>
        )}
        {po.staging_location && (
          <div className="inline-flex items-center gap-1.5 text-foreground">
            <MapPin className="h-4 w-4 shrink-0 text-ink-muted" />
            <span>
              {po.fulfillment_method === 'site_delivery' ? 'Site Drop: ' : 'Shop Staging: '}
              <strong>{po.staging_location}</strong>
            </span>
          </div>
        )}
        {/* a shipping summary already says when it's expected */}
        {po.expected_date && po.sent_how !== 'shipping' && !['picked_up', 'on_site', 'ready_pickup', 'received_shop'].includes(po.status) && (
          <div>Expected: {po.expected_date}</div>
        )}
        {po.notes && <div className="break-words">{po.notes}</div>}
        {po.picked_up_at && <div className="text-base">Picked up {fmtWhen(po.picked_up_at)}</div>}
        {po.verified_on_site_at && <div className="text-base text-green-800">Verified on site {fmtWhen(po.verified_on_site_at)}</div>}
      </div>

      {(canPickup || canVerifyOnSite) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {canPickup && (
            <Button
              type="button"
              className="min-h-11"
              disabled={confirm.isPending || readOnly}
              onClick={() => confirm.mutate('picked_up')}
            >
              <PackageCheck className="mr-1.5 h-4 w-4" />
              Picked Up at Shop
            </Button>
          )}
          {canVerifyOnSite && (
            <Button
              type="button"
              variant={canPickup ? 'outline' : 'default'}
              className="min-h-11"
              disabled={confirm.isPending || readOnly}
              onClick={() => confirm.mutate('on_site')}
            >
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              Verify On Site
            </Button>
          )}
        </div>
      )}

      {open && po.items.length > 0 && (
        <ul className="mt-1 flex flex-col divide-y border-t pt-2 text-base">
          {po.items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-2 py-1.5">
              <div className="min-w-0">
                <div className="break-words font-medium">{item.description}</div>
                {(item.manufacturer || item.part_number) && (
                  <div className="text-base text-ink-muted">
                    {[item.manufacturer, item.part_number].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              <div className="shrink-0 tabular-nums text-base text-ink-muted">
                {Number(item.quantity_ordered)} {item.unit}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MaterialPickupCard({ jobId }: { jobId: string }) {
  const { data: pos } = useQuery({
    queryKey: jobPosKey(jobId),
    queryFn: () => fetchJobPurchaseOrders(createClient(), jobId),
    refetchInterval: 15_000,
  })

  if (!pos || pos.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      {pos.map((po) => (
        <CrewPoItem key={po.id} po={po} jobId={jobId} />
      ))}
    </div>
  )
}
