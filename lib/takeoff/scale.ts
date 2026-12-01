// Feet as typed, sheet calibration and standard architectural scales. Pure. A scale is feet per PDF page unit, 8 decimals
// (takeoff_sheet_states.ft_per_pt is numeric(14,8)).
import { roundToScale } from '@/lib/money'
import type { Pt } from './geometry'

const N = String.raw`(\d+(?:\.\d+)?)`
const INCHES = new RegExp(String.raw`^${N}\s*(?:"|in)$`, 'i')
const FEET = new RegExp(String.raw`^${N}\s*(?:(?:'|ft)\s*-?\s*(?:${N}\s*(?:"|in)?)?)?$`, 'i')

// "100", "100.5", "100'", "12' 6"", "12'-6"", "12'6", "6"", "12 ft 6 in". Feet only, no fractions of an inch. null unless above 0.
export function parseFeet(text: string): number | null {
  const t = text.trim(), inches = INCHES.exec(t), feet = FEET.exec(t)
  const ft = inches ? Number(inches[1]) / 12 : feet ? Number(feet[1]) + Number(feet[2] ?? 0) / 12 : NaN
  return ft > 0 ? ft : null
}

export function scaleFromCalibration(a: Pt, b: Pt, feet: number): number | null {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1])
  return d < 1 || !(feet > 0) ? null : roundToScale(feet / d, 8)
}

export const STANDARD_SCALES: { label: string; ftPerInch: number }[] = [
  { label: '1/16" = 1\'-0"', ftPerInch: 16 },
  { label: '3/32" = 1\'-0"', ftPerInch: 10.66666667 },
  { label: '1/8" = 1\'-0"', ftPerInch: 8 },
  { label: '3/16" = 1\'-0"', ftPerInch: 5.33333333 },
  { label: '1/4" = 1\'-0"', ftPerInch: 4 },
  { label: '3/8" = 1\'-0"', ftPerInch: 2.66666667 },
  { label: '1/2" = 1\'-0"', ftPerInch: 2 },
  { label: '3/4" = 1\'-0"', ftPerInch: 1.33333333 },
  { label: '1" = 1\'-0"', ftPerInch: 1 },
  { label: '1" = 10\'', ftPerInch: 10 },
  { label: '1" = 20\'', ftPerInch: 20 },
  { label: '1" = 30\'', ftPerInch: 30 },
  { label: '1" = 40\'', ftPerInch: 40 },
  { label: '1" = 50\'', ftPerInch: 50 },
  { label: '1" = 100\'', ftPerInch: 100 },
]

// A page unit is 1/72 inch times the page's user unit; correct only when the page is at true paper size.
export function standardScaleFtPerPt(ftPerInch: number, userUnit: number): number {
  return roundToScale((ftPerInch * userUnit) / 72, 8)
}
