'use client'

// PO sent: the office issued this PO from QuickBooks. Records the QuickBooks PO #, the date sent and how it's coming.
import { useMutation } from '@tanstack/react-query'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { markPoSent, type PoRow } from '@/lib/purchasing'
import { createClient } from '@/lib/supabase/client'
import { cn } from 'cn'

// A row of toggle buttons (one pressed), 44 px tall at every width (the techs' Surface Pros are touch at desktop width).
// Plain buttons with aria-pressed, not radios: a radio group promises arrow keys, and arrowing through Status would save each step.
export function Radios<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T | null; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-0.5 sm:flex sm:flex-wrap">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} disabled={disabled} onClick={() => onChange(o.id)}
          className="min-h-11! flex-1 rounded-md px-3 text-sm font-semibold whitespace-nowrap text-ink-muted disabled:opacity-60 aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-card">
          {o.label}
        </button>
      ))}
    </div>
  )
}

const FIELD = 'flex flex-col gap-1 text-xs font-medium text-muted-foreground'
const INPUT = 'min-h-11! text-base text-foreground sm:text-sm'
const today = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD, local
// An instant as the local "YYYY-MM-DDTHH:mm" a datetime-local input takes.
const localInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function PoSentForm({ po, onSaved, onCancel }: { po: PoRow; onSaved: () => void; onCancel?: () => void }) {
  const [poNumber, setPoNumber] = useState(po.po_number)
  const [sentOn, setSentOn] = useState(po.sent_on ?? today())
  const [how, setHow] = useState<'shipping' | 'pickup'>((po.sent_how as 'shipping' | 'pickup' | null) ?? (po.fulfillment_method === 'pickup' ? 'pickup' : 'shipping'))
  const [carrier, setCarrier] = useState(po.carrier)
  const [tracking, setTracking] = useState(po.tracking_number)
  const [expected, setExpected] = useState(po.expected_date ?? '')
  const [pickupLocation, setPickupLocation] = useState(po.pickup_location)
  const [ready, setReady] = useState(localInput(po.pickup_ready_at))
  const [pickupRef, setPickupRef] = useState(po.pickup_ref)
  const [notes, setNotes] = useState(po.notes)
  const blank = poNumber.trim() === ''
  const [touched, setTouched] = useState(false)   // no error before they've had a chance to type

  const save = useMutation({
    mutationFn: () => markPoSent(createClient(), po.id, {
      poNumber: poNumber.trim(), sentOn: sentOn || today(), how, carrier, tracking, expected: how === 'shipping' ? expected || null : null, pickupLocation,
      // datetime-local is local time: sent as an instant, never a bare string Postgres would read as UTC
      pickupReadyAt: ready ? new Date(ready).toISOString() : null, pickupRef, notes,
    }),
    onSuccess: (row) => {
      toast.success(`PO ${row.po_number} sent`)
      onSaved()
    },
    onError: (e) => toast.error(e instanceof Error && e.message.startsWith('Read only') ? e.message : 'Couldn’t save PO sent'),
  })

  const text = (label: string, value: string, set: (v: string) => void, extra: ComponentProps<'input'> = {}) => (
    <label className={FIELD}>
      {label}
      <Input className={INPUT} value={value} onChange={(e) => set(e.target.value)} {...extra} />
    </label>
  )

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!blank) save.mutate() }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={FIELD}>
          QuickBooks PO #
          <Input className={cn(INPUT, 'font-mono')} value={poNumber} aria-invalid={(blank && touched) || undefined} required
            aria-describedby={blank && touched ? 'po-number-error' : undefined}
            onBlur={() => setTouched(true)} onChange={(e) => setPoNumber(e.target.value)} />
          {blank && touched && <span id="po-number-error" className="text-sm text-destructive">Enter the QuickBooks PO number</span>}
        </label>
        {text('Vendor', po.vendor_name || 'Unassigned Vendor', () => {}, { readOnly: true })}
        {text('Date sent', sentOn, setSentOn, { type: 'date' })}
      </div>
      <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
        How it&apos;s coming
        <Radios label="How it's coming" value={how} onChange={setHow} options={[{ id: 'shipping', label: 'Shipping' }, { id: 'pickup', label: 'Pickup' }]} />
      </div>
      {how === 'shipping' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {text('Carrier', carrier, setCarrier, { placeholder: 'UPS, FedEx, vendor truck' })}
          {text('Tracking #', tracking, setTracking)}
          {text('Expected date', expected, setExpected, { type: 'date' })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {text('Pickup location', pickupLocation, setPickupLocation, { placeholder: 'Branch / will-call counter' })}
          {text('Ready', ready, setReady, { type: 'datetime-local' })}
          {text('Pickup or order #', pickupRef, setPickupRef)}
        </div>
      )}
      {text('Note', notes, setNotes)}
      <DialogFooter>
        {/* Cancel, not the corner X: 44 px for touch */}
        {onCancel && <Button type="button" variant="outline" className="min-h-11!" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" className="min-h-11!" disabled={blank || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
      </DialogFooter>
    </form>
  )
}

export function PoSentDialog({ po, open, onOpenChange, onSaved }: {
  po: PoRow; open: boolean; onOpenChange: (open: boolean) => void; onSaved: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A phone gets a full-width sheet at the bottom. */}
      <DialogContent showCloseButton={false} className="sm:max-w-xl max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <DialogHeader>
          <DialogTitle>{po.sent_on ? 'Edit sent details' : 'PO sent'}</DialogTitle>
        </DialogHeader>
        <PoSentForm po={po} onSaved={() => { onSaved(); onOpenChange(false) }} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
