'use client'

import { useId } from 'react'
import { Textarea } from '@/components/ui/textarea'

export function SlideNotes({
  workDone,
  teamNote,
  error,
  onChangeWorkDone,
  onChangeTeamNote,
}: {
  workDone: string
  teamNote: string
  error: string | null
  onChangeWorkDone: (v: string) => void
  onChangeTeamNote: (v: string) => void
}) {
  const uid = useId()

  return (
    <div className="flex flex-col gap-4 text-base">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-work`} className="font-semibold">
          What got done
        </label>
        <Textarea
          id={`${uid}-work`}
          rows={4}
          value={workDone}
          onChange={(e) => onChangeWorkDone(e.target.value)}
          placeholder="Describe what was finished today"
          className="text-base md:text-base"
        />
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-team`} className="font-semibold">
          Anything the team should know? (optional)
        </label>
        <Textarea
          id={`${uid}-team`}
          rows={3}
          value={teamNote}
          onChange={(e) => onChangeTeamNote(e.target.value)}
          placeholder="Gate codes, parking, where material was staged"
          className="text-base md:text-base"
        />
      </div>
    </div>
  )
}
