// Which Items page columns this browser shows. Storage can be blocked or hold anything, so a bad read gives the defaults.
export const DEFAULT_ITEM_COLUMNS = ['name', 'manufacturer', 'part_number', 'supplier_id', 'unit_cost_cents', 'device_type'] as const

const KEY = 'lv.items.columns'

export function loadItemColumns(): string[] {
  try {
    const cols: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (Array.isArray(cols) && cols.every((c) => typeof c === 'string')) return cols
  } catch {}
  return [...DEFAULT_ITEM_COLUMNS]
}

export function saveItemColumns(cols: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cols))
  } catch {}
}
