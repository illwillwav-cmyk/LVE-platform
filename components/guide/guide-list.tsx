// Crew-safe: the library's list of published guides.
import Link from 'next/link'
import { folderName, GUIDE_CATEGORIES, type GuideCard } from '@/lib/guides'

export const categoryLabel = (id: string) => GUIDE_CATEGORIES.find((c) => c.id === id)?.label ?? id

// showFolder: a search's flat list says which folder each guide is in.
export function GuideList({ cards, showFolder = false }: { cards: GuideCard[]; showFolder?: boolean }) {
  if (cards.length === 0) return <p className="text-muted-foreground">No guides match. Try fewer words.</p>
  return (
    <ul className="flex flex-col">
      {cards.map((c) => (
        <li key={c.guideId} className="flex flex-col gap-1 border-b py-3">
          <Link href={`/guides/${c.guideId}`} className="flex min-h-11 items-center text-lg font-semibold break-words underline-offset-4 hover:underline">{c.title}</Link>
          <p className="text-muted-foreground">{showFolder && <><span className="font-medium text-foreground">{folderName(c.folder)}</span> · </>}{categoryLabel(c.category)}{c.underReview && <> · <span className="font-medium text-amber-700 dark:text-amber-400">Under review</span></>}</p>
          {c.summary && <p className="break-words">{c.summary.split('\n')[0]}</p>}
          {c.tags.length > 0 && (
            <p className="flex flex-wrap gap-x-3">
              {c.tags.map((t) => <Link key={t} href={`/guides?tag=${encodeURIComponent(t)}`} className="inline-flex min-h-11 items-center underline">#{t}</Link>)}
            </p>
          )}
          <p className="text-muted-foreground">Written by {c.authorName}{c.approvedBy && ` · approved by ${c.approvedBy}`}</p>
        </li>
      ))}
    </ul>
  )
}
