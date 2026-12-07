'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import type { saveRfiTemplate } from '@/app/(app)/rfis/actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// Asks for a name; a clash offers Replace, which overwrites the template of that name.
export function TemplateDialog({ subject, save, onClose }: {
  subject: string
  save: (name: string, replace: boolean) => ReturnType<typeof saveRfiTemplate>
  onClose: () => void
}) {
  const [name, setName] = useState(subject.trim().slice(0, 80))
  const [problem, setProblem] = useState<{ message: string; clash?: boolean } | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(replace: boolean) {
    setSaving(true)
    try {
      const r = await save(name, replace)
      if (!r.ok) return setProblem({ message: r.message, clash: 'clash' in r })
      toast.success(replace ? 'Template replaced' : 'Template saved')
      onClose()
    } catch {
      setProblem({ message: 'Could not save the template.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as template</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); submit(false) }}>
          <Label htmlFor="rfi-template-name">Template name</Label>
          <Input id="rfi-template-name" value={name} maxLength={80} autoFocus aria-invalid={!!problem}
            onChange={(e) => { setName(e.target.value); setProblem(null) }} />
          <p className="text-sm text-ink-muted">Saves the background, division of responsibility and questions.</p>
          {problem && <p role="alert" className="text-sm text-destructive">{problem.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            {problem?.clash
              ? <Button type="button" disabled={saving} onClick={() => submit(true)}>Replace</Button>
              : <Button type="submit" disabled={saving || !name.trim()}>Save</Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
