import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import type { Bom, BomRow } from '@/lib/bom'
import { summaryRows, type EstimateData } from '@/lib/estimate-data'
import { formatCents } from '@/lib/money'
import { assemblyUnit, type EstimateTotals } from '@/lib/pricing'

const MONEY = '$#,##0.00'
const UNIT_MONEY = '$#,##0.00##'
const PERCENT = '0.00%'
const dollars = (cents: number) => cents / 100
const margin = (bp: number | null) => (bp === null ? null : bp / 10000)
// Hours are float sums: trim to the stored 4 decimals.
const hours = (h: number) => Number(h.toFixed(4))

// Brand palette
const NAVY = 'FF1B365D'
const RED = 'FFC8102E'
const ICE = 'FFEEF2F7'
const ZEBRA = 'FFF8FAFC'
const TOTAL_BG = 'FFE2E8F0'
const VENDOR_BG = 'FFDCE6F2'
const BORDER_HEX = 'FFCBD5E1'
const TEXT_DARK = 'FF0F172A'
const TEXT_MUTED = 'FF475569'
const WHITE = 'FFFFFFFF'

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: BORDER_HEX } },
  bottom: { style: 'thin', color: { argb: BORDER_HEX } },
  left: { style: 'thin', color: { argb: BORDER_HEX } },
  right: { style: 'thin', color: { argb: BORDER_HEX } },
}

export interface WorkbookMeta {
  companyName?: string
  companyAddress?: string
  companyPhone?: string
  companyEmail?: string
  jobNumber?: string | null
}

let cachedLogoBase64: string | null | undefined
function getLogoBase64(): string | null {
  if (cachedLogoBase64 !== undefined) return cachedLogoBase64
  try {
    const buf = readFileSync(join(process.cwd(), 'public', 'logo.png'))
    cachedLogoBase64 = buf.toString('base64')
  } catch {
    cachedLogoBase64 = null
  }
  return cachedLogoBase64
}

function siteAddressOf(d: EstimateData): string {
  const p = d.estimate.property
  if (!p) return ''
  return [p.street1, p.street2, p.city, p.province, p.postal_code].filter(Boolean).join(', ')
}

function customerOf(d: EstimateData): string {
  const c = d.estimate.customer
  if (!c) return ''
  if (c.company_name && c.name && c.company_name !== c.name) return `${c.company_name} (${c.name})`
  return c.company_name || c.name || ''
}

function addBrandHeader(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  docTitle: string,
  d: EstimateData,
  meta: WorkbookMeta,
  colCount: number,
) {
  ws.views = [{ showGridLines: true }]
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
  }

  const companyName = meta.companyName?.trim() || 'Your Company'
  const contactLine = [meta.companyPhone, meta.companyEmail].filter(Boolean).join('  ·  ')
  const addressLine = meta.companyAddress?.replace(/\s*\n\s*/g, ', ').trim() || ''

  // Rows 1-2: Logo on left, Navy document title banner on right, Red accent underline
  const r1 = ws.addRow([])
  const r2 = ws.addRow([])
  r1.height = 24
  r2.height = 20

  const splitCol = Math.max(3, Math.ceil(colCount / 2))
  ws.mergeCells(1, 1, 2, splitCol - 1)
  ws.mergeCells(1, splitCol, 1, colCount)
  ws.mergeCells(2, splitCol, 2, colCount)

  const logoB64 = getLogoBase64()
  if (logoB64) {
    const imgId = wb.addImage({ base64: logoB64, extension: 'png' })
    ws.addImage(imgId, {
      tl: { col: 0.15, row: 0.2 },
      ext: { width: 225, height: 27 },
      editAs: 'oneCell',
    })
  } else {
    const c = ws.getCell(1, 1)
    c.value = companyName
    c.font = { name: 'Calibri', size: 15, bold: true, color: { argb: NAVY } }
    c.alignment = { vertical: 'middle', horizontal: 'left' }
  }

  const titleCell = ws.getCell(1, splitCol)
  titleCell.value = docTitle
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: WHITE } }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 }

  const subCell = ws.getCell(2, splitCol)
  subCell.value = contactLine ? `${companyName}  ·  ${contactLine}` : companyName
  subCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: WHITE } }
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  subCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 }

  for (let col = 1; col <= colCount; col++) {
    ws.getCell(2, col).border = { bottom: { style: 'medium', color: { argb: RED } } }
  }

  // Rows 3-6: Structured Job & Estimate Info block (plain string values, never formulas)
  const e = d.estimate
  const estLabel = e.is_template ? 'Template' : `E-${e.estimate_number}`
  const rightLabelCol = Math.max(4, Math.min(colCount - 1, Math.ceil(colCount / 2) + 1))
  const leftValEnd = rightLabelCol - 1
  const infoPairs: [string, string, string, string][] = [
    ['Estimate', `${estLabel} (v${d.version.version_no})`, 'Job #', meta.jobNumber || '—'],
    ['Project / Title', e.title, 'Status', e.status ? e.status.charAt(0).toUpperCase() + e.status.slice(1) : ''],
    ['Customer', customerOf(d), 'Accepted', e.accepted_at ? `${e.accepted_at.slice(0, 16).replace('T', ' ')} UTC` : '—'],
    ['Site Address', siteAddressOf(d) || '—', 'Company', addressLine || companyName],
  ]

  for (const [lk, lv, rk, rv] of infoPairs) {
    const row = ws.addRow([])
    row.height = 19
    const rn = row.number
    if (leftValEnd > 2) ws.mergeCells(rn, 2, rn, leftValEnd)
    if (colCount > rightLabelCol + 1) ws.mergeCells(rn, rightLabelCol + 1, rn, colCount)

    const cLk = ws.getCell(rn, 1)
    cLk.value = lk
    cLk.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: NAVY } }
    cLk.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }

    const cLv = ws.getCell(rn, 2)
    cLv.value = lv
    cLv.font = { name: 'Calibri', size: 10, color: { argb: TEXT_DARK } }
    cLv.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }

    const cRk = ws.getCell(rn, rightLabelCol)
    cRk.value = rk
    cRk.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: NAVY } }
    cRk.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }

    const cRv = ws.getCell(rn, rightLabelCol + 1)
    cRv.value = rv
    cRv.font = { name: 'Calibri', size: 10, color: { argb: TEXT_DARK } }
    cRv.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }

    for (let col = 1; col <= colCount; col++) {
      const cell = ws.getCell(rn, col)
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ICE } }
      cell.border = THIN_BORDER
    }
  }

  // Blank spacer row
  const spacer = ws.addRow([])
  spacer.height = 8
}

function styleTableHeader(row: ExcelJS.Row, colCount: number, rightCols: number[] = []) {
  row.height = 24
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c)
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: WHITE } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
    cell.alignment = { vertical: 'middle', horizontal: rightCols.includes(c) ? 'right' : 'left', wrapText: true }
    cell.border = THIN_BORDER
  }
}

function styleDataRow(row: ExcelJS.Row, colCount: number, zebra: boolean, bold = false, bg?: string) {
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c)
    cell.font = { name: 'Calibri', size: 10, bold, color: { argb: TEXT_DARK } }
    if (bg) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
    } else if (zebra) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } }
    }
    cell.border = THIN_BORDER
  }
}

// Office-only workbook of values from lib/pricing.ts (no formulas). Text from users goes in as plain strings: ExcelJS stores a
// string as text even when it starts with = + - or @, and only an explicit { formula } object becomes a formula.
export async function buildEstimateWorkbook(d: EstimateData, totals: EstimateTotals, meta: WorkbookMeta = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = meta.companyName || 'Your Company'
  wb.created = new Date()

  // ── Sheet 1: Summary ──────────────────────────────────────────────
  const summary = wb.addWorksheet('Summary')
  summary.columns = [36, 15, 15, 10, 14, 15, 13, 12].map((width) => ({ width }))
  addBrandHeader(wb, summary, 'ESTIMATE SUMMARY', d, meta, 8)

  const sumHead = summary.addRow(['Section', 'Material cost', 'Labor cost', 'Hours', 'Overhead', 'Sell', 'Gross margin', 'Net margin'])
  styleTableHeader(sumHead, 8, [2, 3, 4, 5, 6, 7, 8])
  summary.views = [{ state: 'frozen', ySplit: sumHead.number, showGridLines: true }]

  let idx = 0
  for (const r of summaryRows(d, totals)) {
    const isTotalRow = r.label === 'Base total' || r.label === 'Tax' || r.label === 'Total'
    const row = summary.addRow(r.m
      ? [r.label, dollars(r.m.materialCostCents), dollars(r.m.labourCostCents), hours(r.m.labourHours), dollars(r.m.overheadCents), dollars(r.sellCents), margin(r.m.grossMarginBp), margin(r.m.marginBp)]
      : [r.label, null, null, null, null, dollars(r.sellCents), null, null])
    styleDataRow(row, 8, idx % 2 === 1, isTotalRow, isTotalRow ? TOTAL_BG : undefined)
    row.getCell(1).alignment = { wrapText: true, vertical: 'top' }
    for (const c of [2, 3, 5, 6]) row.getCell(c).numFmt = MONEY
    for (const c of [7, 8]) row.getCell(c).numFmt = PERCENT
    idx++
  }

  // ── Sheet 2: Lines ────────────────────────────────────────────────
  const lines = wb.addWorksheet('Lines')
  lines.columns = [28, 48, 8, 8, 12, 10, 14, 11, 13, 13, 13, 11, 10, 10].map((width) => ({ width }))
  addBrandHeader(wb, lines, 'ESTIMATE LINE ITEMS', d, meta, 14)

  const lineHead = lines.addRow(['Section', 'Description', 'Qty', 'Unit', 'Unit cost', 'Hrs/unit', 'Material cost', 'Labor hrs', 'Labor cost', 'Sell', 'Gross margin', 'Net margin', 'Waste %', 'Difficulty'])
  styleTableHeader(lineHead, 14, [3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  lines.views = [{ state: 'frozen', ySplit: lineHead.number, showGridLines: true }]

  const lineTotals = new Map(totals.sections.flatMap((s) => s.lines).map((l) => [l.id, l]))
  let lineIdx = 0
  for (const s of [...d.sections].sort((a, b) => a.sort_order - b.sort_order)) {
    for (const l of d.lines.filter((l) => l.section_id === s.id).sort((a, b) => a.sort_order - b.sort_order)) {
      const t = lineTotals.get(l.id)!
      const comps = d.components.filter((c) => c.line_id === l.id)
      const unit = l.assembly_id
        ? assemblyUnit(comps.map((c) => ({ quantityPer: c.quantity_per, unitCostCents: c.unit_cost_cents, labourHoursPerUnit: c.labour_hours_per_unit, labourClassId: c.labour_class_id })))
        : { unitCostCents: l.unit_cost_cents, labourHoursPerUnit: l.labour_hours_per_unit }
      const row = lines.addRow([
        s.name, l.description, l.quantity, l.unit, Number(dollars(unit.unitCostCents).toFixed(6)), hours(unit.labourHoursPerUnit),
        dollars(t.materialCostCents), hours(t.labourHours), dollars(t.labourCostCents), dollars(t.sellCents), margin(t.grossMarginBp), margin(t.marginBp),
        // The waste and difficulty the numbers were priced with: the line's own, else the bid's.
        (l.waste_bp ?? (l.measure === 'length' ? d.version.cable_waste_bp : d.version.material_waste_bp)) / 10000,
        l.labour_difficulty ?? d.version.labour_difficulty,
      ])
      styleDataRow(row, 14, lineIdx % 2 === 1)
      row.getCell(1).alignment = { wrapText: true, vertical: 'top' }
      row.getCell(2).alignment = { wrapText: true, vertical: 'top' }
      row.getCell(5).numFmt = UNIT_MONEY
      for (const c of [7, 9, 10]) row.getCell(c).numFmt = MONEY
      for (const c of [11, 12, 13]) row.getCell(c).numFmt = PERCENT
      lineIdx++
    }
  }
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}

function groupByVendor(rows: BomRow[]): { vendor: string; rows: BomRow[]; totalCents: number }[] {
  const map = new Map<string, BomRow[]>()
  for (const r of rows) {
    const key = r.vendor.trim() || 'Unassigned Vendor'
    const list = map.get(key)
    if (list) list.push(r)
    else map.set(key, [r])
  }
  return [...map.entries()].map(([vendor, list]) => ({
    vendor,
    rows: list,
    totalCents: list.reduce((s, r) => s + r.extendedCents, 0),
  }))
}

function safeSheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim() || 'Vendor').slice(0, 31)
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase())
    return base
  }
  for (let n = 2; n < 99; n++) {
    const suffix = ` (${n})`
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase())
      return candidate
    }
  }
  return `Vendor ${used.size + 1}`
}

// Office-only bill of materials (it holds cost) for an accepted estimate: divided up by vendor, branded, values only (no formulas).
export async function buildBomWorkbook(
  d: EstimateData,
  bom: Bom,
  companyOrMeta: string | WorkbookMeta,
  extraMeta: WorkbookMeta = {},
): Promise<Buffer> {
  const meta: WorkbookMeta = typeof companyOrMeta === 'string'
    ? { companyName: companyOrMeta, ...extraMeta }
    : { ...companyOrMeta, ...extraMeta }

  const wb = new ExcelJS.Workbook()
  wb.creator = meta.companyName || 'Your Company'
  wb.created = new Date()

  const groups = groupByVendor(bom.rows)
  const usedSheetNames = new Set<string>(['bom'])

  // ── Master Sheet: BOM (grouped by Vendor + Vendor Summary) ────────
  const ws = wb.addWorksheet('BOM')
  ws.columns = [18, 18, 18, 40, 8, 11, 13, 15, 28, 20].map((width) => ({ width }))
  addBrandHeader(wb, ws, 'BILL OF MATERIALS — BY VENDOR', d, meta, 10)

  // Vendor Summary mini-table when there are items
  if (groups.length > 0) {
    const vsHead = ws.addRow(['Vendor Summary', 'Line Items', 'Vendor Total'])
    styleTableHeader(vsHead, 3, [2, 3])
    groups.forEach((g, i) => {
      const r = ws.addRow([g.vendor, g.rows.length, dollars(g.totalCents)])
      styleDataRow(r, 3, i % 2 === 1)
      r.getCell(3).numFmt = MONEY
    })
    const vsTot = ws.addRow(['All Vendors Total', bom.rows.length, dollars(bom.totalCents)])
    styleDataRow(vsTot, 3, false, true, TOTAL_BG)
    vsTot.getCell(3).numFmt = MONEY
    const sp = ws.addRow([])
    sp.height = 8
  }

  const head = ws.addRow(['Vendor', 'Manufacturer', 'Part number', 'Description', 'Unit', 'Quantity', 'Unit cost', 'Extended cost', 'Used in', 'To order'])
  styleTableHeader(head, 10, [6, 7, 8])
  ws.views = [{ state: 'frozen', ySplit: head.number, showGridLines: true }]

  const formatMoneyCols = (row: ExcelJS.Row) => {
    row.getCell(7).numFmt = UNIT_MONEY
    row.getCell(8).numFmt = MONEY
  }

  for (const g of groups) {
    const banner = ws.addRow([`Vendor: ${g.vendor}`])
    banner.height = 22
    ws.mergeCells(banner.number, 1, banner.number, 10)
    const bCell = banner.getCell(1)
    bCell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: NAVY } }
    bCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VENDOR_BG } }
    bCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
    for (let c = 1; c <= 10; c++) banner.getCell(c).border = THIN_BORDER

    g.rows.forEach((r, idx) => {
      const row = ws.addRow([
        g.vendor, r.manufacturer, r.partNumber, r.description, r.unit,
        Number(r.quantity.toFixed(4)), Number(dollars(r.unitCostCents).toFixed(6)), dollars(r.extendedCents), r.usedIn.join(', '), r.toOrder || null,
      ])
      styleDataRow(row, 10, idx % 2 === 1)
      row.getCell(4).alignment = { wrapText: true, vertical: 'top' }
      row.getCell(9).alignment = { wrapText: true, vertical: 'top' }
      formatMoneyCols(row)
    })

    const sub = ws.addRow([`Subtotal — ${g.vendor}`, null, null, null, null, null, null, dollars(g.totalCents), null, null])
    styleDataRow(sub, 10, false, true, ICE)
    formatMoneyCols(sub)
  }

  const total = ws.addRow(['Total', null, null, null, null, null, null, dollars(bom.totalCents), null, null])
  styleDataRow(total, 10, false, true, TOTAL_BG)
  formatMoneyCols(total)

  const diff = bom.totalCents - bom.estimateMaterialCents
  const note = ws.addRow([diff === 0
    ? `Matches the estimate's material cost of ${formatCents(bom.estimateMaterialCents)}.`
    : `The estimate's material cost is ${formatCents(bom.estimateMaterialCents)}: ${formatCents(Math.abs(diff))} ${diff > 0 ? 'less' : 'more'} than this total, because the estimate rounds each line to the cent and this list rounds each part.`])
  note.getCell(1).font = { name: 'Calibri', size: 9, italic: true, color: { argb: TEXT_MUTED } }

  // ── Per-Vendor Branded Tabs (ready for individual vendor POs) ─────
  const hasNamedVendors = groups.some((g) => g.vendor !== 'Unassigned Vendor')
  if (hasNamedVendors || groups.length > 1) {
    for (const g of groups) {
      const tabName = safeSheetName(g.vendor, usedSheetNames)
      const vws = wb.addWorksheet(tabName)
      vws.columns = [18, 18, 42, 8, 11, 13, 15, 28, 20].map((width) => ({ width }))
      addBrandHeader(wb, vws, `VENDOR BOM — ${g.vendor.toUpperCase()}`, d, meta, 9)

      const vHead = vws.addRow(['Manufacturer', 'Part number', 'Description', 'Unit', 'Quantity', 'Unit cost', 'Extended cost', 'Used in', 'To order'])
      styleTableHeader(vHead, 9, [5, 6, 7])
      vws.views = [{ state: 'frozen', ySplit: vHead.number, showGridLines: true }]

      g.rows.forEach((r, idx) => {
        const row = vws.addRow([
          r.manufacturer, r.partNumber, r.description, r.unit,
          Number(r.quantity.toFixed(4)), Number(dollars(r.unitCostCents).toFixed(6)), dollars(r.extendedCents), r.usedIn.join(', '), r.toOrder || null,
        ])
        styleDataRow(row, 9, idx % 2 === 1)
        row.getCell(3).alignment = { wrapText: true, vertical: 'top' }
        row.getCell(8).alignment = { wrapText: true, vertical: 'top' }
        row.getCell(6).numFmt = UNIT_MONEY
        row.getCell(7).numFmt = MONEY
      })

      const vTot = vws.addRow([`${g.vendor} Total`, null, null, null, null, null, dollars(g.totalCents), null, null])
      styleDataRow(vTot, 9, false, true, TOTAL_BG)
      vTot.getCell(7).numFmt = MONEY
    }
  }

  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}
