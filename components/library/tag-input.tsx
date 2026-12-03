'use client'

import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addTag } from '@/lib/assembly-from-lines'

// Assembly tags: type and press Enter (or leave the field) to add a chip; suggestions are the tags already in use.
export function TagInput({ tags, onChange, suggestions, label = 'Tags' }: {
  tags: string[]
  onChange: (tags: string[]) => void
  suggestions: string[]
  label?: string
}) {
  const uid = useId()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  function commit() {
    const r = addTag(tags, text)
    setError(r.error)
    if (r.error) return
    setText('')
    if (r.tags !== tags) onChange(r.tags)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}-tag`}>{label}</label>
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Chosen ${label.toLowerCase()}`}>
          {tags.map((t) => (
            <li key={t} className="flex items-center gap-1 rounded-full border pl-2.5 text-sm">
              {t}
              <Button type="button" size="icon-xs" variant="ghost" className="max-md:size-11!" aria-label={`Remove tag ${t}`}
                onClick={() => onChange(tags.filter((x) => x !== t))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Input id={`${uid}-tag`} className="max-md:min-h-11!" list={`${uid}-tags`} placeholder="Type a tag and press Enter" value={text}
        onChange={(e) => { setText(e.target.value); setError(null) }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
        onBlur={() => text.trim() && commit()} />
      <datalist id={`${uid}-tags`}>{suggestions.filter((t) => !tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
