'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { answererProblem, normaliseNumber, questionKind, questionNumbers, sectionLetter, type RfiAnswers, type RfiSnapshot } from '@/lib/rfi'

const MAX_TEXT = 4000
const box = 'size-5 shrink-0 accent-neutral-900'
const row = 'flex min-h-11 items-center gap-3 text-base'
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' })
const phoenix = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Phoenix', dateStyle: 'long', timeStyle: 'short' })

// The questions with their choices and Response boxes, then name, email and Submit. Once answered (here, or found
// answered on load or by a 409), the same questions read-only with the stored answers.
export function AnswerForm({ token, snapshot: s, answered }: {
  token: string; snapshot: RfiSnapshot; answered: { answers: RfiAnswers; name: string; at: string } | null
}) {
  const router = useRouter()
  const nums = questionNumbers(s.sections)
  const [answers, setAnswers] = useState<RfiAnswers>({})
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const get = (id: string) => answers[id] ?? { choices: [], text: '' }
  const set = (id: string, a: RfiAnswers[string]) => setAnswers((cur) => ({ ...cur, [id]: a }))
  const shown = answered?.answers ?? answers

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = answererProblem(name, email)
    if (problem) return setError(problem)
    const qs = s.sections.flatMap((x) => x.questions)
    const empty = qs.some((q) => !get(q.id).choices.length && !get(q.id).text.trim() && !get(q.id).value?.trim())
    if (empty && !confirm('Some questions have no answer. Submit anyway?')) return
    // '.5' and '1,200' are fine to type; the stored form is '0.5' and '1200'
    const sent = Object.fromEntries(Object.entries(answers).map(([id, a]) =>
      [id, a.value !== undefined && qs.some((q) => q.id === id && questionKind(q) === 'number') ? { ...a, value: normaliseNumber(a.value) } : a]))
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`/r/${encodeURIComponent(token)}/answer`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: sent, name: name.trim(), email: email.trim() }),
      })
      const body = await res.json().catch(() => ({ message: '' }))
      if (res.status === 409) setNotice('This RFI was already answered.')
      else if (!res.ok) return setError(body.message || 'Couldn’t send your answers. Try again.')
      router.refresh()   // the page comes back answered, with the stored answers
    } catch {
      setError('Couldn’t reach us. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const questions = s.sections.map((sec, i) => (
    <section key={sec.id} className="flex flex-col gap-4">
      <h2 className="border-b border-neutral-900 pb-1 text-base font-semibold uppercase">{`${sectionLetter(i)}   ${sec.title}`}</h2>
      {sec.questions.map((q) => {
        const a = answered ? (shown[q.id] ?? { choices: [], text: '' }) : get(q.id)
        const n = nums.get(q.id)
        const kind = questionKind(q)
        const v = a.value ?? ''
        const unit = q.unit?.trim() ?? ''
        return (
          <fieldset key={q.id} className="flex min-w-0 flex-col gap-2">
            <legend className="text-base font-semibold break-words"><span className="mr-2 text-neutral-500">{`Q${n}`}</span>{q.text}</legend>
            {q.detail && <p className="text-sm break-words text-neutral-600">{q.detail}</p>}
            {q.choices.map((c, ci) => answered ? (
              // a disabled checkbox greys out the tick; a drawn box keeps the answer readable
              <div key={ci} className={row}>
                <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center border ${kind === 'one' ? 'rounded-full' : 'rounded'} border-neutral-700 text-sm font-bold`}>{a.choices.includes(ci) ? '✓' : ''}</span>
                <span className="sr-only">{a.choices.includes(ci) ? 'Chosen:' : 'Not chosen:'}</span>
                <span className="min-w-0 flex-1 break-words">{c}</span>
              </div>
            ) : kind === 'one' ? (
              <label key={ci} className={row}>
                <input type="radio" name={`q-${q.id}`} className={box} checked={a.choices.includes(ci)} onChange={() => set(q.id, { ...a, choices: [ci] })} />
                <span className="min-w-0 flex-1 break-words">{c}</span>
              </label>
            ) : (
              <label key={ci} className={row}>
                <input type="checkbox" className={box} checked={a.choices.includes(ci)}
                  onChange={(e) => set(q.id, { ...a, choices: e.target.checked ? [...a.choices, ci].sort((x, y) => x - y) : a.choices.filter((x) => x !== ci) })} />
                <span className="min-w-0 flex-1 break-words">{c}</span>
              </label>
            ))}
            {!answered && kind === 'one' && q.choices.length > 0 && (
              <Button type="button" variant="outline" className="h-11 self-start text-base" aria-label={`Clear Q${n}`}
                disabled={!a.choices.length} onClick={() => set(q.id, { ...a, choices: [] })}>Clear</Button>
            )}
            {kind === 'date' && (answered ? (
              <p className="text-base">{`Date: ${v ? longDate(v) : 'No date'}`}</p>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-neutral-500 uppercase">Date</span>
                <Input type="date" className="h-11 w-auto self-start text-base md:text-base" value={v} onChange={(e) => set(q.id, { ...a, value: e.target.value })} />
              </label>
            ))}
            {kind === 'number' && (answered ? (
              <p className="text-base">{v ? `${v}${unit ? ` ${unit}` : ''}` : 'No number'}</p>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-neutral-500 uppercase">Number</span>
                <span className="flex items-center gap-2">
                  <Input inputMode="decimal" className="h-11 w-40 text-base md:text-base" value={v} maxLength={20} onChange={(e) => set(q.id, { ...a, value: e.target.value })} />
                  {unit && <span className="text-base">{unit}</span>}
                </span>
              </label>
            ))}
            {answered ? (
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-neutral-500 uppercase">Response</span>
                <p className="text-base break-words whitespace-pre-wrap">{a.text.trim() || 'No response'}</p>
              </div>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-neutral-500 uppercase">Response</span>
                <Textarea className="min-h-20 text-base md:text-base" value={a.text} maxLength={MAX_TEXT}
                  aria-describedby={`count-${q.id}`} onChange={(e) => set(q.id, { ...a, text: e.target.value })} />
                <span id={`count-${q.id}`} className="self-end text-xs text-neutral-500 tabular-nums">{`${a.text.length.toLocaleString('en-US')} / 4,000`}</span>
              </label>
            )}
          </fieldset>
        )
      })}
    </section>
  ))
  const closing = <p className="text-base">{`Please return this RFI to ${s.from.split(',')[0]} at ${s.contact}. Answers may change the scope and price of this work; ALV will confirm any changes in writing before work begins.`}</p>

  if (answered) {
    return (
      <div className="flex flex-col gap-6">
        <div role="status" className="flex flex-col gap-2 rounded-md border border-green-300 bg-green-50 px-3 py-3 text-base text-green-900">
          <p className="font-semibold">{notice ?? 'Thank you. ALV has your answers.'}</p>
          <p>{`Answered by ${answered.name}, ${phoenix(answered.at)}`}</p>
          <a className="flex h-11 items-center self-start underline" href={`/r/${token}/pdf`}>Download PDF</a>
        </div>
        {questions}
      </div>
    )
  }

  return (
    <form className="flex min-w-0 flex-col gap-6" onSubmit={submit} aria-label="Answer this RFI" noValidate>
      {questions}
      {closing}
      <section className="flex flex-col gap-4 border-t pt-4">
        <label className="flex flex-col gap-1 text-base">
          Your name
          <Input className="h-11 text-base md:text-base" value={name} maxLength={200} required autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-base">
          Your email
          <Input className="h-11 text-base md:text-base" type="email" value={email} maxLength={320} required autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
        </label>
        <p className="text-sm text-neutral-600">Please don&apos;t type passwords or other credentials here; send them to ALV securely.</p>
        {error && <p role="alert" className="text-base text-red-700">{error}</p>}
        <Button type="submit" className="h-11 self-start px-5 text-base" disabled={busy}>{busy ? 'Sending…' : 'Submit answers'}</Button>
      </section>
    </form>
  )
}
