import { describe, expect, it } from 'vitest'
import { formatBp, formatCents, formatHours, formatHoursShort, formatLabourPerUnit, formatUnitCost, parseLabourHours, parseMoneyToCents, parseNumber, parsePercentToBp, parseDifficulty, parseUnitCostToCents, parseWasteBp, roundToScale } from './money'

describe('money', () => {
  it('formats cents', () => { expect(formatCents(458832)).toBe('$4,588.32'); expect(formatCents(-150)).toBe('-$1.50') })
  it('parses money', () => {
    expect(parseMoneyToCents('$1,234.50')).toBe(123450); expect(parseMoneyToCents('abc')).toBeNull()
    expect(parseMoneyToCents('')).toBeNull(); expect(parseMoneyToCents('12')).toBe(1200); expect(parseMoneyToCents('(5.00)')).toBeNull()
  })
  it('shows worked hours to at most 1 decimal', () => {
    expect(formatHoursShort(112.3333)).toBe('112.3'); expect(formatHoursShort(1.5)).toBe('1.5'); expect(formatHoursShort(3)).toBe('3')
    expect(formatHoursShort(0.04)).toBe('0'); expect(formatHoursShort(-0.04)).toBe('0'); expect(formatHoursShort(-6.24)).toBe('-6.2')
  })
  it('formats hours', () => { expect(formatHours(1.65)).toBe('1.65'); expect(formatHours(0.07 * 3)).toBe('0.21'); expect(formatHours(2)).toBe('2') })
  it('formats unit cost', () => { expect(formatUnitCost(18.5)).toBe('$0.185'); expect(formatUnitCost(18950)).toBe('$189.50') })
  it('parses unit cost', () => { expect(parseUnitCostToCents('0.185')).toBe(18.5) })
  it('formats basis points', () => { expect(formatBp(2606)).toBe('26.06%'); expect(formatBp(null)).toBe('–') })
  it('rounds to a column scale, half away from zero, ignoring float noise', () => {
    expect(roundToScale(2.555, 2)).toBe(2.56); expect(roundToScale(-2.555, 2)).toBe(-2.56)
    expect(roundToScale(2.5, 0)).toBe(3); expect(roundToScale(-2.5, 0)).toBe(-3)
    expect(roundToScale(0.12345, 4)).toBe(0.1235); expect(roundToScale(1.005, 2)).toBe(1.01); expect(roundToScale(7, 3)).toBe(7)
  })
  it('takes a labour difficulty only inside the database range (above 0, up to 5, two decimals)', () => {
    expect(parseDifficulty('1.25')).toBe(1.25); expect(parseDifficulty(' 5 ')).toBe(5); expect(parseDifficulty('0.01')).toBe(0.01)
    expect(parseDifficulty('1.255')).toBe(1.26)
    for (const bad of ['0', '-1', '25', '5.01', '0.004', '', ' ', 'abc', '1,5']) expect(parseDifficulty(bad)).toBeNull()
  })
  it('parses percent', () => { expect(parsePercentToBp('8.25')).toBe(825); expect(parsePercentToBp('8.25%')).toBe(825) })

  it('parses plain numbers typed the usual ways: .25, 1,000, 1,234.50', () => {
    expect(parseNumber('.25')).toBe(0.25); expect(parseNumber('.185')).toBe(0.185); expect(parseNumber('-.5')).toBe(-0.5)
    expect(parseNumber('1,000')).toBe(1000); expect(parseNumber('1,234.50')).toBe(1234.5); expect(parseNumber(' 12 ')).toBe(12)
    for (const bad of ['abc', '1,2,3', '12,34', '.', '-', '', '1.2.3', '1e3']) expect(parseNumber(bad)).toBeNull()
  })
  it('accepts a leading dot and thousands separators in money, unit cost and percent; refuses misplaced commas', () => {
    expect(parseMoneyToCents('.25')).toBe(25); expect(parseMoneyToCents('1,000')).toBe(100000); expect(parseMoneyToCents('1,2,3')).toBeNull()
    expect(parseUnitCostToCents('.185')).toBe(18.5); expect(parseUnitCostToCents('$1,234.50')).toBe(123450); expect(parseUnitCostToCents('1,2,3')).toBeNull()
    expect(parsePercentToBp('.5')).toBe(50); expect(parsePercentToBp('abc')).toBeNull()
  })
  it('reads back every formatted value, so re-confirming a cell never fails', () => {
    expect(parseMoneyToCents(formatCents(-150))).toBe(-150); expect(parseMoneyToCents(formatCents(123456789))).toBe(123456789)
    expect(parseUnitCostToCents(formatUnitCost(-18.5))).toBe(-18.5); expect(parseUnitCostToCents(formatUnitCost(1234567.5))).toBe(1234567.5)
    expect(parsePercentToBp(formatBp(2606))).toBe(2606); expect(parsePercentToBp(formatBp(-50))).toBe(-50)
  })

  it('takes a line waste from 0 to 100 percent and refuses anything else', () => {
    expect(parseWasteBp('0')).toBe(0)
    expect(parseWasteBp('12.5%')).toBe(1250)
    expect(parseWasteBp('100')).toBe(10000)
    for (const bad of ['-1', '100.01', '250', 'abc']) expect(parseWasteBp(bad)).toBeNull()
  })
  it('parses labor typed as hours or minutes', () => {
    const cases: [string, number][] = [
      ['1.5', 1.5], ['1.5h', 1.5], ['1.5 hrs', 1.5], ['15m', 0.25], ['15 min', 0.25], ['15 mins', 0.25], ['15 minutes', 0.25],
      [':15', 0.25], ['1h 30m', 1.5], ['10m', 0.1667], ['0', 0], ['10 min', 0.1667], ['0.5 min', 0.0083],
    ]
    for (const [text, hours] of cases) expect(parseLabourHours(text), text).toBe(hours)
    for (const bad of ['abc', '-5m', '-1', '', 'm', '1.5 x']) expect(parseLabourHours(bad), bad).toBeNull()
  })
  it('shows labor per unit in minutes under an hour', () => {
    expect(formatLabourPerUnit(0.25)).toBe('15 min'); expect(formatLabourPerUnit(0.1667)).toBe('10 min')
    expect(formatLabourPerUnit(0.0083)).toBe('0.5 min'); expect(formatLabourPerUnit(1.5)).toBe('1.5 h'); expect(formatLabourPerUnit(0)).toBe('0')
    expect(formatLabourPerUnit(1)).toBe('1 h')
  })
  it('shows labor per unit exactly enough that it parses back unchanged (a grid edit opened and closed)', () => {
    expect(formatLabourPerUnit(0.0025)).toBe('0.15 min'); expect(formatLabourPerUnit(0.123)).toBe('7.38 min')
    for (const h of [0.0001, 0.0025, 0.004, 0.0125, 0.0833, 0.123, 0.1667, 0.25, 0.9999, 1.2345, 12.5]) {
      expect(parseLabourHours(formatLabourPerUnit(h))).toBe(h)
    }
    for (let i = 1; i < 10000; i++) expect(parseLabourHours(formatLabourPerUnit(i / 10000))).toBe(i / 10000)
  })
})
