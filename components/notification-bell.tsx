'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Inbox } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { PushToggle } from '@/components/push-toggle'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { fetchNotices, fetchUnreadCount, markRead, noticeLine, notificationsKey, unreadBadge, unreadKey, unreadLabel, type Area }
  from '@/lib/notifications'
import { PHOENIX } from '@/lib/az-clock'
import { createClient } from '@/lib/supabase/client'

type Notices = Awaited<ReturnType<typeof fetchNotices>>

// Crew-safe: the bell in every header. The count re-reads every 30 s and on window focus; the list loads when opened.
// variant="tab" is the phone tab bar's Inbox: same queries and popover, only the trigger's shape changes. Its name starts
// with unreadLabel(count) like the bell's and ends with the visible "Inbox" (WCAG 2.5.3 label in name).
export function NotificationBell({ area, variant = 'icon' }: { area: Area; variant?: 'icon' | 'tab' }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const qc = useQueryClient()
  const count = useQuery({ queryKey: unreadKey, queryFn: () => fetchUnreadCount(createClient()), refetchInterval: 30_000 }).data ?? 0
  const list = useQuery({ queryKey: notificationsKey, queryFn: () => fetchNotices(createClient()), enabled: open })

  // ids null = all. The count drops and the lines turn plain at once; a failed save puts both back and says so.
  const mark = useMutation({
    mutationFn: (ids: string[] | null) => markRead(createClient(), ids),
    onMutate: (ids) => {
      const before = { count: qc.getQueryData<number>(unreadKey), list: qc.getQueryData<Notices>(notificationsKey) }
      const unread = (before.list ?? []).filter((n) => !n.read && (ids === null || ids.includes(n.id))).length
      qc.setQueryData<number>(unreadKey, (c) => (ids === null ? 0 : Math.max(0, (c ?? 0) - unread)))
      qc.setQueryData<Notices>(notificationsKey, (l) => l?.map((n) => (ids === null || ids.includes(n.id) ? { ...n, read: true } : n)))
      return before
    },
    onError: (_e, _ids, before) => {
      qc.setQueryData(unreadKey, before?.count)
      qc.setQueryData(notificationsKey, before?.list)
      toast.error('Couldn’t mark the notice read. It is still unread.')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const badge = unreadBadge(count)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {variant === 'tab' ? (
        <PopoverTrigger
          render={<button type="button" aria-label={`${unreadLabel(count)}, Inbox`} className="flex h-[50px] w-full flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold text-ink-muted data-[popup-open]:text-navy" />}
        >
          <span className="relative">
            <Inbox className="size-6" aria-hidden />
            {badge && (
              <span aria-hidden className="absolute -top-1 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--brand-red)] px-1 text-[10px] font-semibold text-white">
                {badge}
              </span>
            )}
          </span>
          <span>Inbox</span>
        </PopoverTrigger>
      ) : (
        <PopoverTrigger render={<Button variant="ghost" className="relative size-11 shrink-0" aria-label={unreadLabel(count)} />}>
          <Bell className="size-5" aria-hidden />
          {badge && (
            <span aria-hidden className="absolute top-1 right-0.5 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-medium text-primary-foreground">
              {badge}
            </span>
          )}
        </PopoverTrigger>
      )}
      {/* On a phone the panel is the screen's width less 16px each side, and scrolls inside itself. */}
      <PopoverContent align="end" side={variant === 'tab' ? 'top' : 'bottom'} collisionPadding={16} className="max-h-[70vh] w-[calc(100vw-32px)] overflow-y-auto text-base sm:w-96" aria-label="Notifications">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">Notifications</span>
          <Button variant="outline" className="h-11 text-base" onClick={() => mark.mutate(null)}>Mark all read</Button>
        </div>
        <PushToggle />
        {list.data ? (
          list.data.length === 0 ? <p className="text-ink-muted">Nothing yet.</p> : (
            <ul className="flex flex-col">
              {list.data.map((n) => {
                const line = noticeLine(n, area)
                return (
                  <li key={n.id}>
                    <button type="button" className={`flex min-h-11 w-full flex-col items-start rounded-md px-2 py-1.5 text-left break-words hover:bg-muted ${n.read ? '' : 'font-semibold'}`}
                      onClick={() => {
                        if (!n.read) mark.mutate([n.id])
                        setOpen(false)
                        if (line.href) router.push(line.href)
                      }}>
                      <span>{line.text}</span>
                      <span className="font-normal text-ink-muted">{new Date(n.created_at).toLocaleString([], { timeZone: PHOENIX })}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )
        ) : list.isError ? <LoadError phone what="your notices" onRetry={() => list.refetch()} />
          : <p className="text-ink-muted">Loading…</p>}
      </PopoverContent>
    </Popover>
  )
}
