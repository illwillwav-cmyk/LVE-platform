'use client'

import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { GUIDE_CATEGORIES, startGuide, type GuideCategory } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

// A blank guide: a title and a category, then the editor.
export function NewGuide() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<GuideCategory>('company')
  const start = useMutation({
    mutationFn: () => startGuide(createClient(), title.trim(), category),
    // replace: Back from the editor returns to the library, not to this form.
    onSuccess: (revisionId) => router.replace(`/guides/edit/${revisionId}`),
  })
  return (
    <form className="flex flex-col gap-3 text-base" onSubmit={(e) => { e.preventDefault(); start.mutate() }}>
      <h1 className="text-xl font-semibold">New guide</h1>
      <label htmlFor="new-title" className="font-medium">Title</label>
      <Input id="new-title" value={title} onChange={(e) => setTitle(e.target.value)} required aria-describedby="new-hint" className="h-11 text-base md:text-base" />
      <p id="new-hint" className="text-muted-foreground">Visible to every tech. No prices.</p>
      <label htmlFor="new-category" className="font-medium">Category</label>
      <select id="new-category" value={category} onChange={(e) => setCategory(e.target.value as GuideCategory)} className="h-11 rounded-lg border bg-transparent px-3 text-base">
        {GUIDE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <Button type="submit" className="h-11 text-base" disabled={start.isPending || !title.trim()}>{start.isPending ? 'Starting…' : 'Start'}</Button>
      {start.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not started: {start.error.message}</span>
          <Button type="submit" variant="outline" className="h-11 px-4 text-base">Retry</Button>
        </p>
      )}
    </form>
  )
}
