import { describe, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { RfiSnapshot } from './rfi'
import { renderRfiPdf } from './rfi-pdf'

const q = (id: string, text: string, detail: string, choices: string[] = []) => ({ id, text, detail, choices })
export const exampleSnapshot: RfiSnapshot = {
  to: 'Clover Foods, Attn: Pat Customer', from: 'Alex Lead, Design & Engineering Manager',
  contact: 'alex@acme-lv.test | 555.010.0100', project: 'West Gate Intercoms',
  site: 'Clover Dairy Farm, 100 Farm Rd, Greenfield, AZ', jobNo: 'E-1007',
  subject: '2N IP One intercoms: Zoom Phone setup, video and mounting height',
  customerLine: 'Clover Foods · Dairy Farm, Greenfield, AZ', responseNeededBy: '2026-12-08',
  costImpact: null, scheduleImpact: 'tbd',
  background: 'Clover requested two voice-only intercoms at the Dairy Farm West Gate, one next to each card reader (one on each side of the gate).\n\nWe are proposing the 2N IP One for this application because it registers directly to Clover’s Zoom Phone system as a SIP endpoint, so gate calls ring your existing Zoom phones and apps with no separate intercom system to manage. The 2N IP One also includes a built-in camera (see question 4).\n\nThis RFI covers the intercoms only. Before we finalize the design and quote, we need Clover to confirm the items below. Please check a box where options are given and add any detail in the response area.',
  responsibility: 'Clover’s Zoom team: Zoom Phone lines and licenses, SIP credentials, the answering group (ring group or call queue), and call schedules, all managed by your team.\nALV: install the intercoms and enter the SIP settings in each 2N IP One so it registers to Zoom, then test calls with your team.',
  sections: [
    { id: 's1', title: 'Zoom Phone setup', questions: [
      q('q1', 'Can Clover’s Zoom team set up the Zoom side for both intercoms?', 'This means one Zoom Phone line per intercom (typically a common area or SIP/BYOD device license) and the SIP credentials for each: username, password, auth ID, domain and outbound proxy. ALV will confirm with 2N and Zoom that the IP One is on Zoom’s current certified device list.', ['Yes, Zoom team will set it up', 'Licenses must be purchased first', 'Need to discuss']),
      q('q2', 'Can your Zoom team set up the answering group and call schedule?', 'Please tell us who answers (for example farm office, shop or security), the extension or group the intercoms should ring, and the after-hours handling, so we can test both at turnover.', ['Yes, Zoom team will set it up', 'Group already exists (ext: ______)', 'Need help from ALV']),
      q('q3', 'Who is the Zoom admin ALV should work with?', 'Name, email and phone. Please send the SIP credentials to ALV securely, not written on this form.'),
    ] },
    { id: 's2', title: 'Video', questions: [
      q('q4', 'Is the 2N IP One, with its built-in camera, acceptable in place of a voice-only intercom?', 'The 2N IP One sends video with each call. Video only shows on video-capable Zoom apps or phones; audio-only desk phones will get the call without video. Please tell us how the people answering will take calls.', ['Approved, want video', 'Approved, audio only is fine', 'Prefer voice-only', 'Calls taken on: Zoom app / mobile / desk phone']),
    ] },
    { id: 's3', title: 'Mounting height', questions: [
      q('q5', 'Please confirm Clover is aware the intercoms will be mounted at low (car) height.', 'Each intercom will be mounted next to its card reader at about car-window height (roughly 42 to 48 in. above grade). Drivers of semis and box trucks sit around 96 to 108 in., so they may need to lean out or step down to use it, and the intercom will sit close to the engine, where idling diesel noise can drown out speech. Video helps the person answering identify the driver when audio is poor.', ['Aware, low height is acceptable', 'Want a truck-height option quoted', 'Need to discuss']),
    ] },
  ],
  number: 'ALV-RFI-AZFARM-001', issued: '2026-12-01',
}

async function pages(buf: Buffer) {
  const d = await getDocument({ data: new Uint8Array(buf) }).promise
  const out: string[] = []
  for (let i = 1; i <= d.numPages; i++) out.push((await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' '))
  return out
}
const flat = (p: string[]) => p.join(' ').replace(/\s+/g, ' ')

describe('rfi pdf', () => {
  it('renders the example on 2+ pages with the header, sections, closing line and footer', async () => {
    const buf = await renderRfiPdf(exampleSnapshot, {})
    if (process.env.RFI_SAMPLE_OUT) (await import('node:fs')).writeFileSync(process.env.RFI_SAMPLE_OUT, buf)
    const p = await pages(buf)
    expect(p.length).toBeGreaterThanOrEqual(2)
    const all = flat(p)
    for (const t of ['REQUEST FOR INFORMATION', 'ALV-RFI-AZFARM-001', 'Issued December 1, 2026', 'December 8, 2026', 'Q5', 'Page 1 of', 'Low voltage, done right.', 'Please return this RFI to Alex Lead at alex@acme-lv.test | 555.010.0100'])
      expect(all).toContain(t)
    expect(all).toMatch(/C\s+MOUNTING HEIGHT/)
    expect(all).toContain('To be determined')
  })
  it('draft shows DRAFT and no number', async () => {
    const all = flat(await pages(await renderRfiPdf({ ...exampleSnapshot, number: undefined, issued: undefined }, { draft: true })))
    expect(all).toContain('DRAFT'); expect(all).not.toContain('ALV-RFI-'); expect(all).not.toContain('Issued')
  })
  it('answered copy prints the long response and who answered, in Arizona time', async () => {
    const text = 'word '.repeat(796) + 'the very last words'
    const buf = await renderRfiPdf(exampleSnapshot, { answered: { answers: { q1: { choices: [0], text }, q3: { choices: [], text: 'Pat Admin' } }, name: 'Pat Customer', email: 'pat@clover.test', at: '2026-12-08T21:15:00Z' } })
    const all = flat(await pages(buf)).replace(/ /g, '')
    expect(all).toContain(text.slice(-20).replace(/ /g, ''))
    expect(all).toContain('AnsweredbyPatCustomer,pat@clover.test,December8,2026,2:15PM')
    expect(all).toContain('PatAdmin')
  })
  it('survives long unbroken text in a response, question, explanation, choice, background, responsibility and header', async () => {
    const url = (end: string) => 'https://example.test/' + 'a'.repeat(270) + end
    const x = 'x'.repeat(3990) + 'LASTX'
    const sn = {
      ...exampleSnapshot, site: url('ENDSITE'), background: 'See ' + url('ENDBG'), responsibility: 'Docs ' + url('ENDRESP'),
      sections: [{ id: 's', title: 'Long', questions: [{ id: 'z', text: 'See ' + url('ENDURL'), detail: 'More ' + url('ENDURL'), choices: [url('ENDCHOICE')] }] }],
    }
    const all = flat(await pages(await renderRfiPdf(sn, { answered: { answers: { z: { choices: [0], text: x } }, name: 'A', email: 'a@b.test', at: '2026-12-08T21:15:00Z' } }))).replace(/[ \-]/g, '')
    expect(all).toContain('LASTX')
    expect(all.split('ENDURL').length - 1).toBe(2)
    for (const end of ['ENDSITE', 'ENDBG', 'ENDRESP', 'ENDCHOICE']) expect(all).toContain(end)
  })
  it('lets a tall answer of many short lines run onto the next page', async () => {
    const text = Array.from({ length: 90 }, (_, i) => `line ${i}`).join('\n') + '\nTALLEND'
    const all = flat(await pages(await renderRfiPdf(exampleSnapshot, { answered: { answers: { q5: { choices: [], text } }, name: 'A', email: 'a@b.test', at: '2026-12-08T21:15:00Z' } })))
    expect(all).toContain('line 89')
    expect(all).toContain('TALLEND')
  })
  const ans = { name: 'A', email: 'a@b.test', at: '2026-12-08T21:15:00Z' }
  it('an old snapshot (no kinds) renders the same text as before this release', async () => {
    expect(flat(await pages(await renderRfiPdf(exampleSnapshot, {})))).toMatchSnapshot()
    expect(flat(await pages(await renderRfiPdf(exampleSnapshot, { answered: { ...ans, answers: { q1: { choices: [0, 1], text: 'ok' }, q3: { choices: [], text: 'Pat' } } } })))).toMatchSnapshot()
  })
  const kinds = { ...exampleSnapshot, sections: [{ id: 's', title: 'Kinds', questions: [
    { id: 'd', text: 'When can you start?', detail: '', choices: [], kind: 'date' as const },
    { id: 'n', text: 'How high?', detail: '', choices: [], kind: 'number' as const, unit: 'in.' },
    { id: 't', text: 'Anything else?', detail: '', choices: [], kind: 'text' as const },
    { id: 'o', text: 'Pick one', detail: '', choices: ['Alpha', 'Beta'], kind: 'one' as const },
  ] }] }
  it('blank date, number and text questions print their blank forms', async () => {
    const all = flat(await pages(await renderRfiPdf(kinds, {})))
    expect(all).toContain('Date: ________________')
    expect(all).toContain('________ in.')
    expect(all).toContain('Alpha'); expect(all).toContain('Beta')
  })
  it('answered date and number print the value; a blank value prints the blank form', async () => {
    const a = flat(await pages(await renderRfiPdf(kinds, { answered: { ...ans, answers: { d: { choices: [], text: '', value: '2026-12-12' }, n: { choices: [], text: '', value: '48' } } } })))
    expect(a).toContain('Date: December 12, 2026'); expect(a).toContain('48 in.')
    const b = flat(await pages(await renderRfiPdf(kinds, { answered: { ...ans, answers: { d: { choices: [], text: '', value: '' }, n: { choices: [], text: '', value: '' } } } })))
    expect(b).toContain('Date: ________________'); expect(b).toContain('________ in.')
  })
})
