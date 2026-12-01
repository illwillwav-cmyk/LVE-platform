'use client'

import { CustomerPicker } from '@/components/customer-picker'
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
