'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { setRfiCode } from '@/app/(app)/rfis/actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { customerKey } from '@/lib/customers'
import { isRfiCode, suggestRfiCode } from '@/lib/rfi'
import type { RfiCustomer } from '@/lib/rfi-queries'

// Asked once per customer, before its first RFI is locked: the code goes into every number (ALV-RFI-<CODE>-001).
// Also opened to change the code; numbers already issued keep their text.
export function RfiCodeDialog({ customer, onClose, onSaved, submit = 'Save and lock' }: { customer: RfiCustomer; onClose: () => void; onSaved: () => void; submit?: string }) {
  const who = customer.company_name || customer.name
  const [code, setCode] = useState(() => customer.rfi_code ?? suggestRfiCode(who))
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!isRfiCode(code)) return setProblem('A code is 2 to 12 capital letters or digits.')
    setSaving(true)
    try {
      const r = await setRfiCode(customer.id, code)
      if (!r.ok) return setProblem(r.message)
      onSaved()
    } catch {
      setProblem('Could not save the code.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>RFI code for {who}</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save() }}>
          <Label htmlFor="rfi-code">Code</Label>
          <Input id="rfi-code" value={code} maxLength={12} autoFocus aria-invalid={!!problem}
            onChange={(e) => { setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setProblem(null) }} />
          <p className="text-sm text-ink-muted">Numbers for this customer read ALV-RFI-{code || 'CODE'}-001, -002 and so on.</p>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// The customer page's "RFI code" line.
export function RfiCodeField({ customer }: { customer: RfiCustomer }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>RFI code: {customer.rfi_code ?? <span className="text-ink-muted">Not set</span>}</span>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{customer.rfi_code ? 'Change' : 'Set'}</Button>
      {open && (
        <RfiCodeDialog customer={customer} submit="Save" onClose={() => setOpen(false)}
          onSaved={async () => {
            setOpen(false)
            await Promise.all([queryClient.invalidateQueries({ queryKey: customerKey(customer.id) }), queryClient.invalidateQueries({ queryKey: ['rfis'] })])
          }} />
      )}
    </div>
  )
}
