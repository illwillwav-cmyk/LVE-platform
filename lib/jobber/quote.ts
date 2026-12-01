import type { JobberQuoteInput, JobberQuoteLineInput } from '@/lib/jobber/client'
import { showOf, type ProposalSnapshot } from '@/lib/proposal'

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Converts an LVE ProposalSnapshot into a Jobber Draft Quote payload matching
 * the exact display mode (Itemised, By Section, or Lump Sum), separate labour line,
 * and Inclusions/Exclusions text sections.
 */
export function buildJobberQuotePayload(
  snapshot: ProposalSnapshot,
  clientId: string,
  propertyId: string | null,
  changeOrder?: { no: number; jobLabel: string },
): JobberQuoteInput {
  const show = showOf(snapshot)
  const lineItems: JobberQuoteLineInput[] = []

  if (show.lines && show.linePrices) {
    // Itemised: each line item pushes with its exact sell unit price.
    for (const sec of snapshot.sections) {
      const isLabourSection = sec.id === '__separate_labour__'
      for (const line of sec.lines) {
        const qty = line.quantity ?? 1
        const priceCents = line.priceCents ?? 0
        const unitDollars =
          line.unitPriceCents !== undefined
            ? round2(line.unitPriceCents / 100)
            : qty > 0
              ? Math.round((priceCents / 100 / qty) * 10000) / 10000
              : round2(priceCents / 100)
        const descParts = [
          sec.name && !isLabourSection ? `Section: ${sec.name}` : '',
          [line.manufacturer, line.partNumber].filter(Boolean).join(' '),
          line.unit ? `Unit: ${line.unit}` : '',
        ].filter(Boolean)

        lineItems.push({
          name: line.description.slice(0, 250),
          description: descParts.join(' · '),
          quantity: qty,
          unitPrice: unitDollars,
          taxable: !isLabourSection,
          saveToProductsAndServices: false,
        })
      }
    }
  } else if (show.sectionTotals) {
    // By section: one priced line per section with included items listed in description.
    for (const sec of snapshot.sections) {
      const isLabourSection = sec.id === '__separate_labour__'
      const itemBullets = sec.lines
        .map((l) => `• ${l.quantity !== undefined ? `${l.quantity} ${l.unit ?? ''} ` : ''}${l.description}`.trim())
        .join('\n')
      lineItems.push({
        name: sec.name.slice(0, 250),
        description: itemBullets,
        quantity: 1,
        unitPrice: round2((sec.priceCents ?? 0) / 100),
        taxable: !isLabourSection,
        saveToProductsAndServices: false,
      })
    }
  } else {
    // Lump sum: one priced line for the base quote.
    const subtotal = snapshot.subtotalCents ?? snapshot.totalCents
    const allBullets = snapshot.sections
      .flatMap((sec) => [
        sec.name,
        ...sec.lines.map((l) => `  • ${l.quantity !== undefined ? `${l.quantity} ${l.unit ?? ''} ` : ''}${l.description}`.trim()),
      ])
      .join('\n')
    lineItems.push({
      name: (snapshot.title || snapshot.number).slice(0, 250),
      description: allBullets,
      quantity: 1,
      unitPrice: round2(subtotal / 100),
      taxable: true,
      saveToProductsAndServices: false,
    })
  }

  // Append INCLUSIONS and EXCLUSIONS as clean $0 text-only rows at the bottom (matching Shamrock quotes).
  if (show.inclusions && snapshot.inclusions.trim()) {
    lineItems.push({
      name: 'INCLUSIONS',
      description: snapshot.inclusions.trim(),
      quantity: 1,
      unitPrice: 0,
      taxable: false,
      saveToProductsAndServices: false,
    })
  }
  if (show.exclusions && snapshot.exclusions.trim()) {
    lineItems.push({
      name: 'EXCLUSIONS',
      description: snapshot.exclusions.trim(),
      quantity: 1,
      unitPrice: 0,
      taxable: false,
      saveToProductsAndServices: false,
    })
  }

  const messageParts = [
    snapshot.scope.trim() ? `Scope of Work:\n${snapshot.scope.trim()}` : '',
    show.terms && snapshot.terms.trim() ? `Terms:\n${snapshot.terms.trim()}` : '',
    changeOrder ? `Change order to LVE job ${changeOrder.jobLabel}` : '',
    `LVE Estimate: ${snapshot.number}`,
  ].filter(Boolean)

  return {
    clientId,
    propertyId,
    title: (changeOrder
      ? `CO-${changeOrder.no} for ${changeOrder.jobLabel}: ${snapshot.title || 'Change order'} (${snapshot.number})`
      : `${snapshot.title || 'Estimate'} (${snapshot.number})`).slice(0, 250),
    message: messageParts.join('\n\n'),
    lineItems,
  }
}
