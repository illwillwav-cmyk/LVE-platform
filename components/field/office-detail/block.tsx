import Link from 'next/link'
import { LoadError } from '@/components/load-error'

// One block of the Office detail panel, with its link to the office page where it is edited.
export function Block({ title, href, linkText, children }: { title: string; href: string; linkText: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 className="font-semibold">{title}</h3>
        <Link href={href} className="flex min-h-11 items-center underline">{linkText}</Link>
      </div>
      {children}
    </section>
  )
}

// Loading, failed, or the block's content.
export function Loaded<T>({ q, what, children }: { q: { data?: T; isError: boolean; refetch: () => unknown }; what: string; children: (d: T) => React.ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>
  return q.isError ? <LoadError phone what={what} onRetry={() => q.refetch()} /> : <p className="text-ink-muted">Loading…</p>
}
