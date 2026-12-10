'use client'

// Office and supervisors: pieces the meeting pages share. base is '/meetings' (office) or '/field/meetings' (field app).
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { PageHead, SEG, SEG_TAB } from '@/components/ui/studio-page'
import { dueLabel, isWaitingOn, setActionItemDone, type ActionItem } from '@/lib/action-items'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'

export type Base = '/meetings' | '/field/meetings'

export function Head({ base, title, eyebrow, back, actions }: { base: Base; title: string; eyebrow?: string; back?: { href: string; label: string }; actions?: ReactNode }) {
  if (base === '/field/meetings') return <LargeTitle title={title} eyebrow={eyebrow} back={back} actions={actions} />
  return (
    <div className="flex flex-col gap-1">
      {back && (
        <Link href={back.href} className="-ml-2 inline-flex min-h-9 w-fit items-center gap-0.5 rounded-md px-2 text-sm text-navy hover:bg-sunken max-lg:min-h-11 pointer-coarse:min-h-11">
          <ChevronLeft className="size-4" aria-hidden />{back.label}
        </Link>
      )}
      <PageHead eyebrow={eyebrow} title={title} actions={actions} />
    </div>
  )
}

export function Tabs({ base, on }: { base: Base; on: 'reports' | 'items' }) {
  return (
    <div role="group" aria-label="Meetings" className={`${SEG} w-fit`}>
      <Link href={base} aria-selected={on === 'reports'} className={`${SEG_TAB} max-lg:min-h-11`}>Reports</Link>
      <Link href={`${base}/items`} aria-selected={on === 'items'} className={`${SEG_TAB} max-lg:min-h-11`}>Action items</Link>
    </div>
  )
}

export const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
export const reportDay = (d: string | null) => (d ? dayFmt.format(new Date(`${d}T00:00:00Z`)) : 'No date')

// One action item with its tick. Office and supervisors may tick anything (the database checks it again).
export function ItemRow({ item, showOwner, extra }: { item: ActionItem; showOwner: boolean; extra?: ReactNode }) {
  const queryClient = useQueryClient()
  const done = item.status === 'done'
  const save = useMutation({
    mutationFn: (to: boolean) => setActionItemDone(createClient(), item.id, to),
    onError: (e: Error) => toast.error(`Not saved: ${e.message}`),
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['meetings'] }), queryClient.invalidateQueries({ queryKey: ['action-items'] })]),
  })
  const due = done ? null : dueLabel(item, localToday())
  const owners = [...item.owners].sort((a, b) => a.position - b.position)
  const missing = owners.filter((o) => o.org === 'ALV' && !o.user_id && o.email?.toLowerCase() !== 'ops@acme-lv.test').map((o) => o.name)
  const sub = [
    showOwner ? owners.map((o) => o.name).join(', ') : owners.length > 1 ? `With ${owners.slice(1).map((o) => o.name).join(', ')}` : null,
    item.site, due?.text ?? (done ? 'Done' : null), item.priority === 'high' ? 'High' : null,
  ].filter((s): s is string => !!s)
  return (
    <li className="flex items-start gap-1 py-1.5 pr-4 pl-1">
      <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="size-5 accent-primary" checked={save.isPending ? save.variables : done} disabled={save.isPending}
          onChange={(e) => save.mutate(e.target.checked)} aria-label={`${done ? 'Not done' : 'Done'}: ${item.title}`} />
      </label>
      <div className="flex min-w-0 flex-1 flex-col py-2">
        <span className={`[overflow-wrap:anywhere] ${done ? 'text-ink-muted line-through' : 'font-semibold'}`}>{item.title}</span>
        <span className="text-sm text-ink-muted max-sm:text-base">
          {sub.map((s, n) => <span key={n} className={s === 'Overdue' ? 'font-semibold text-status-block-ink' : undefined}>{n ? ' · ' : ''}{s}</span>)}
        </span>
        {(isWaitingOn(item) || missing.length > 0 || extra) && (
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs max-sm:text-sm">
            {isWaitingOn(item) && <span className="rounded bg-sunken px-1.5 py-0.5 text-ink2">Waiting on {owners[0]?.org}</span>}
            {missing.length > 0 && <span className="rounded bg-sunken px-1.5 py-0.5 text-ink-muted">Not in LVE yet: {missing.join(', ')}</span>}
            {extra}
          </span>
        )}
      </div>
    </li>
  )
}
