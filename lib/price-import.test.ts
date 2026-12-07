import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guessColumns, normPart, planPriceImport, readPriceFile } from './price-import'
import type { VendorPriceRow } from './vendor-prices'

const SUPPLIER_ID = 's-wesco'

const items = [
  { id: 'i-cam', name: 'Dome camera', part_number: 'DS2CD2143', manufacturer: 'Hikvision', msrp_cents: null },
  { id: 'i-dup1', name: 'Patch cable 3ft', part_number: 'PC-3', manufacturer: 'Belden', msrp_cents: null },
  { id: 'i-dup2', name: 'Patch cable 3ft shielded', part_number: 'PC-3', manufacturer: 'Panduit', msrp_cents: null },
  { id: 'i-nvr', name: '16ch NVR', part_number: 'NVR-16', manufacturer: 'Hanwha', msrp_cents: null },
  { id: 'i-same', name: 'Keystone jack', part_number: 'KJ-6A', manufacturer: 'Panduit', msrp_cents: null },
]

const existingPrices: VendorPriceRow[] = [
  {
    item_id: 'i-cam',
    supplier_id: SUPPLIER_ID,
    unit_cost_cents: 13500,
    vendor_part_number: 'WS-CAM-1',
    updated_at: '2026-11-01T00:00:00Z',
    price_requested_at: null,
  },
  {
    item_id: 'i-same',
    supplier_id: SUPPLIER_ID,
    unit_cost_cents: 450,
    vendor_part_number: 'WS-KJ',
    updated_at: '2026-11-01T00:00:00Z',
    price_requested_at: null,
  },
]

const CSV_FIXTURE = [
  'Manufacturer,Mfg Part #,ADI SKU,List Price,Dealer Price',
  'Hikvision,DS-2CD-2143,WS-CAM-1,"$299.00","$1,234.50"',
  'Belden,PC-3,WS-PC3,"$5.00","$3.50"',
  'Unknown,NO-SUCH-PART,WS-NOPE,"$10.00","$8.00"',
  'Hanwha,NVR-16,WS-NVR16,"$900.00",""',
  'Hanwha,NVR-16,WS-NVR16,"$900.00","$500.00"',
  'Hanwha,NVR-16,WS-NVR16,"$900.00","$475.00"',
  'Panduit,KJ-6A,WS-KJ,"$6.00","$4.50"',
].join('\n')

describe('price-import', () => {
  it('guesses columns and prefers Dealer Price over List Price', () => {
    const { headers } = readPriceFile(CSV_FIXTURE)
    const guessed = guessColumns(headers)
    expect(guessed.cost).toBe('Dealer Price')
    expect(guessed.part).toBe('Mfg Part #')
    expect(guessed.vendorPart).toBe('ADI SKU')
    expect(guessed.manufacturer).toBe('Manufacturer')
  })

  it('normalizes part numbers by uppercasing and removing spaces and dashes', () => {
    expect(normPart('ds-2cd 2143')).toBe('DS2CD2143')
  })

  it('plans matches, dashes, commas, unknown, ambiguous, blank cost, duplicates, and unchanged', () => {
    const { rows } = readPriceFile(CSV_FIXTURE)
    const cols = { part: 'Mfg Part #', cost: 'Dealer Price', vendorPart: 'ADI SKU' }
    const plan = planPriceImport(rows, cols, SUPPLIER_ID, items, existingPrices)

    // DS-2CD-2143 matches i-cam (cost $1,234.50 = 123450 cents, before 13500)
    const cam = plan.changes.find((c) => c.itemId === 'i-cam')
    expect(cam).toEqual({
      itemId: 'i-cam',
      itemName: 'Dome camera',
      unitCostCents: 123450,
      vendorPartNumber: 'WS-CAM-1',
      beforeCents: 13500,
    })

    // PC-3 without manufacturer mapping is ambiguous (2 items)
    expect(plan.ambiguous).toHaveLength(1)
    expect(plan.ambiguous[0]?.part).toBe('PC-3')
    expect(plan.ambiguous[0]?.count).toBe(2)

    // NO-SUCH-PART is unmatched and produces no change
    expect(plan.unmatched).toHaveLength(1)
    expect(plan.unmatched[0]?.part).toBe('NO-SUCH-PART')
    expect(plan.changes.some((c) => c.vendorPartNumber === 'WS-NOPE')).toBe(false)

    // Blank cost is bad ("No cost"), and repeated NVR-16 keeps last ($475.00) and marks earlier "Repeated in file"
    expect(plan.bad.map((b) => b.reason)).toEqual(['No cost', 'Repeated in file'])
    const nvr = plan.changes.find((c) => c.itemId === 'i-nvr')
    expect(nvr).toEqual({
      itemId: 'i-nvr',
      itemName: '16ch NVR',
      unitCostCents: 47500,
      vendorPartNumber: 'WS-NVR16',
      beforeCents: null,
    })

    // Added = 1 (i-nvr), unchanged = 1 (i-same), total changes = 2 (i-cam + i-nvr)
    expect(plan.added).toBe(1)
    expect(plan.unchanged).toBe(1)
    expect(plan.changes).toHaveLength(2)
  })

  it('disambiguates matching parts when manufacturer column is mapped', () => {
    const { rows } = readPriceFile(CSV_FIXTURE)
    const cols = { part: 'Mfg Part #', cost: 'Dealer Price', vendorPart: 'ADI SKU', manufacturer: 'Manufacturer' }
    const plan = planPriceImport(rows, cols, SUPPLIER_ID, items, existingPrices)
    expect(plan.ambiguous).toHaveLength(0)
    expect(plan.changes.find((c) => c.itemId === 'i-dup1')?.unitCostCents).toBe(350)
  })

  it('matches by existing vendor part number before manufacturer part number', () => {
    const rows = [{ Part: 'TOTALLY-DIFFERENT', SKU: 'ws-cam-1', Cost: '$140.00' }]
    const plan = planPriceImport(
      rows,
      { part: 'Part', cost: 'Cost', vendorPart: 'SKU' },
      SUPPLIER_ID,
      items,
      existingPrices,
    )
    expect(plan.changes).toHaveLength(1)
    expect(plan.changes[0]?.itemId).toBe('i-cam')
    expect(plan.changes[0]?.unitCostCents).toBe(14000)
  })

  it('reports non-numeric costs as bad ("Cost not a number")', () => {
    const rows = [{ Part: 'NVR-16', Cost: 'CALL' }]
    const plan = planPriceImport(rows, { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, items, [])
    expect(plan.bad).toEqual([{ row: 1, reason: 'Cost not a number' }])
    expect(plan.changes).toHaveLength(0)
  })

  it('refuses a European or malformed cost instead of misreading it, and still reads "$1,250.50"', () => {
    const rows = [{ Part: 'NVR-16', Cost: '12,50' }, { Part: 'KJ-6A', Cost: '1,2,3' }, { Part: 'DS2CD2143', Cost: '$1,250.50' }]
    const plan = planPriceImport(rows, { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, items, [])
    expect(plan.bad).toEqual([{ row: 1, reason: 'Cost not a number' }, { row: 2, reason: 'Cost not a number' }])
    expect(plan.changes.map((c) => c.unitCostCents)).toEqual([125050])
  })

  describe('MSRP (list price, reference only)', () => {
    it('guesses a list, MSRP or retail column as msrp and never as cost', () => {
      expect(guessColumns(['Part', 'List Price', 'Dealer Price'])).toMatchObject({ cost: 'Dealer Price', msrp: 'List Price' })
      expect(guessColumns(['Part', 'MSRP', 'Price'])).toMatchObject({ cost: 'Price', msrp: 'MSRP' })
      const onlyRetail = guessColumns(['Part', 'Retail Price'])
      expect(onlyRetail.msrp).toBe('Retail Price')
      expect(onlyRetail.cost).toBeUndefined()
      expect(guessColumns(['Part', 'Cost']).msrp).toBeUndefined()
    })

    const msrpItems = [
      { id: 'i-cam', name: 'Dome camera', part_number: 'DS2CD2143', manufacturer: 'Hikvision', msrp_cents: 29900 },
      { id: 'i-nvr', name: '16ch NVR', part_number: 'NVR-16', manufacturer: 'Hanwha', msrp_cents: 50000 },
      { id: 'i-same', name: 'Keystone jack', part_number: 'KJ-6A', manufacturer: 'Panduit', msrp_cents: null },
    ]
    const rows = [
      { Part: 'DS2CD2143', Cost: '$135.00', List: '$299.00' }, // MSRP the same: no update
      { Part: 'NVR-16', Cost: '$475.00', List: '$1,240.00' }, // MSRP changed
      { Part: 'KJ-6A', Cost: '$4.50', List: '' }, // blank MSRP: left as it is
    ]

    it('maps the msrp column to msrp updates, never into the cost', () => {
      const plan = planPriceImport(rows, { part: 'Part', cost: 'Cost', msrp: 'List' }, SUPPLIER_ID, msrpItems, existingPrices)
      expect(plan.msrp).toEqual([{ itemId: 'i-nvr', msrpCents: 124000 }])
      expect(plan.changes.find((c) => c.itemId === 'i-nvr')?.unitCostCents).toBe(47500)
    })

    it('updates an MSRP even when the cost is unchanged', () => {
      const plan = planPriceImport([{ Part: 'KJ-6A', Cost: '$4.50', List: '$6.00' }], { part: 'Part', cost: 'Cost', msrp: 'List' },
        SUPPLIER_ID, msrpItems, existingPrices)
      expect(plan.changes).toHaveLength(0)
      expect(plan.unchanged).toBe(1)
      expect(plan.msrp).toEqual([{ itemId: 'i-same', msrpCents: 600 }])
    })

    it('leaves every MSRP unchanged when no msrp column is mapped (missing or cleared)', () => {
      const plan = planPriceImport(rows, { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, msrpItems, existingPrices)
      expect(plan.msrp).toEqual([])
    })

    it('ignores an unreadable or negative MSRP instead of saving it', () => {
      const plan = planPriceImport([{ Part: 'NVR-16', Cost: '$475.00', List: 'CALL' }, { Part: 'KJ-6A', Cost: '$4.50', List: '-$1.00' }],
        { part: 'Part', cost: 'Cost', msrp: 'List' }, SUPPLIER_ID, msrpItems, existingPrices)
      expect(plan.msrp).toEqual([])
      expect(plan.changes.map((c) => c.itemId)).toEqual(['i-nvr'])
    })
  })

  it('does not reference estimate anywhere in lib/price-import.ts', () => {
    const src = readFileSync(resolve(__dirname, 'price-import.ts'), 'utf8')
    expect(src).not.toMatch(/estimate/i)
  })
})
