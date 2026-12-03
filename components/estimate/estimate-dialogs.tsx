'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CustomerPicker, customersQuery } from '@/components/customer-picker'
import { acceptanceText } from '@/components/estimate/accept-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { EstimateData } from '@/lib/estimate-data'

export function ReviseDialog({
  confirmRevise,
  pending,
  onCancel,
  onConfirm,
}: {
  confirmRevise: { fresh: EstimateData; linkOut: boolean } | null
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={confirmRevise !== null} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{confirmRevise?.fresh.estimate.status === 'accepted' ? 'Revise an accepted estimate?' : 'Revise this phase?'}</DialogTitle>
        </DialogHeader>
        {confirmRevise?.fresh.estimate.status === 'accepted' && (
          <p className="text-sm">
            This clears {acceptanceText(confirmRevise.fresh)} and returns the estimate to Draft. Version {confirmRevise.fresh.version.version_no} stays locked as it is.
          </p>
        )}
        {confirmRevise?.linkOut && (
          <p className="text-sm">
            This phase’s project has a proposal link out. Revising the phase withdraws that link (the customer sees it has been replaced) until you send a new one from the project.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button disabled={pending} onClick={onConfirm}>
            {confirmRevise?.fresh.estimate.status === 'accepted' ? 'Clear acceptance and revise' : 'Revise'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function TemplateNameDialog({
  templateName,
  pending,
  onChange,
  onClose,
  onSave,
}: {
  templateName: string | null
  pending: boolean
  onChange: (name: string) => void
  onClose: () => void
  onSave: (name: string) => void
}) {
  return (
    <Dialog open={templateName !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as template</DialogTitle>
        </DialogHeader>
        <Input aria-label="Template name" value={templateName ?? ''} onChange={(e) => onChange(e.target.value)} />
        <DialogFooter>
          <Button disabled={!templateName?.trim() || pending} onClick={() => onSave(templateName!.trim())}>
            Save template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CustomerDialog({
  open,
  customerId,
  propertyId,
  onOpenChange,
  onChange,
}: {
  open: boolean
  customerId: string | null
  propertyId: string | null
  onOpenChange: (open: boolean) => void
  onChange: (v: { customerId: string | null; propertyId: string | null }) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Customer and site</DialogTitle>
        </DialogHeader>
        <CustomerPicker value={{ customerId, propertyId }} onChange={onChange} />
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Create similar quote: the same lines for another customer and site. Starts empty; a site is required when the customer has one.
export function SimilarQuoteDialog({ title, pending, onClose, onCreate }: {
  title: string
  pending: boolean
  onClose: () => void
  onCreate: (v: { customerId: string; propertyId: string | null; title: string }) => void
}) {
  const [place, setPlace] = useState<{ customerId: string | null; propertyId: string | null }>({ customerId: null, propertyId: null })
  const [name, setName] = useState(title)
  const { data: customers } = useQuery(customersQuery)
  const hasSites = !!customers?.find((c) => c.id === place.customerId)?.properties.length
  const ready = !!place.customerId && (!hasSites || !!place.propertyId) && !!name.trim() && !pending
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create similar quote</DialogTitle>
        </DialogHeader>
        <p className="text-muted-foreground">
          Every line and section comes over, with today&apos;s catalogue costs (or this customer&apos;s special costs). Plans, marks and files don&apos;t.
        </p>
        <CustomerPicker value={place} onChange={(v) => setPlace({ customerId: v.customerId, propertyId: v.propertyId })} />
        {place.customerId && hasSites && !place.propertyId && <p className="text-sm text-muted-foreground">Choose a site.</p>}
        <label className="flex flex-col gap-1">
          Title
          <Input className="max-md:min-h-11!" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <DialogFooter>
          <Button variant="outline" className="max-md:min-h-11!" onClick={onClose}>Cancel</Button>
          <Button className="max-md:min-h-11!" disabled={!ready}
            onClick={() => onCreate({ customerId: place.customerId!, propertyId: place.propertyId, title: name.trim() })}>
            {pending ? 'Creating…' : 'Create quote'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
