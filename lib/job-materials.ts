// Crew-safe: no imports at all, and never a money module.
export interface MaterialTotal { key: string; description: string; manufacturer: string; part_number: string; unit: string; quantity: number }

// One line per part across the whole job: deducts net off, and a part that nets to nothing is left out.
export function materialTotals(rows: { item_id: string | null; description: string; manufacturer: string; part_number: string;
  unit: string; quantity: number }[]): MaterialTotal[] {
  const groups = new Map<string, MaterialTotal>()
  for (const r of rows) {
    const key = r.item_id ?? `${r.description}|${r.unit}`
    const g = groups.get(key)
    if (g) g.quantity += r.quantity
    else groups.set(key, { key, description: r.description, manufacturer: r.manufacturer, part_number: r.part_number, unit: r.unit, quantity: r.quantity })
  }
  return [...groups.values()]
    .map((g) => ({ ...g, quantity: Math.round(g.quantity * 1e4) / 1e4 }))
    .filter((g) => g.quantity > 0)
    .sort((a, b) => a.description.localeCompare(b.description) || a.part_number.localeCompare(b.part_number) || a.unit.localeCompare(b.unit))
}
