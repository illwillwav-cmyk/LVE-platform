'use client'

import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { SignaturePad } from '@/components/closeout/signature-pad'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { signWalkthrough } from '@/lib/closeout'
import { createClient } from '@/lib/supabase/client'

// The customer types their name and signs. A failed save keeps the drawing, so it can be sent again.
export function WalkthroughForm({ jobId, userId, onSaved }: { jobId: string; userId: string; onSaved(): void }) {
  const uid = useId()
  const [name, setName] = useState('')
  const [png, setPng] = useState<Blob | null>(null)
  const save = useMutation({
    mutationFn: () => signWalkthrough(createClient(), { userId, jobId, signerName: name, png: png! }),
    onSuccess: onSaved,
  })

  return (
    <form className="flex min-w-0 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}name`} className="text-base font-medium">Customer&rsquo;s name</label>
        <Input id={`${uid}name`} required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="h-11 text-base md:text-base" />
      </div>
      <SignaturePad onChange={setPng} />
      <Button type="submit" className="h-11 text-base" disabled={!name.trim() || !png || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save signature'}
      </Button>
      {save.error && <p role="alert" className="break-words text-base text-destructive">{save.error.message}</p>}
    </form>
  )
}
