import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { formatCents, formatUnitCost } from '@/lib/money'

// Office-only: renders a Purchase Order PDF via @react-pdf/renderer (shared with lib/proposal-pdf.tsx).
export interface PoPdfData {
  company: { name: string; address: string; phone: string; email: string }
  poNumber: string
  date: string
  vendor: { name: string; email: string }
  job: { label: string; title: string; customerName: string }
  shipTo: string
  expectedDate: string | null
  notes: string
  lines: {
    manufacturer: string
    partNumber: string
    description: string
    quantity: number
    unit: string
    unitCostCents: number | null   // null: no cost entered, printed blank
    extCents: number | null
  }[]
  totalCents: number
}

const st = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 50, paddingHorizontal: 44, fontSize: 9.5, fontFamily: 'Helvetica', color: '#171717' },
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  bold: { fontFamily: 'Helvetica-Bold' },
  metaGrid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14, gap: 16 },
  metaCol: { flex: 1 },
  label: { fontSize: 8, color: '#525252', marginBottom: 2 },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: 1, borderBottomColor: '#171717', paddingVertical: 4, fontFamily: 'Helvetica-Bold', backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: 0.5, borderBottomColor: '#d4d4d4', paddingVertical: 4 },
  mfg: { width: 72, flexShrink: 0, paddingRight: 6 },
  part: { width: 82, flexShrink: 0, paddingRight: 6 },
  desc: { flex: 1, minWidth: 0, paddingRight: 8 },
  qty: { width: 38, flexShrink: 0, textAlign: 'right' },
  unit: { width: 34, flexShrink: 0, paddingLeft: 6 },
  price: { width: 66, flexShrink: 0, textAlign: 'right' },
  totals: { alignSelf: 'flex-end', width: 190, marginTop: 10 },
  tot: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  notes: { marginTop: 14, paddingTop: 8, borderTopWidth: 0.5, borderTopColor: '#d4d4d4' },
  foot: { position: 'absolute', bottom: 24, left: 0, right: 0, textAlign: 'center', fontSize: 8, color: '#525252' },
})

export function poPdfDocument(d: PoPdfData) {
  const logo = readFileSync(join(process.cwd(), 'public', 'logo.png'))
  return (
    <Document title={`Purchase Order ${d.poNumber}`} author={d.company.name}>
      <Page size="LETTER" style={st.page}>
        <View style={st.head}>
          <View>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop */}
            <Image src={{ data: logo, format: 'png' }} style={{ width: 185, height: 22, marginBottom: 6 }} />
            <Text style={st.bold}>{d.company.name}</Text>
            {d.company.address ? <Text>{d.company.address}</Text> : null}
            {d.company.phone ? <Text>{d.company.phone}</Text> : null}
            {d.company.email ? <Text>{d.company.email}</Text> : null}
          </View>
          <View style={{ textAlign: 'right' }}>
            <Text style={{ fontSize: 13, fontFamily: 'Helvetica-Bold' }}>{`Purchase Order ${d.poNumber}`}</Text>
            <Text>{d.date}</Text>
            {d.expectedDate ? <Text>{`Needed by: ${d.expectedDate}`}</Text> : null}
          </View>
        </View>

        <View style={st.metaGrid}>
          <View style={st.metaCol}>
            <Text style={st.label}>Vendor</Text>
            <Text style={st.bold}>{d.vendor.name}</Text>
            {d.vendor.email ? <Text>{d.vendor.email}</Text> : null}
          </View>
          <View style={st.metaCol}>
            <Text style={st.label}>Ship to</Text>
            <Text style={st.bold}>{d.shipTo}</Text>
            <Text>{`Job: ${d.job.label}${d.job.title ? ` — ${d.job.title}` : ''}`}</Text>
            {d.job.customerName ? <Text>{d.job.customerName}</Text> : null}
          </View>
        </View>

        <View style={st.headRow} fixed>
          <Text style={st.mfg}>Mfg</Text>
          <Text style={st.part}>Part #</Text>
          <Text style={st.desc}>Description</Text>
          <Text style={st.qty}>Qty</Text>
          <Text style={st.unit}>Unit</Text>
          <Text style={st.price}>Unit cost</Text>
          <Text style={st.price}>Ext</Text>
        </View>

        {d.lines.map((l, idx) => (
          <View key={idx} style={st.row} wrap={false}>
            <Text style={st.mfg}>{l.manufacturer}</Text>
            <Text style={st.part}>{l.partNumber}</Text>
            <Text style={st.desc}>{l.description}</Text>
            <Text style={st.qty}>{String(l.quantity)}</Text>
            <Text style={st.unit}>{l.unit}</Text>
            <Text style={st.price}>{l.unitCostCents === null ? '' : formatUnitCost(l.unitCostCents)}</Text>
            <Text style={st.price}>{l.extCents === null ? '' : formatCents(l.extCents)}</Text>
          </View>
        ))}

        <View style={st.totals} wrap={false}>
          <View style={[st.tot, st.bold]}>
            <Text>Total</Text>
            <Text>{formatCents(d.totalCents)}</Text>
          </View>
        </View>

        {d.notes ? (
          <View style={st.notes} wrap={false}>
            <Text style={st.label}>Notes</Text>
            <Text>{d.notes}</Text>
          </View>
        ) : null}

        <Text fixed style={st.foot} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  )
}

export const renderPoPdf = (d: PoPdfData): Promise<Buffer> => renderToBuffer(poPdfDocument(d))
