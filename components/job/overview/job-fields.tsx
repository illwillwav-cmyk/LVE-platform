'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { TOUCH } from '@/components/ui/studio-page'
import { siteAddress } from '@/lib/customers'
import type { JobData, JobEdit } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'

export type TextField = 'title' | 'customer_name' | 'site_address' | 'site_contact' | 'details' | 'scope_of_work'

// Inline edit: a control shows no border until it is hovered or focused.
export const INLINE = `border-transparent bg-transparent shadow-none hover:border-line focus-visible:border-ring ${TOUCH}`
// a select keeps its height under min-height, so the 44 px touch size is a height here
export const selectClass = `h-9 w-full rounded-md border px-2 text-sm max-sm:text-base ${INLINE} max-lg:h-11 pointer-coarse:h-11`
// One field row: the label beside the control from 640 px, above it on a phone.
export const ROW = 'grid gap-x-3 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-start'
export const LABEL = 'text-sm font-medium text-ink-muted max-sm:text-base sm:pt-2'
export const HINT = 'text-xs text-ink-muted max-sm:text-base'

// A text field saved when it is left (or on Enter in a one-line field); the key puts back the old text if the save fails.
// `crew`: the crew reads it, so a price-like text warns under the box (the save still goes ahead).
export function JobField({ job, uid, name, label, hint, placeholder, crew = false, locked, edit }: {
  job: JobData['job']; uid: string; name: TextField; label: string; hint?: string; placeholder?: string; crew?: boolean; locked: boolean
  edit: (e: JobEdit) => void
}) {
  const [typed, setTyped] = useState<string | undefined>()   // for the price warning while typing; left, the saved (optimistic) text speaks
  const multiline = name === 'details' || name === 'scope_of_work'
  const Control = multiline ? Textarea : Input
  return (
    <div className={multiline ? 'flex flex-col gap-1' : ROW}>
      <label htmlFor={uid + name} className={multiline ? 'text-sm font-medium max-sm:text-base' : LABEL}>{label}</label>
      <div className="flex min-w-0 flex-col gap-1">
        <Control
          id={uid + name}
          key={job[name]}
          defaultValue={job[name]}
          readOnly={locked}
          placeholder={placeholder}
          className={multiline ? 'max-sm:text-base' : `h-9 max-sm:text-base ${INLINE}`}
          aria-describedby={hint ? `${uid}${name}-hint` : undefined}
          onChange={crew ? (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setTyped(e.target.value) : undefined}
          onKeyDown={multiline ? undefined : (e: React.KeyboardEvent<HTMLElement>) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setTyped(undefined)
            if (e.target.value !== job[name]) edit({ type: 'job.update', patch: { [name]: e.target.value } })
          }}
        />
        {hint && <p id={`${uid}${name}-hint`} className={HINT}>{hint}</p>}
        {crew && <CrewTextWarning text={typed ?? job[name]} />}
      </div>
    </div>
  )
}

// The job's site links it to every other job there: the crew on any of them reads the others' prints, notes and reports.
export function SitePicker({ customerId, value, disabled, id, onChange }: {
  customerId: string; value: string | null; disabled: boolean; id: string
  onChange: (site: { id: string; street1: string; street2: string; city: string; province: string; postal_code: string } | null) => void
}) {
  const { data: sites } = useQuery({
    queryKey: ['customer-sites', customerId],
    queryFn: async () => {
      const { data, error } = await createClient().from('properties').select('id, street1, street2, city, province, postal_code, name, is_archived')
        .eq('customer_id', customerId).order('street1')
      if (error) throw error
      return data
    },
  })
  return (
    <div className={ROW}>
      <label htmlFor={id} className={LABEL}>Site</label>
      <div className="flex min-w-0 flex-col gap-1">
        <select id={id} className={selectClass} value={value ?? ''} disabled={disabled || !sites}
          onChange={(e) => onChange(sites?.find((s) => s.id === e.target.value) ?? null)}>
          <option value="">No site</option>
          {sites?.filter((s) => !s.is_archived || s.id === value).map((s) => (
            <option key={s.id} value={s.id}>{[s.name, siteAddress(s)].filter(Boolean).join(' · ') || 'No address'}</option>
          ))}
        </select>
        <p className={HINT}>The crew on any job at this site also sees the other jobs&apos; prints, notes and daily reports.</p>
      </div>
    </div>
  )
}
