// A takeoff line's colour and symbol: estimate_lines.takeoff_style, 0..71. Pure.
export const COLOURS: readonly string[] = ['#e11d48', '#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#c026d3', '#ca8a04', '#4f46e5', '#059669', '#dc2626', '#475569']
export const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'cross', 'star'] as const
export const STYLE_COUNT = 72

export function styleOf(n: number): { colour: string; shape: (typeof SHAPES)[number] } {
  return { colour: COLOURS[n % 12], shape: SHAPES[Math.floor(n / 12) % 6] }
}

// Browser-side only: the smallest free style; when all are used, (count of non-null) % 72.
export function nextStyle(used: (number | null)[]): number {
  const taken = new Set(used)
  for (let n = 0; n < STYLE_COUNT; n++) if (!taken.has(n)) return n
  return used.filter((u) => u !== null).length % STYLE_COUNT
}
