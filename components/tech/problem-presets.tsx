'use client'

import { Ban, Cable, Hammer, MoreHorizontal, PackageX, ZapOff, type LucideIcon } from 'lucide-react'

// Crew-safe: no money import. Report a problem's six kinds: a tap writes its words at the start of the note.
// shortcut: the kind is saved only as words in the reason; a problem_type column comes with the ⚠ data design.
export const PRESETS: { key: string; words: string; icon: LucideIcon }[] = [
  { key: 'no_power', words: 'No power', icon: ZapOff },
  { key: 'wrong_cable', words: 'Wrong cable', icon: Cable },
  { key: 'access_blocked', words: 'Access blocked', icon: Ban },
  { key: 'missing_material', words: 'Missing material', icon: PackageX },
  { key: 'damaged', words: 'Damaged', icon: Hammer },
  { key: 'other', words: 'Other', icon: MoreHorizontal },
]

const lead = (words: string) => `${words}. `

// The note after picking `key` (null: none): an empty note, or one holding only another kind's words, gets this kind's
// words; anything typed is never overwritten.
export function applyPreset(note: string, key: string | null): string {
  const onlyPreset = note.trim() === '' || PRESETS.some((p) => note === lead(p.words) || note.trim() === `${p.words}.`)
  if (!onlyPreset) return note
  const p = PRESETS.find((x) => x.key === key)
  return p ? lead(p.words) : ''
}

// The six 56 px tiles, two columns. Picking the picked one again un-picks it.
export function ProblemPresets({ value, onChange }: { value: string | null; onChange: (key: string | null) => void }) {
  return (
    <div role="group" aria-label="Kind of problem" className="grid grid-cols-2 gap-2">
      {PRESETS.map(({ key, words, icon: Icon }) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(value === key ? null : key)}
          className="flex min-h-14 items-center gap-2 rounded-xl border-[1.5px] border-line bg-surface px-3 text-left text-base font-semibold text-ink hover:bg-sunken aria-pressed:border-status-block aria-pressed:bg-status-block-50 aria-pressed:text-status-block-ink">
          <Icon className="size-5 shrink-0" aria-hidden />
          {words}
        </button>
      ))}
    </div>
  )
}
