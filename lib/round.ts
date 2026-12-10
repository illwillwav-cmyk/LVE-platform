// No money here: the tech pages use it too (takeoff scale and lengths), so it lives outside lib/money.
// Rounds a typed number to its database column's scale, half away from zero (toFixed(6) drops float noise like 2.555 → 255.49999…).
export function roundToScale(x: number, scale: number): number {
  const f = 10 ** scale
  return (Math.sign(x) * Math.round(Number((Math.abs(x) * f).toFixed(6)))) / f
}
