import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { drawLogo } from '@/lib/proposal-pdf'
import { questionKind, questionNumbers, sectionLetter, type RfiAnswers, type RfiImpact, type RfiQuestion, type RfiSnapshot } from '@/lib/rfi'

// Draws an RfiSnapshot (and, for the answered copy, the customer's answers). Helvetica has no ☐/☒, so boxes are bordered Views.
const NAVY = '#1F2A44'
const RED = '#D7263D'
const GREY = '#6b7280'
const st = StyleSheet.create({
  page: { paddingTop: 52, paddingBottom: 56, paddingHorizontal: 44, fontSize: 9, fontFamily: 'Helvetica', color: '#111', lineHeight: 1.25 },
  runHead: { position: 'absolute', top: 22, right: 44, fontSize: 7.5, color: GREY },
  title: { fontSize: 18, fontFamily: 'Helvetica-Bold', color: NAVY, marginTop: 14 },
  numBox: { width: 175, backgroundColor: NAVY, borderBottomWidth: 3, borderBottomColor: RED, paddingVertical: 8, alignItems: 'center', color: '#fff' },
  label: { fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: GREY, textTransform: 'uppercase', width: 76, paddingRight: 6 },
  cell: { flexDirection: 'row', flex: 1, alignItems: 'center', paddingVertical: 5, paddingHorizontal: 6 },
  h: { fontSize: 10, fontFamily: 'Helvetica-Bold', color: RED, textTransform: 'uppercase', borderBottomWidth: 0.75, borderBottomColor: '#d4d4d4', paddingBottom: 3, marginTop: 11, marginBottom: 5 },
  box: { width: 7, height: 7, borderWidth: 0.75, borderColor: '#444', marginRight: 3, marginTop: 1.5, alignItems: 'center', justifyContent: 'center' },
  rule: { borderBottomWidth: 0.5, borderBottomColor: '#d4d4d4', height: 17 },
  foot: { position: 'absolute', top: 752, left: 44, width: 524, borderTopWidth: 1, borderTopColor: RED, paddingTop: 4, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5 },
})

// react-pdf cannot wrap a word longer than the line and drops the overflow: break very long unbroken runs (URLs, pasted text) with a space.
const brk = (t: string) => t.replace(/\S{50,}/g, (w) => w.match(/.{1,50}/g)!.join(' '))
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' })
const phoenix = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', dateStyle: 'long' }) + ', ' + new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/Phoenix', timeStyle: 'short' })

const Box = ({ on }: { on: boolean }) => <View style={st.box}>{on ? <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', lineHeight: 1 }}>X</Text> : null}</View>
const Choice = ({ text, on }: { text: string; on: boolean }) => (
  <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginRight: 14, marginBottom: 2 }}><Box on={on} /><Text>{brk(text)}</Text></View>
)
const Impact = ({ v }: { v: RfiImpact }) => (
  <View style={{ flexDirection: 'row' }}>
    {([['yes', 'Yes'], ['no', 'No'], ['tbd', 'To be determined']] as const).map(([k, t]) => <Choice key={k} text={t} on={v === k} />)}
  </View>
)
const Pair = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <View style={st.cell}><Text style={st.label}>{k}</Text><View style={{ flex: 1 }}>{typeof children === 'string' ? <Text>{brk(children)}</Text> : children}</View></View>
)
const Row = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#d4d4d4' }}>{children}</View>

function question(q: RfiQuestion, n: number, answers?: RfiAnswers) {
  const a = answers?.[q.id]
  const text = a?.text.trim() ?? ''
  const kind = questionKind(q)
  const v = a?.value?.trim() ?? ''
  const unit = q.unit?.trim() ?? ''
  // Date/number answers print their value; blank prints a fill-in line.
  const line = kind === 'date' ? `Date: ${v ? longDate(v) : '________________'}` : kind === 'number' ? (v ? `${v}${unit ? ` ${unit}` : ''}` : `________${unit ? ` ${unit}` : ''}`) : ''
  return (
    <View key={q.id} wrap={text.length >= 1500 || text.split('\n').length > 25} style={{ flexDirection: 'row', marginTop: 6, marginBottom: 4 }}>
      <Text style={{ width: 30, fontFamily: 'Helvetica-Bold', color: NAVY }}>{`Q${n}`}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 10 }}>{brk(q.text)}</Text>
        {q.detail ? <Text style={{ color: GREY, fontSize: 8.5, marginTop: 2 }}>{brk(q.detail)}</Text> : null}
        {line ? <Text style={{ fontFamily: 'Helvetica-Bold', marginTop: 5 }}>{brk(line)}</Text> : null}
        {q.choices.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 5 }}>
            {q.choices.map((c, i) => <Choice key={i} text={c} on={!!a?.choices.includes(i)} />)}
          </View>
        )}
        <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: GREY, marginTop: 6 }}>RESPONSE</Text>
        {text ? <Text style={{ marginTop: 3 }}>{brk(text)}</Text> : <><View style={[st.rule, { marginTop: 4 }]} /><View style={st.rule} /></>}
      </View>
    </View>
  )
}

export function rfiPdfDocument(s: RfiSnapshot, opts: { draft?: boolean; answered?: { answers: RfiAnswers; name: string; email: string; at: string } }) {
  const nums = questionNumbers(s.sections)
  const number = opts.draft ? 'DRAFT' : (s.number ?? '')
  const paragraphs = s.background.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  const bullets = s.responsibility.split('\n').map((x) => x.trim()).filter(Boolean)
  return (
    <Document title={`Request for Information ${number}`.trim()} author="Acme Low Voltage">
      <Page size="LETTER" style={st.page}>
        <Text fixed style={st.runHead}>{`Request for Information | ${number}`}</Text>
        <View fixed style={st.foot}>
          <Text style={{ fontFamily: 'Helvetica-Bold' }}>Acme Low Voltage | <Text style={{ fontFamily: 'Helvetica-Oblique', color: RED }}>Low voltage, done right.</Text></Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
          <View style={{ flex: 1 }}>
            {drawLogo({ width: 140, height: 17 })}
            <Text style={st.title}>REQUEST FOR INFORMATION</Text>
            <Text style={{ fontSize: 10.5, marginTop: 6 }}>{s.project}</Text>
            <Text style={{ fontSize: 8, color: GREY, marginTop: 3 }}>{s.customerLine}</Text>
          </View>
          <View style={st.numBox}>
            <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold' }}>RFI NO.</Text>
            <Text style={{ fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 2 }}>{number}</Text>
            {!opts.draft && s.issued ? <Text style={{ fontSize: 7, marginTop: 3 }}>{`Issued ${longDate(s.issued)}`}</Text> : null}
          </View>
        </View>

        <View style={{ borderTopWidth: 0.5, borderTopColor: '#d4d4d4' }}>
          <Row><Pair k="To">{s.to}</Pair><Pair k="From">{s.from}</Pair></Row>
          <Row><Pair k="Project">{s.project}</Pair><Pair k="Contact">{s.contact}</Pair></Row>
          <Row><Pair k="Site">{s.site}</Pair><Pair k="ALV job no.">{s.jobNo}</Pair></Row>
          <Row><Pair k="Subject">{s.subject}</Pair><Pair k="Response needed by">{s.responseNeededBy ? longDate(s.responseNeededBy) : ''}</Pair></Row>
          <Row><Pair k="Cost impact"><Impact v={s.costImpact} /></Pair><Pair k="Schedule impact"><Impact v={s.scheduleImpact} /></Pair></Row>
        </View>

        {paragraphs.length > 0 && <>
          <Text style={st.h}>Background</Text>
          {paragraphs.map((p, i) => <Text key={i} style={{ marginBottom: 6 }}>{brk(p)}</Text>)}
        </>}
        {bullets.length > 0 && <>
          <Text style={st.h}>Division of responsibility</Text>
          {bullets.map((b, i) => <View key={i} style={{ flexDirection: 'row', marginBottom: 4, paddingLeft: 6 }}><Text style={{ width: 14 }}>•</Text><Text style={{ flex: 1 }}>{brk(b)}</Text></View>)}
        </>}

        {s.sections.map((sec, i) => [
            <Text key={sec.id} style={[st.h, { color: NAVY, fontSize: 10.5, borderBottomColor: '#111', borderBottomWidth: 1 }]} minPresenceAhead={110}>{`${sectionLetter(i)}   ${sec.title.toUpperCase()}`}</Text>,
            ...sec.questions.map((q) => question(q, nums.get(q.id) ?? 0, opts.answered?.answers)),
        ])}

        <Text style={{ marginTop: 14 }} wrap={false}>{`Please return this RFI to ${s.from.split(',')[0]} at ${s.contact}. Answers may change the scope and price of this work; ALV will confirm any changes in writing before work begins.`}</Text>
        {opts.answered && <Text style={{ marginTop: 10, fontFamily: 'Helvetica-Bold' }} wrap={false}>{`Answered by ${opts.answered.name}, ${opts.answered.email}, ${phoenix(opts.answered.at)}`}</Text>}

      </Page>
    </Document>
  )
}

export const renderRfiPdf = (s: RfiSnapshot, opts: Parameters<typeof rfiPdfDocument>[1]): Promise<Buffer> => renderToBuffer(rfiPdfDocument(s, opts))
