'use client'

// A walk text field that saves on blur, only itself, and keeps what is typed here while others' saves land (lib/walk-live).
import { useState, type ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { afterSaved, liveShown, toSave, type Draft } from '@/lib/walk-live'

type Live = { value: string; onSave: (v: string) => Promise<unknown> }

function useLive({ value, onSave }: Live) {
  const [draft, setDraft] = useState<Draft>(null)
  return {
    value: liveShown(value, draft),
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      const sent = toSave(value, draft)
      if (sent === null) return void setDraft(null)
      // A failed save keeps the draft (the save shows its own error); it goes again on the next blur.
      onSave(sent).then(() => setDraft((d) => afterSaved(d, sent)), () => undefined)
    },
  }
}

export function LiveInput({ value, onSave, ...props }: Live & Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'onBlur' | 'defaultValue'>) {
  return <Input {...props} {...useLive({ value, onSave })} />
}

export function LiveTextarea({ value, onSave, ...props }: Live & Omit<ComponentProps<typeof Textarea>, 'value' | 'onChange' | 'onBlur' | 'defaultValue'>) {
  return <Textarea {...props} {...useLive({ value, onSave })} />
}
