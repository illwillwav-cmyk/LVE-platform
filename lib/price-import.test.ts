import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guessColumns, normPart, pickImport, planPriceImport, readPriceFile } from './price-import'
import type { VendorPriceRow } from './vendor-prices'

const SUPPLIER_ID = 's-wesco'

// Count items with no catalogue cost unless a test says otherwise.
const item = (i: { id: string; name: string; part_number: string; manufacturer: string; msrp_cents: number | null }) =>
  ({ package_feet: null, measure: 'count' as const, unit_cost_cents: 0, ...i })

const items = [
  { id: 'i-cam', name: 'Dome camera', part_number: 'DS2CD2143', manufacturer: 'Hikvision', msrp_cents: null },
  { id: 'i-dup1', name: 'Patch cable 3ft', part_number: 'PC-3', manufacturer: 'Belden', msrp_cents: null },
  { id: 'i-dup2', name: 'Patch cable 3ft shielded', part_number: 'PC-3', manufacturer: 'Panduit', msrp_cents: null },
  { id: 'i-nvr', name: '16ch NVR', part_number: 'NVR-16', manufacturer: 'Hanwha', msrp_cents: null },
  { id: 'i-same', name: 'Keystone jack', part_number: 'KJ-6A', manufacturer: 'Panduit', msrp_cents: null },
].map(item)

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
      boxCents: null,
      bigMove: true, // $135 -> $1,234.50 is more than 3x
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
      boxCents: null,
      bigMove: false,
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
    ].map(item)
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

  describe('cable sold by the box', () => {
    const cable = item({ id: 'i-cat6', name: 'Cat6 plenum', part_number: 'CAT6-P', manufacturer: 'Belden', msrp_cents: null })
    const perFoot = { ...cable, measure: 'length' as const, package_feet: 1000, unit_cost_cents: 9.5 }
    const price = (cents: number): VendorPriceRow => ({ item_id: 'i-cat6', supplier_id: SUPPLIER_ID, unit_cost_cents: cents,
      vendor_part_number: null, updated_at: '2026-11-01T00:00:00Z', price_requested_at: null })

    it('divides a box price by the feet per box for a per-foot item and keeps the box price for the preview', () => {
      const plan = planPriceImport([{ Part: 'CAT6-P', Cost: '$97.49' }], { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, [perFoot], [price(9.5)])
      expect(plan.changes).toEqual([{ itemId: 'i-cat6', itemName: 'Cat6 plenum', unitCostCents: 9.749, vendorPartNumber: null,
        beforeCents: 9.5, boxCents: 9749, bigMove: false }])
    })

    it('leaves a count item priced as the sheet says', () => {
      const plan = planPriceImport([{ Part: 'CAT6-P', Cost: '$97.49' }], { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, [cable], [])
      expect(plan.changes[0]).toMatchObject({ unitCostCents: 9749, boxCents: null })
    })

    it('flags a price more than 3x up or down (against the vendor price, else the catalogue cost) and sorts those first', () => {
      const cam = item({ id: 'i-cam', name: 'Dome camera', part_number: 'CAM', manufacturer: 'Hik', msrp_cents: null })
      const jack = { ...item({ id: 'i-jack', name: 'Jack', part_number: 'JACK', manufacturer: 'Panduit', msrp_cents: null }), unit_cost_cents: 400 }
      const nvr = item({ id: 'i-nvr', name: 'NVR', part_number: 'NVR', manufacturer: 'Hanwha', msrp_cents: null })
      const lens = item({ id: 'i-lens', name: 'Lens', part_number: 'LENS', manufacturer: 'Hik', msrp_cents: null })
      const prices: VendorPriceRow[] = [
        { ...price(10000), item_id: 'i-cam' },
        { ...price(1000), item_id: 'i-lens' },
        { ...price(0), item_id: 'i-nvr' },
      ]
      // the box case without feet per box set: a per-foot cable at 9.5 cents getting $97.49 is 1000x
      const unboxed = { ...perFoot, package_feet: null }
      const rows = [
        { Part: 'CAM', Cost: '$300.00' }, // exactly 3x: fine
        { Part: 'LENS', Cost: '$3.00' }, // 1/3.33: flagged
        { Part: 'NVR', Cost: '$500.00' }, // was $0: nothing to compare with
        { Part: 'JACK', Cost: '$40.00' }, // new vendor price, 10x the catalogue cost: flagged
        { Part: 'CAT6-P', Cost: '$97.49' }, // flagged
      ]
      const plan = planPriceImport(rows, { part: 'Part', cost: 'Cost' }, SUPPLIER_ID, [cam, lens, nvr, jack, unboxed], prices)
      expect(plan.changes.map((c) => [c.itemId, c.bigMove])).toEqual([
        ['i-lens', true], ['i-jack', true], ['i-cat6', true], ['i-cam', false], ['i-nvr', false],
      ])
    })
  })

  describe('MSRP follows the row', () => {
    const SUP = SUPPLIER_ID
    const vp = (item_id: string, cents: number): VendorPriceRow => ({ item_id, supplier_id: SUP, unit_cost_cents: cents,
      vendor_part_number: null, updated_at: '2026-11-01T00:00:00Z', price_requested_at: null })

    it('divides a box MSRP to per foot like the cost, in whole cents', () => {
      const cable = { ...item({ id: 'i-cat6', name: 'Cat6', part_number: 'CAT6-P', manufacturer: 'Belden', msrp_cents: null }),
        measure: 'length' as const, package_feet: 1000, unit_cost_cents: 9.5 }
      const plan = planPriceImport([{ Part: 'CAT6-P', Cost: '$97.49', List: '$129.99' }], { part: 'Part', cost: 'Cost', msrp: 'List' },
        SUP, [cable], [vp('i-cat6', 9.5)])
      expect(plan.msrp).toEqual([{ itemId: 'i-cat6', msrpCents: 13 }])
    })

    it('applies only ticked changes and their MSRP; an MSRP on an unchanged-cost row still applies', () => {
      const items = [
        { id: 'i-big', name: 'Big', part_number: 'BIG', manufacturer: 'A', msrp_cents: null },
        { id: 'i-off', name: 'Off', part_number: 'OFF', manufacturer: 'A', msrp_cents: null },
        { id: 'i-on', name: 'On', part_number: 'ON', manufacturer: 'A', msrp_cents: null },
        { id: 'i-same', name: 'Same', part_number: 'SAME', manufacturer: 'A', msrp_cents: null },
      ].map(item)
      const plan = planPriceImport([
        { Part: 'BIG', Cost: '$100.00', List: '$1.00' }, // 10x: unticked by default
        { Part: 'OFF', Cost: '$2.00', List: '$2.00' }, // the office unticks it
        { Part: 'ON', Cost: '$3.00', List: '$3.00' },
        { Part: 'SAME', Cost: '$4.00', List: '$4.00' }, // cost unchanged, no row to tick
      ], { part: 'Part', cost: 'Cost', msrp: 'List' }, SUP, items,
      [vp('i-big', 1000), vp('i-off', 100), vp('i-on', 100), vp('i-same', 400)])
      const picked = pickImport(plan, new Set(['i-off']))
      expect(picked.changes.map((c) => c.itemId)).toEqual(['i-on'])
      expect(picked.msrp.map((m) => m.itemId)).toEqual(['i-on', 'i-same'])
      expect(pickImport(plan, new Set(['i-big'])).msrp.map((m) => m.itemId)).toEqual(['i-big', 'i-off', 'i-on', 'i-same'])
    })
  })

  it('does not reference estimate anywhere in lib/price-import.ts', () => {
    const src = readFileSync(resolve(__dirname, 'price-import.ts'), 'utf8')
    expect(src).not.toMatch(/estimate/i)
  })
})
