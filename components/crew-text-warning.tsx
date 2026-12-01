import { priceLike, PRICE_TEXT_WARNING } from '@/lib/crew-text'

// Shown under a crew-visible field as the user types; the save still goes ahead.
export function CrewTextWarning({ text }: { text: string }) {
  if (!priceLike(text)) return null
  return <p role="status" className="text-sm text-amber-700 dark:text-amber-400">{PRICE_TEXT_WARNING}</p>
}
