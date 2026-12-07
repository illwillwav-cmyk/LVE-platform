// RFI logic: types, numbering, validation and the snapshot the PDF and the public answer page read.
// Pure TypeScript, no I/O.
import type { Database } from './database.types'

export type RfiKind = 'one' | 'many' | 'date' | 'number' | 'text'
export type RfiQuestion = { id: string; text: string; detail: string; choices: string[]; kind?: RfiKind; unit?: string }
export type RfiSection = { id: string; title: string; questions: RfiQuestion[] }
export type RfiImpact = 'yes' | 'no' | 'tbd' | null
export type RfiSnapshot = {
  to: string; from: string; contact: string; project: string; site: string; jobNo: string
  subject: string; customerLine: string; responseNeededBy: string | null
  costImpact: RfiImpact; scheduleImpact: RfiImpact
  background: string; responsibility: string; sections: RfiSection[]
  number?: string; issued?: string
}
export type RfiAnswers = Record<string, { choices: number[]; text: string; value?: string }>
type RfiRow = Database['public']['Tables']['rfis']['Row']

const MAX_CHOICES = 6
const MAX_ANSWER_TEXT = 4000
const MAX_UNIT = 12
const KINDS: RfiKind[] = ['one', 'many', 'date', 'number', 'text']

// A question with no (or an unknown) kind was sent before kinds existed: it is tick-many.
export const questionKind = (q: { kind?: unknown }): RfiKind => (KINDS.includes(q.kind as RfiKind) ? (q.kind as RfiKind) : 'many')

export function isRealDate(s: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// What a customer may type into a number box, made into the stored form ('1,200' -> '1200', '.5' -> '0.5').
export function normaliseNumber(s: string): string {
  let n = s.trim().replace(/,/g, '').replace(/^\+/, '')
  n = n.replace(/^(-?)\./, '$10.').replace(/\.$/, '')
  return n
}

export function parseResponsibility(text: string): { who: string; what: string }[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.indexOf(': ')
    return i < 0 ? { who: '', what: l } : { who: l.slice(0, i).trim(), what: l.slice(i + 2).trim() }
  })
}

export function formatResponsibility(rows: { who: string; what: string }[]): string {
  return rows
    .map((r) => ({ who: r.who.trim(), what: r.what.trim() }))
    .filter((r) => r.who || r.what)
    .map((r) => (r.who ? `${r.who}: ${r.what}` : r.what))
    .join('\n')
}

export function suggestRfiCode(customerName: string): string {
  const words = customerName.split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9]/g, '').toUpperCase()).filter(Boolean)
  if (words.length === 0) return ''
  if (words.length === 1) return words[0].slice(0, 6)
  let code = words.map((w) => w[0]).join('')
  if (code.length < 2) code += words[0].slice(1)
  return code.slice(0, 12)
}

export const isRfiCode = (s: string) => /^[A-Z0-9]{2,12}$/.test(s)

export const formatRfiNumber = (code: string, seq: number) => `ALV-RFI-${code}-${String(seq).padStart(3, '0')}`

export function questionNumbers(sections: RfiSection[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of sections) for (const q of s.questions) out.set(q.id, out.size + 1)
  return out
}

export function sectionLetter(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

export function rfiProblem(r: { subject: string; sections: RfiSection[] }): string | null {
  if (!r.subject.trim()) return 'Add a subject.'
  const qs = r.sections.flatMap((s) => s.questions)
  if (qs.length === 0) return 'Add at least one question.'
  if (qs.some((q) => !q.text.trim())) return 'Every question needs its text.'
  if (qs.some((q) => q.choices.filter((c) => c.trim()).length > MAX_CHOICES)) return 'A question can have at most 6 choices.'
  const nums = questionNumbers(r.sections)
  const bare = qs.find((q) => (q.kind === 'one' || q.kind === 'many') && q.choices.filter((c) => c.trim()).length === 0)
  if (bare) return `Q${nums.get(bare.id)} needs at least one choice.`
  return null
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

// sections is Json in the database; coerce it so a bad row cannot crash the PDF or the answer page.
export function cleanSections(json: unknown): RfiSection[] {
  return arr(json).map((s) => {
    const sec = rec(s)
    return {
      id: str(sec.id), title: str(sec.title),
      questions: arr(sec.questions).map((q) => {
        const qu = rec(q)
        const kind = KINDS.includes(qu.kind as RfiKind) ? (qu.kind as RfiKind) : undefined
        const unit = kind === 'number' ? str(qu.unit).slice(0, MAX_UNIT) : ''
        const choices = kind === 'date' || kind === 'number' || kind === 'text' ? [] : arr(qu.choices).map(str).filter(Boolean)
        return { id: str(qu.id), text: str(qu.text), detail: str(qu.detail), choices, ...(kind && { kind }), ...(unit && { unit }) }
      }),
    }
  })
}

export function buildRfiSnapshot(row: RfiRow, customerLine: string): RfiSnapshot {
  return {
    to: row.to_text, from: row.from_text, contact: row.contact_text, project: row.project_text,
    site: row.site_text, jobNo: row.job_no_text, subject: row.subject.trim(), customerLine,
    responseNeededBy: row.response_needed_by, costImpact: row.cost_impact, scheduleImpact: row.schedule_impact,
    background: row.background, responsibility: row.responsibility, sections: cleanSections(row.sections),
  }
}

// Mirrors answer_rfi in SQL so the route can answer with a friendly 400 before calling it.
export function answersProblem(snapshot: RfiSnapshot, a: unknown): string | null {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return 'The answers are not in the right form.'
  const qs = new Map(snapshot.sections.flatMap((s) => s.questions).map((q) => [q.id, q]))
  const nums = questionNumbers(snapshot.sections)
  for (const [id, v] of Object.entries(a)) {
    const question = qs.get(id)
    if (!question) return 'An answer is for a question that is not in this RFI.'
    const n = question.choices.length
    const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : []
    if (!keys.includes('choices') || !keys.includes('text') || keys.some((k) => !['choices', 'text', 'value'].includes(k))) return 'An answer is not in the right form.'
    const { choices, text, value = '' } = v as { choices: unknown; text: unknown; value?: unknown }
    if (!Array.isArray(choices) || !choices.every((c) => Number.isInteger(c) && c >= 0 && c < n)) return 'An answer picks a choice that does not exist.'
    if (typeof text !== 'string' || typeof value !== 'string') return 'An answer is not in the right form.'
    if (text.length > MAX_ANSWER_TEXT) return 'An answer is too long (4,000 characters at most).'
    const kind = questionKind(question)
    const label = `Q${nums.get(id)}`
    if (kind === 'one' && choices.length > 1) return `Pick one answer for ${label}.`
    if (kind === 'date' || kind === 'number' || kind === 'text') { if (choices.length) return `An answer for ${label} does not fit the question.` }
    else if (value !== '') return `An answer for ${label} does not fit the question.`
    if (kind === 'date' && value !== '' && !isRealDate(value)) return `Enter a date for ${label}.`
    if (kind === 'number' && value !== '' && (value.length > 12 || !/^-?[0-9]+(\.[0-9]+)?$/.test(value))) return `Enter a number for ${label}.`
    if (kind === 'text' && value !== '') return `An answer for ${label} does not fit the question.`
  }
  return null
}

// Mirrors answer_rfi's name and email checks (the page and the route both use it).
export function answererProblem(name: unknown, email: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'Enter your name.'
  if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return 'Enter a valid email address.'
  if (name.trim().length > 200 || email.trim().length > 320) return 'Your name or email is too long.'
  return null
}

export function rfiFileName(number: string, subject: string): string {
  const clean = (s: string) => s.replace(/[/\\:*?"<>|]/g, '').trim()
  const room = 120 - '.pdf'.length - number.length - 1
  return `${number} ${clean(subject).slice(0, Math.max(room, 0)).trim()}.pdf`
}

export function defaultRfiHeader(
  src: { customer: { name: string; company_name: string }; title: string; site: string; jobNo: string },
  me: { from: string; contact: string },
): Pick<RfiRow, 'to_text' | 'project_text' | 'site_text' | 'job_no_text' | 'from_text' | 'contact_text'> {
  const { name, company_name: company } = src.customer
  return {
    to_text: company && name ? `${company}, Attn: ${name}` : company || name,
    project_text: src.title, site_text: src.site, job_no_text: src.jobNo,
    from_text: me.from, contact_text: me.contact,
  }
}

// An estimate's RFIs reference it with on delete restrict; say so instead of the raw foreign-key error.
export function deleteProblem(error: unknown): string | null {
  const e = error as { code?: string; message?: string } | null
  return e?.code === '23503' && /\brfis\b/.test(e.message ?? '') ? 'This estimate has RFIs. Delete its RFIs first.' : null
}
