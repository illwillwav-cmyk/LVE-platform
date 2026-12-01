// Every word of the query appears in one of the fields, any case. An empty query matches everything.
export function matchesAll(fields: (string | null | undefined)[], query: string): boolean {
  const hay = fields.filter(Boolean).join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))
}
