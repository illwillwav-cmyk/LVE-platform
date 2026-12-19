import { JobberQuoteUpdateUnsupported, type JobberClient, type JobberQuoteInput, type JobberQuoteLineInput, type JobberQuoteResult } from '@/lib/jobber/client'
import { showOf, unitPriceCents, type ProposalShow, type ProposalSnapshot } from '@/lib/proposal'

// Jobber multiplies quantity × unit price itself, so send unitPriceCents' full precision (up to 1e-8 cent); this only clears float noise.
const dollars = (cents: number) => Math.round(cents * 1e8) / 1e10

/**
 * The proposal switches a Jobber quote is always built with, whatever the proposal itself shows: one priced line per
 * part, labor taken out into one "Labor" line, manufacturer and part number, no alternates (owner, Dec 1: Jobber
 * quotes look like quote #907). The tax line, inclusions and exclusions follow the proposal.
 */
export const jobberShow = (options: unknown): Record<string, unknown> => ({
  ...(options && typeof options === 'object' ? options : {}),
  lines: true, quantities: true, unitPrices: true, linePrices: true, sectionTotals: false,
  separateLabour: true, partNumbers: true, hardwareKit: false, split: false, materialColumn: false,
  labourHours: false, alternates: 'hidden',
} satisfies Partial<Record<keyof ProposalShow, unknown>>)

/** An LVE proposal snapshot (built with `jobberShow`) as a Jobber draft quote shaped like quote #907. */
export function buildJobberQuotePayload(
  snapshot: ProposalSnapshot,
  clientId: string,
  propertyId: string | null,
  changeOrder?: { no: number; jobLabel: string },
  signUrl?: string,
): JobberQuoteInput {
  const show = showOf(snapshot)
  const lineItems: JobberQuoteLineInput[] = []

  for (const sec of snapshot.sections) {
    const isLabour = sec.id === '__labour__'
    for (const line of sec.lines) {
      // A labor-only line (no material) is priced inside the Labor line, so it has no line of its own.
      if (line.priceCents === null || line.priceCents === undefined) continue
      const qty = line.quantity ?? 1
      const unitPrice = dollars(line.unitPriceCents ?? (qty > 0 ? unitPriceCents(line.priceCents, qty) : line.priceCents))
      lineItems.push(isLabour ? {
        name: 'Labor',
        description: `Installation and labor (${qty} hours total)`,
        quantity: qty,
        unitPrice,
        taxable: show.tax,
        saveToProductsAndServices: false,
      } : {
        name: line.description.slice(0, 250),
        description: [line.manufacturer, line.partNumber && `(${line.partNumber})`].filter(Boolean).join(' '),
        quantity: qty,
        unitPrice,
        taxable: show.tax,
        saveToProductsAndServices: false,
      })
    }
  }

  // Exclusions then Inclusions as text-only rows at the bottom, as on quote #907.
  // Jobber refuses a text-only row unless it is taxable ("must be true when line item is text only"); it is $0, so no tax.
  const text = (name: string, description: string): JobberQuoteLineInput =>
    ({ name, description, quantity: 1, unitPrice: 0, taxable: true, textOnly: true, saveToProductsAndServices: false })
  if (show.exclusions && snapshot.exclusions.trim()) lineItems.push(text('Exclusions:', snapshot.exclusions.trim()))
  if (show.inclusions && snapshot.inclusions.trim()) lineItems.push(text('Inclusions:', snapshot.inclusions.trim()))

  // The scope of work goes in Jobber's Introduction, titled with the quote's title (owner, Dec 1).
  const messageParts = [
    show.terms && snapshot.terms.trim() ? `Terms:\n${snapshot.terms.trim()}` : '',
    changeOrder ? `Change order to LVE job ${changeOrder.jobLabel}` : '',
    `LVE Estimate: ${snapshot.number}`,
    // The customer signs in LVE, so views and follow-ups are counted even when the bid goes out from Jobber.
    signUrl ? `Review and sign online: ${signUrl}` : '',
  ].filter(Boolean)

  return {
    clientId,
    propertyId,
    title: (changeOrder
      ? `CO-${changeOrder.no} for ${changeOrder.jobLabel}: ${snapshot.title || 'Change order'} (${snapshot.number})`
      : snapshot.title || snapshot.number).slice(0, 250),
    message: messageParts.join('\n\n'),
    ...(snapshot.scope.trim() && { introduction: { title: (snapshot.title || 'Scope of Work').slice(0, 250), body: snapshot.scope.trim() } }),
    lineItems,
  }
}

export { JobberQuoteUpdateUnsupported }

export type PushResult =
  | { quote: JobberQuoteResult; mode: 'created' | 'updated' }
  | { quote: JobberQuoteResult; mode: 'replaced'; previous: string }

/**
 * Push an estimate to Jobber (Dec 16): the first time a new draft; after that, rewrite that same quote. Jobber
 * edits only drafts, so once it was sent (or Jobber can't edit it from here) a fresh draft takes its place.
 */
export async function pushQuote(
  client: Pick<JobberClient, 'createDraftQuote' | 'updateDraftQuote'>,
  quoteId: string | null, quoteNumber: string | null, input: JobberQuoteInput,
): Promise<PushResult> {
  if (!quoteId) return { quote: await client.createDraftQuote(input), mode: 'created' }
  let updated: JobberQuoteResult | null
  try {
    updated = await client.updateDraftQuote(quoteId, input)
  } catch (e) {
    if (!(e instanceof JobberQuoteUpdateUnsupported)) throw e
    updated = null
  }
  if (updated) return { quote: updated, mode: 'updated' }
  return { quote: await client.createDraftQuote(input), mode: 'replaced', previous: quoteNumber ?? '' }
}

export function pushMessage(r: PushResult): string {
  const n = r.quote.quoteNumber ? ` #${r.quote.quoteNumber}` : ''
  if (r.mode === 'updated') return `Updated Jobber Quote${n} to match`
  if (r.mode === 'replaced') return `Quote${r.previous ? ` #${r.previous}` : ''} was already sent, so made Draft Quote${n}`
  return `Pushed Draft Quote${n} to Jobber`
}
