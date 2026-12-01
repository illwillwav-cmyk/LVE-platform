'use client'

import { useState } from 'react'

// Plain text, never HTML or Markdown. More than six lines is cut to six, so Check in stays within a thumb's reach.
export function ScopeOfWork({ text }: { text: string }) {
  const [all, setAll] = useState(false)
  const [long, setLong] = useState(false)
  if (!text.trim()) return <p className="text-muted-foreground">No scope of work has been written for this job.</p>
  return (
    <>
      {/* measured while cut: taller inside than outside means lines are hidden */}
      <p ref={(el) => { if (el && !all) setLong(el.scrollHeight > el.clientHeight + 1) }}
        className={`break-words whitespace-pre-wrap ${all ? '' : 'line-clamp-6'}`}>{text}</p>
      {long && (
        <button type="button" aria-expanded={all} className="flex h-11 items-center self-start underline" onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  )
}
