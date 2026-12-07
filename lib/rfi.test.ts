import { describe, expect, it } from 'vitest'
import type { Database } from './database.types'
import {
  answersProblem, buildRfiSnapshot, cleanSections, formatResponsibility, isRealDate, normaliseNumber, parseResponsibility, questionKind, defaultRfiHeader, deleteProblem, formatRfiNumber, isRfiCode, questionNumbers,
  rfiFileName, rfiProblem, sectionLetter, suggestRfiCode, type RfiSection, type RfiSnapshot,
} from './rfi'

type RfiRow = Database['public']['Tables']['rfis']['Row']

const q = (id: string, text = 'Which?', choices: string[] = []) => ({ id, text, detail: '', choices })
const sec = (id: string, n: number): RfiSection => ({ id, title: id, questions: Array.from({ length: n }, (_, i) => q(`${id}${i}`)) })

describe('suggestRfiCode', () => {
  it('uses first letters of each word', () => {
    expect(suggestRfiCode('Clover Foods')).toBe('CF')
    expect(suggestRfiCode('AZ Farm')).toBe('AF')
    expect(suggestRfiCode('Acme & Sons Co.')).toBe('ASC')
  })
  it('takes six letters of a one-word name', () => {
    expect(suggestRfiCode('Clover')).toBe('CLOVER')
    expect(suggestRfiCode('Go')).toBe('GO')
  })
  it('pads to two and cuts to twelve', () => {
    expect(suggestRfiCode('X Y')).toBe('XY')
    expect(suggestRfiCode('& A')).toBe('A')
    expect(suggestRfiCode('a b c d e f g h i j k l m n')).toBe('ABCDEFGHIJKL')
  })
  it('is empty for an empty name', () => expect(suggestRfiCode('  ')).toBe(''))
})

it('isRfiCode', () => {
  expect(isRfiCode('AZFARM')).toBe(true)
  expect(isRfiCode('A')).toBe(false)
  expect(isRfiCode('az')).toBe(false)
  expect(isRfiCode('ABCDEFGHIJKLM')).toBe(false)
})

it('formatRfiNumber', () => {
  expect(formatRfiNumber('AZFARM', 1)).toBe('ALV-RFI-AZFARM-001')
  expect(formatRfiNumber('AZFARM', 1000)).toBe('ALV-RFI-AZFARM-1000')
})

it('questionNumbers runs across sections from 1', () => {
  const n = questionNumbers([sec('A', 2), sec('B', 1), sec('C', 2)])
  expect([...n.values()]).toEqual([1, 2, 3, 4, 5])
  expect(n.get('C1')).toBe(5)
})

it('sectionLetter', () => {
  expect(sectionLetter(0)).toBe('A')
  expect(sectionLetter(25)).toBe('Z')
  expect(sectionLetter(26)).toBe('AA')
  expect(sectionLetter(27)).toBe('AB')
})

describe('rfiProblem', () => {
  const ok = { subject: 'Door', sections: [{ id: 's', title: '', questions: [q('a', 'Which?', ['Yes'])] }] }
  it('passes a good RFI', () => expect(rfiProblem(ok)).toBeNull())
  it('asks for a subject', () => expect(rfiProblem({ ...ok, subject: '  ' })).toBe('Add a subject.'))
  it('asks for a question', () => {
    expect(rfiProblem({ ...ok, sections: [] })).toBe('Add at least one question.')
    expect(rfiProblem({ ...ok, sections: [sec('A', 0)] })).toBe('Add at least one question.')
  })
  it('asks for question text', () =>
    expect(rfiProblem({ ...ok, sections: [{ id: 's', title: '', questions: [q('a', ' ')] }] })).toBe('Every question needs its text.'))
  it('caps choices at 6', () => {
    const six = ['1', '2', '3', '4', '5', '6']
    expect(rfiProblem({ ...ok, sections: [{ id: 's', title: '', questions: [q('a', 'x', six)] }] })).toBeNull()
    expect(rfiProblem({ ...ok, sections: [{ id: 's', title: '', questions: [q('a', 'x', [...six, '7'])] }] })).toBe('A question can have at most 6 choices.')
  })
})

const row: RfiRow = {
  answered_at: null, answered_email: null, answered_ip: null, answered_name: null, answered_user_agent: null,
  answers: null, background: 'bg', contact_text: 'c', cost_impact: 'yes', created_at: '', created_by: 'u',
  customer_id: 'cust', estimate_id: null, first_viewed_at: null, from_text: 'f', id: 'rid', job_id: null,
  job_no_text: 'J1', number: null, project_text: 'p', response_needed_by: '2026-12-10', responsibility: 'r',
  schedule_impact: null, sections: [{ id: 's1', title: ' Doors ', questions: [{ id: 'q1', text: ' Which door? ', detail: ' d ', choices: ['A', ' ', ' B ', ''] }] }],
  sent_at: null, seq: null, site_text: 's', snapshot: null, status: 'draft', subject: ' Door ', to_text: 't',
  token: 'tok', view_count: 0,
}

describe('buildRfiSnapshot', () => {
  it('carries exactly the snapshot keys, cleaned', () => {
    const s = buildRfiSnapshot(row, 'Clover Foods')
    expect(Object.keys(s).sort()).toEqual([
      'background', 'contact', 'costImpact', 'customerLine', 'from', 'jobNo', 'project', 'responseNeededBy',
      'responsibility', 'scheduleImpact', 'sections', 'site', 'subject', 'to',
    ])
    expect(s).toMatchObject({ to: 't', from: 'f', contact: 'c', project: 'p', site: 's', jobNo: 'J1', subject: 'Door',
      customerLine: 'Clover Foods', responseNeededBy: '2026-12-10', costImpact: 'yes', scheduleImpact: null })
    expect(s.sections).toEqual([{ id: 's1', title: 'Doors', questions: [{ id: 'q1', text: 'Which door?', detail: 'd', choices: ['A', 'B'] }] }])
  })
  it('survives junk in sections', () => {
    expect(buildRfiSnapshot({ ...row, sections: 'nope' as never }, '').sections).toEqual([])
  })
})

describe('answersProblem', () => {
  const snap = buildRfiSnapshot(row, '') as RfiSnapshot
  it('accepts valid and empty answers', () => {
    expect(answersProblem(snap, { q1: { choices: [0, 1], text: 'ok' } })).toBeNull()
    expect(answersProblem(snap, {})).toBeNull()
  })
  it('refuses non-objects', () => {
    for (const bad of [null, [], 'x', 3]) expect(answersProblem(snap, bad)).not.toBeNull()
  })
  it('refuses an unknown question id', () => expect(answersProblem(snap, { zz: { choices: [], text: '' } })).not.toBeNull())
  it('refuses choice indexes out of range or not whole', () => {
    for (const choices of [[2], [-1], [0.5], ['0']]) expect(answersProblem(snap, { q1: { choices, text: '' } })).not.toBeNull()
  })
  it('limits text to 4000 characters', () => {
    expect(answersProblem(snap, { q1: { choices: [], text: 'x'.repeat(4000) } })).toBeNull()
    expect(answersProblem(snap, { q1: { choices: [], text: 'x'.repeat(4001) } })).not.toBeNull()
  })
  it('refuses extra keys and wrong shapes', () => {
    expect(answersProblem(snap, { q1: { choices: [], text: '', extra: 1 } })).not.toBeNull()
    expect(answersProblem(snap, { q1: { choices: [] } })).not.toBeNull()
    expect(answersProblem(snap, { q1: 'x' })).not.toBeNull()
  })
})

describe('rfiFileName', () => {
  it('joins number and subject', () => expect(rfiFileName('ALV-RFI-AF-001', 'Door hardware')).toBe('ALV-RFI-AF-001 Door hardware.pdf'))
  it('strips forbidden characters', () => expect(rfiFileName('N1', 'a/b\\c:d*e?f"g<h>i|j')).toBe('N1 abcdefghij.pdf'))
  it('keeps the whole name within 120', () => expect(rfiFileName('ALV-RFI-AF-001', 'x'.repeat(300))).toHaveLength(120))
})

it('defaultRfiHeader', () => {
  const me = { from: 'Acme Low Voltage', contact: 'Alex' }
  const src = { customer: { name: 'Pat Customer', company_name: 'Clover Foods' }, title: 'Dock cameras', site: '1 Main', jobNo: 'J-9' }
  expect(defaultRfiHeader(src, me)).toEqual({ to_text: 'Clover Foods, Attn: Pat Customer', project_text: 'Dock cameras', site_text: '1 Main', job_no_text: 'J-9', from_text: 'Acme Low Voltage', contact_text: 'Alex' })
  expect(defaultRfiHeader({ ...src, customer: { name: 'Jim', company_name: '' } }, me).to_text).toBe('Jim')
  expect(defaultRfiHeader({ ...src, customer: { name: '', company_name: 'Clover' } }, me).to_text).toBe('Clover')
})

describe('deleteProblem', () => {
  it('names the RFIs when the estimate is still referenced by one', () => {
    const e = { code: '23503', message: 'update or delete on table "estimates" violates foreign key constraint "rfis_estimate_id_fkey" on table "rfis"' }
    expect(deleteProblem(e)).toBe('This estimate has RFIs. Delete its RFIs first.')
  })
  it('leaves other errors alone', () => {
    expect(deleteProblem({ code: '23503', message: 'violates foreign key constraint "jobs_estimate_id_fkey" on table "jobs"' })).toBeNull()
    expect(deleteProblem({ code: '42501', message: 'rfis' })).toBeNull()
    expect(deleteProblem(new Error('Not deleted'))).toBeNull()
  })
})

describe('answer kinds', () => {
  const k = (kind: string, extra: object = {}) => ({ id: 'k', text: 'T', detail: '', choices: ['A', 'B'], kind, ...extra }) as Record<string, unknown>
  const snapOf = (...qs: unknown[]) => ({ sections: [{ id: 's', title: '', questions: qs }] }) as unknown as RfiSnapshot
  const a = (choices: number[], value?: string) => ({ k: { choices, text: '', ...(value === undefined ? {} : { value }) } })

  it('a question with no or an unknown kind is many', () => {
    expect(questionKind(q('a') as { kind?: unknown })).toBe('many')
    expect(questionKind({ kind: 'zzz' } as never)).toBe('many')
    expect(questionKind({ kind: 'date' })).toBe('date')
    expect(answersProblem(snapOf(q('k', 'x', ['A', 'B'])), a([0, 1]))).toBeNull()
  })
  it('cleanSections drops what a kind cannot have', () => {
    const [s] = cleanSections([{ id: 's', title: '', questions: [
      { ...k('date'), unit: 'in.' }, { ...k('many'), unit: 'in.' }, { ...k('number'), unit: ' in. ' }, { ...k('number'), unit: 'x'.repeat(20) }, k('bogus'),
    ] }])
    expect(s.questions.map((x) => [x.kind, x.choices.length, x.unit])).toEqual([
      ['date', 0, undefined], ['many', 2, undefined], ['number', 0, 'in.'], ['number', 0, 'x'.repeat(12)], [undefined, 2, undefined],
    ])
  })
  it('rfiProblem wants a choice on one/many', () => {
    const r = (qq: unknown[]) => ({ subject: 'S', sections: [{ id: 's', title: '', questions: qq as never }] })
    expect(rfiProblem(r([q('a'), { ...q('b'), kind: 'one', choices: [' '] }]))).toBe('Q2 needs at least one choice.')
    expect(rfiProblem(r([q('a')]))).toBeNull() // old response-only question, no kind, no choices
    expect(rfiProblem(r([{ ...q('a'), kind: 'one', choices: ['x'] }, { ...q('b'), kind: 'many' }]))).toBe('Q2 needs at least one choice.')
    expect(rfiProblem(r([{ ...q('a'), kind: 'date' }, { ...q('b'), kind: 'number' }, { ...q('c'), kind: 'text' }]))).toBeNull()
  })
  it('one', () => {
    const s = snapOf(k('one'))
    expect(answersProblem(s, a([1]))).toBeNull()
    expect(answersProblem(s, a([0, 1]))).toBe('Pick one answer for Q1.')
    expect(answersProblem(s, a([0], 'x'))).not.toBeNull()
    expect(answersProblem(s, a([0], ''))).toBeNull()
  })
  it('date', () => {
    const s = snapOf(k('date'))
    expect(answersProblem(s, a([], '2026-12-12'))).toBeNull()
    expect(answersProblem(s, a([], ''))).toBeNull()
    expect(answersProblem(s, a([]))).toBeNull()
    expect(answersProblem(s, a([], '2026-02-30'))).toBe('Enter a date for Q1.')
    expect(answersProblem(s, a([], '12/12/2026'))).toBe('Enter a date for Q1.')
    expect(answersProblem(s, a([0]))).not.toBeNull()
  })
  it('number', () => {
    const s = snapOf(k('number'))
    for (const v of ['48', '-3', '0.5', '', '123456789.12']) expect(answersProblem(s, a([], v))).toBeNull()
    for (const v of ['1e3', '.5', '5.', '1,200', ' 5', '1234567890.123']) expect(answersProblem(s, a([], v))).toBe('Enter a number for Q1.')
    expect(answersProblem(s, a([0], '5'))).not.toBeNull()
  })
  it('text', () => {
    const s = snapOf(k('text'))
    expect(answersProblem(s, { k: { choices: [], text: 'hi' } })).toBeNull()
    expect(answersProblem(s, a([], 'x'))).not.toBeNull()
    expect(answersProblem(s, a([0]))).not.toBeNull()
  })
  it('value must be a string', () => {
    for (const v of [null, 5]) expect(answersProblem(snapOf(k('date')), { k: { choices: [], text: '', value: v } })).not.toBeNull()
  })
})

it('normaliseNumber', () => {
  expect(normaliseNumber('.5')).toBe('0.5')
  expect(normaliseNumber('-.5')).toBe('-0.5')
  expect(normaliseNumber('1,200')).toBe('1200')
  expect(normaliseNumber('+5')).toBe('5')
  expect(normaliseNumber('5.')).toBe('5')
  expect(normaliseNumber(' 48 ')).toBe('48')
})

it('isRealDate', () => {
  expect(isRealDate('2026-12-12')).toBe(true)
  expect(isRealDate('2028-02-29')).toBe(true)
  expect(isRealDate('2026-02-30')).toBe(false)
  expect(isRealDate('2026-13-01')).toBe(false)
  expect(isRealDate('2026-1-1')).toBe(false)
})

describe('responsibility rows', () => {
  it('round-trips odd lines', () => {
    for (const t of ['Customer IT: ports', 'no colon line', 'ALV: a: b', 'See https://x.y/z', 'A: b\nno colon\nALV: a: b']) {
      expect(formatResponsibility(parseResponsibility(t))).toBe(t)
    }
  })
  it('splits at the first colon-space', () => {
    expect(parseResponsibility('ALV: a: b')).toEqual([{ who: 'ALV', what: 'a: b' }])
    expect(parseResponsibility('See https://x.y/z')).toEqual([{ who: '', what: 'See https://x.y/z' }])
  })
  it('drops blank lines and empty rows', () => {
    expect(parseResponsibility('A: b\n\n  \nc')).toHaveLength(2)
    expect(formatResponsibility([{ who: '', what: '' }, { who: 'A', what: 'b' }, { who: ' ', what: ' ' }])).toBe('A: b')
  })
})
