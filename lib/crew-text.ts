// Crew-visible text that looks like a price or a proposal link. Crew-safe: no imports. Warn only, a save always proceeds.
export const PRICE_TEXT_WARNING = 'Looks like a price or a proposal link. The crew will see this.'

const PATTERNS = [
  /[$€£]\s?\d/,                                // $45, £ 5
  /\d+\.\d{2}\s*(ea|each)\b/i,                 // 4.50 ea (a plain 12 ea is a quantity)
  /\d+(\.\d+)?\s*\/\s*(ft|foot|lf)\b/i,        // 1.20/ft, 2 /ft
  /\b(cost|costs|price|prices|priced|pricing|dollars?)\b/i,
  /\/p\/[\w-]{6,}/,                            // a proposal link
]
export const priceLike = (text: string) => PATTERNS.some((p) => p.test(text))
