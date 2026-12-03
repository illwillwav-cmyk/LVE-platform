import type { JobberQuoteInput, JobberQuoteLineInput } from '@/lib/jobber/client'
import { showOf, type ProposalShow, type ProposalSnapshot } from '@/lib/proposal'

// Jobber multiplies quantity × unit price itself; four decimals keep its line total on LVE's cents.
const round4 = (n: number) => Math.round(n * 10000) / 10000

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
): JobberQuoteInput {
  const show = showOf(snapshot)
  const lineItems: JobberQuoteLineInput[] = []

  for (const sec of snapshot.sections) {
    const isLabour = sec.id === '__labour__'
    for (const line of sec.lines) {
      // A labor-only line (no material) is priced inside the Labor line, so it has no line of its own.
      if (line.priceCents === null || line.priceCents === undefined) continue
      const qty = line.quantity ?? 1
      const unitPrice = line.unitPriceCents !== undefined
        ? round4(line.unitPriceCents / 100)
        : qty > 0 ? round4(line.priceCents / 100 / qty) : round4(line.priceCents / 100)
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
