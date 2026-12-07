import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { arizonaTime, signatureRecordRows, type SignatureRow } from '@/lib/e-signing'
import { formatCents } from '@/lib/money'
import { details, formatUnitPrice, showOf, siteLine, totalLabel, alternatesNote, type ProposalSection, type ProposalShow, type ProposalSnapshot } from '@/lib/proposal'

// Along with lib/po-pdf.tsx and lib/device-schedule-pdf.tsx, one of the three files that import @react-pdf/renderer. It draws a ProposalSnapshot and nothing else, in the order ProposalView does.
const st = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 50, paddingHorizontal: 44, fontSize: 9.5, fontFamily: 'Helvetica', color: '#171717' },
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  bold: { fontFamily: 'Helvetica-Bold' },
  h1: { fontSize: 16, fontFamily: 'Helvetica-Bold', marginBottom: 6 },
  h2: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 14, marginBottom: 3 },
  row: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: 0.5, borderBottomColor: '#d4d4d4', paddingVertical: 4 },
  secRow: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#f1f1f1', paddingVertical: 4, fontFamily: 'Helvetica-Bold' },
  secFootRow: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#fafafa', borderBottomWidth: 0.75, borderBottomColor: '#a3a3a3', paddingVertical: 4, fontFamily: 'Helvetica-Bold' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: 1, borderBottomColor: '#171717', paddingVertical: 4, fontFamily: 'Helvetica-Bold', backgroundColor: '#fff' },
  desc: { flex: 1, minWidth: 0, paddingLeft: 6, paddingRight: 10 },
  descText: { lineHeight: 1.15 },
  secFootLabel: { flex: 1, minWidth: 0, paddingLeft: 6, paddingRight: 10, textAlign: 'right', fontSize: 8.5, color: '#525252' },
  qty: { width: 40, flexShrink: 0, textAlign: 'right' },
  unit: { width: 34, flexShrink: 0, paddingLeft: 6 },
  price: { width: 68, flexShrink: 0, textAlign: 'right' },
  totals: { alignSelf: 'flex-end', width: 190, marginTop: 10 },
  tot: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 1.5 },
  small: { fontSize: 8, fontFamily: 'Helvetica', color: '#525252', marginTop: 3 },
  sign: { width: 260, marginTop: 30, paddingTop: 3, borderTopWidth: 0.75, borderTopColor: '#171717', fontSize: 8, color: '#525252' },
  foot: { position: 'absolute', bottom: 24, left: 0, right: 0, textAlign: 'center', fontSize: 8, color: '#525252' },
})

interface Cols { qty: boolean; unitPrice: boolean; material: boolean; price: boolean; totalsPosition: 'top' | 'bottom' }
const columns = (c: Cols) => (
  <>
    <Text style={st.desc}>Description</Text>
    {c.qty && <><Text style={st.qty}>Qty</Text><Text style={st.unit}>Unit</Text></>}
    {c.unitPrice && <Text style={st.price}>Unit price</Text>}
    {c.material && <Text style={st.price}>Material</Text>}
    {c.price && <Text style={st.price}>Price</Text>}
  </>
)

// A description cell: the text, with the small print (part number, labour hours, labour and material) under it when there is any.
const desc = (text: string, small: string) => (
  <View style={st.desc}>
    <Text style={st.descText}>{text}</Text>
    {small ? <Text style={st.small}>{small}</Text> : null}
  </View>
)
const cents = (n: number | null | undefined) => (n == null ? '' : formatCents(n))

// Plain functions, not components, so the whole document is one inspectable element tree.
const sectionRows = (s: ProposalSection, c: Cols) => {
  const atBottom = c.totalsPosition === 'bottom' && s.lines.length > 0 && (c.price || c.material) && (s.priceCents !== null || s.materialCents !== undefined)
  return (
    <View key={s.id}>
      <View style={st.secRow} wrap={false} minPresenceAhead={30}>
        {desc(s.name, details(s, { omitMaterial: c.material }))}
        {c.qty && <><Text style={st.qty} /><Text style={st.unit} /></>}
        {c.unitPrice && <Text style={st.price} />}
        {c.material && <Text style={st.price}>{atBottom ? '' : cents(s.materialCents)}</Text>}
        {c.price && <Text style={st.price}>{atBottom ? '' : cents(s.priceCents)}</Text>}
      </View>
      {s.lines.map((l, i) => (
        <View key={i} style={st.row} wrap={false}>
          {desc(l.description, details(l, { omitMaterial: c.material }))}
          {c.qty && <><Text style={st.qty}>{String(l.quantity)}</Text><Text style={st.unit}>{l.unit}</Text></>}
          {c.unitPrice && <Text style={st.price}>{l.unitPriceCents === undefined ? '' : formatUnitPrice(l.unitPriceCents)}</Text>}
          {c.material && <Text style={st.price}>{cents(l.materialCents)}</Text>}
          {c.price && <Text style={st.price}>{cents(l.priceCents)}</Text>}
        </View>
      ))}
      {atBottom && (
        <View style={st.secFootRow} wrap={false}>
          <Text style={st.secFootLabel}>{`${s.name} total`}</Text>
          {c.qty && <><Text style={st.qty} /><Text style={st.unit} /></>}
          {c.unitPrice && <Text style={st.price} />}
          {c.material && <Text style={st.price}>{cents(s.materialCents)}</Text>}
          {c.price && <Text style={st.price}>{cents(s.priceCents)}</Text>}
        </View>
      )}
    </View>
  )
}

const table = (sections: ProposalSection[], c: Cols, repeatHeader: boolean) => (
  <View>
    <View style={st.headRow}>{columns(c)}</View>
    {/* fixed + render: shows the column header on pages 2+, and only on pages the table spans (checked on a 3-page PDF) */}
    {repeatHeader && <View fixed style={st.headRow} render={({ pageNumber }) => pageNumber > 1 && <>{columns(c)}</>} />}
    {sections.map((s) => sectionRows(s, c))}
  </View>
)

const block = (title: string, body: string) =>
  body.trim() ? <View key={title}><Text style={st.h2}>{title}</Text><Text>{body}</Text></View> : null

const alternates = (sections: ProposalSection[], show: ProposalShow, note: boolean) => {
  if (!sections.length) return null
  const altPriced = show.alternates === 'priced'
  return (
    <View>
      <Text style={st.h2}>{`Alternates (${altPriced ? 'priced separately, ' : ''}not included in the total)`}</Text>
      {table(sections, {
        qty: show.quantities,
        unitPrice: altPriced && show.unitPrices,
        material: altPriced && show.materialColumn,
        price: altPriced,
        totalsPosition: show.sectionTotalsPosition,
      }, false)}
      {altPriced && note && <Text style={st.small}>Alternates are priced before tax.</Text>}
    </View>
  )
}

// The ALV logo as the proposal and RFI PDFs draw it.
export function drawLogo(style: { width: number; height: number; marginBottom?: number } = { width: 185, height: 22, marginBottom: 6 }) {
  const logo = readFileSync(join(process.cwd(), 'public', 'logo.png'))
  // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop
  return <Image src={{ data: logo, format: 'png' }} style={style} />
}

// The company block at the top left: the logo, then the name, address, phone and email. The device schedule draws it too.
export function companyHeader(company: ProposalSnapshot['company']) {
  return (
    <>
      {drawLogo()}
      {company.name ? <Text style={st.bold}>{company.name}</Text> : null}
      {company.address ? <Text>{company.address}</Text> : null}
      {company.phone ? <Text>{company.phone}</Text> : null}
      {company.email ? <Text>{company.email}</Text> : null}
    </>
  )
}

// A signed copy: the customer's signature row and their drawn signature (null when they typed their name).
export interface Signed { sig: SignatureRow; png: Buffer | null }

const signedBlock = ({ sig, png }: Signed) => (
  <View wrap={false}>
    <Text style={st.h2}>Acceptance</Text>
    <Text style={{ marginTop: 14 }}>{[sig.signer_name, sig.signer_title, sig.signer_company].filter(Boolean).join(', ')}</Text>
    <Text style={[st.sign, { marginTop: 2 }]}>Accepted by (print name)</Text>
    {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop */}
    {png ? <Image src={{ data: png, format: 'png' }} style={{ width: 200, height: 60, objectFit: 'contain', marginTop: 10 }} />
      : <Text style={{ fontFamily: 'Helvetica-Oblique', fontSize: 18, marginTop: 14 }}>{sig.signer_name}</Text>}
    <Text style={[st.sign, { marginTop: 2 }]}>{sig.typed ? 'Signature (typed name)' : 'Signature'}</Text>
    <Text style={{ marginTop: 14 }}>{arizonaTime(sig.signed_at)}</Text>
    <Text style={[st.sign, { marginTop: 2 }]}>Date</Text>
  </View>
)

export function proposalPdfDocument(s: ProposalSnapshot, signed?: Signed) {
  const show = showOf(s)
  return (
    <Document title={`Proposal ${s.number}`} author={s.company.name}>
      <Page size="LETTER" style={st.page}>
        <View style={st.head}>
          {/* an empty View keeps the proposal number on the right when the company block is off */}
          <View>
            {show.company && companyHeader(s.company)}
          </View>
          <View style={{ textAlign: 'right' }}>
            <Text style={{ fontSize: 13, fontFamily: 'Helvetica-Bold' }}>{`Proposal ${s.number}`}</Text>
            <Text>{s.date}</Text>
          </View>
        </View>

        <Text style={{ color: '#525252' }}>Prepared for</Text>
        <Text style={st.bold}>{s.customer.companyName || s.customer.name}</Text>
        {siteLine(s.customer) ? <Text>{`Site: ${siteLine(s.customer)}`}</Text> : null}

        <Text style={[st.h1, { marginTop: 14 }]}>{s.title}</Text>
        {/* The scope of work is always the first block under the header; one sent before the switches keeps its old heading. */}
        {block(s.show ? 'Scope of work' : 'Scope', s.scope)}

        {s.phases ? s.phases.map((ph) => (
          <View key={ph.phaseNo}>
            <Text style={st.h2} minPresenceAhead={40}>{`Phase ${ph.phaseNo}: ${ph.title}`}</Text>
            {table(ph.sections, {
              qty: show.quantities,
              unitPrice: show.unitPrices,
              material: show.materialColumn && (show.sectionTotals || show.linePrices),
              price: show.sectionTotals || show.linePrices,
              totalsPosition: show.sectionTotalsPosition,
            }, false)}
            {alternates(ph.alternates, show, alternatesNote(s))}
            <View style={[st.totals, st.tot, st.bold]} wrap={false}><Text>{`Phase ${ph.phaseNo} total`}</Text><Text>{formatCents(ph.totalCents)}</Text></View>
          </View>
        )) : (
          <View style={{ marginTop: 12 }}>
            {table(s.sections, {
              qty: show.quantities,
              unitPrice: show.unitPrices,
              material: show.materialColumn && (show.sectionTotals || show.linePrices),
              price: show.sectionTotals || show.linePrices,
              totalsPosition: show.sectionTotalsPosition,
            }, true)}
          </View>
        )}

        <View style={st.totals} wrap={false}>
          {s.subtotalCents !== null && <View style={st.tot}><Text>Subtotal</Text><Text>{formatCents(s.subtotalCents)}</Text></View>}
          {s.taxCents !== null && <View style={st.tot}><Text>Tax</Text><Text>{formatCents(s.taxCents)}</Text></View>}
          <View style={[st.tot, st.bold]}><Text>{totalLabel(s)}</Text><Text>{formatCents(s.totalCents)}</Text></View>
          {details(s) ? <Text style={st.small}>{details(s)}</Text> : null}
        </View>

        {alternates(s.alternates, show, alternatesNote(s))}

        {block('Inclusions', s.inclusions)}
        {block('Exclusions', s.exclusions)}
        {block('Terms', s.terms)}

        {signed ? signedBlock(signed) : show.signature && (
          <View wrap={false}>
            <Text style={st.h2}>Acceptance</Text>
            {['Accepted by (print name)', 'Signature', 'Date'].map((label) => <Text key={label} style={st.sign}>{label}</Text>)}
          </View>
        )}

        <Text fixed style={st.foot} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </Page>
      {signed && (
        <Page size="LETTER" style={st.page}>
          <Text style={st.h1}>Signature record</Text>
          {signatureRecordRows(signed.sig, s).map(([label, value]) => (
            <View key={label} style={st.row} wrap={false}>
              <Text style={{ width: 170, flexShrink: 0, fontFamily: 'Helvetica-Bold' }}>{label}</Text>
              <Text style={{ flex: 1, minWidth: 0 }}>{value}</Text>
            </View>
          ))}
          <Text style={[st.small, { marginTop: 10 }]}>The SHA-256 is of the proposal snapshot exactly as stored when it was sent (its JSON text in the database), taken when it was signed.</Text>
        </Page>
      )}
    </Document>
  )
}

export const renderProposalPdf = (s: ProposalSnapshot, signed?: Signed): Promise<Buffer> => renderToBuffer(proposalPdfDocument(s, signed))
