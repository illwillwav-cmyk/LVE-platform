import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import type { ScheduleSection } from '@/lib/device-schedule'
import { companyHeader } from '@/lib/proposal-pdf'

// One of the three files that import @react-pdf/renderer (with lib/proposal-pdf.tsx and lib/po-pdf.tsx). Office and
// supervisor only: it imports the proposal's company header, so no tech screen may reach it (lib/tech.test.ts).
const st = StyleSheet.create({
  page: { paddingTop: 30, paddingBottom: 40, paddingHorizontal: 28, fontSize: 6.5, fontFamily: 'Helvetica', color: '#171717' },
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12, fontSize: 9 },
  h2: { fontSize: 10, fontFamily: 'Helvetica-Bold', marginTop: 12, marginBottom: 3 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#d4d4d4', paddingVertical: 2.5 },
  headRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#171717', paddingVertical: 2.5, fontFamily: 'Helvetica-Bold' },
  cell: { flex: 1, minWidth: 0, paddingRight: 3 },
  foot: { position: 'absolute', bottom: 18, left: 0, right: 0, textAlign: 'center', fontSize: 7, color: '#525252' },
})

export interface ScheduleMeta {
  siteName: string; jobLabel?: string; date: string
  company: { name: string; address: string; phone: string; email: string }
}

export function deviceSchedulePdfDocument(sections: ScheduleSection[], meta: ScheduleMeta) {
  const title = ['Device schedule', meta.jobLabel].filter(Boolean).join(' · ')
  return (
    <Document title={`${title} · ${meta.siteName}`} author={meta.company.name}>
      <Page size="LETTER" orientation="landscape" style={st.page}>
        <View style={st.head}>
          <View>{companyHeader(meta.company)}</View>
          <View style={{ textAlign: 'right' }}>
            <Text style={{ fontSize: 13, fontFamily: 'Helvetica-Bold' }}>{title}</Text>
            <Text>{meta.siteName}</Text>
            <Text>{meta.date}</Text>
          </View>
        </View>
        {sections.length === 0 ? <Text>No devices are recorded at this site.</Text> : null}
        {sections.map((s) => (
          <View key={s.title}>
            <Text style={st.h2} minPresenceAhead={40}>{s.title}</Text>
            <View style={st.headRow} wrap={false}>{s.columns.map((c) => <Text key={c.key} style={st.cell}>{c.header}</Text>)}</View>
            {s.rows.map((r, i) => (
              <View key={i} style={st.row} wrap={false}>{r.map((v, j) => <Text key={s.columns[j].key} style={st.cell}>{v}</Text>)}</View>
            ))}
          </View>
        ))}
        <Text style={st.foot} fixed render={({ pageNumber, totalPages }) => `${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  )
}

export const renderDeviceSchedulePdf = (sections: ScheduleSection[], meta: ScheduleMeta): Promise<Buffer> =>
  renderToBuffer(deviceSchedulePdfDocument(sections, meta))
