'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { createRfi, deleteRfi, saveRfi, saveRfiTemplate, sendRfi } from '@/app/(app)/rfis/actions'
import { LoadError } from '@/components/load-error'
import { QuestionMenu } from '@/components/rfi/question-menu'
import { ResponsibilityRows } from '@/components/rfi/responsibility-rows'
import { RfiCodeDialog } from '@/components/rfi/rfi-code-dialog'
import { TemplateDialog } from '@/components/rfi/template-dialog'
import { SaveStatus } from '@/components/save-status'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PHOENIX } from '@/lib/az-clock'
import { optimisticMutationOptions, readOptimistic, useOptimisticData } from '@/lib/optimistic'
import { questionKind, questionNumbers, rfiProblem, sectionLetter, type RfiAnswers, type RfiKind, type RfiQuestion, type RfiSection } from '@/lib/rfi'
import { CHOICE_PRESETS, OTHER_CHOICE } from '@/lib/rfi-library'
import { fetchRfi, rfiKey, rfiStatusLabel, type RfiWithCustomer } from '@/lib/rfi-queries'
import { createClient } from '@/lib/supabase/client'

type Edit = Partial<RfiWithCustomer>
const apply = (r: RfiWithCustomer | null, e: Edit) => r && { ...r, ...e }
const sectionsOf = (r: { sections: unknown }) => (Array.isArray(r.sections) ? r.sections : []) as RfiSection[]
const newId = () => crypto.randomUUID()
const IMPACTS = [['', 'Not set'], ['yes', 'Yes'], ['no', 'No'], ['tbd', 'To be determined']] as const
const MAX_CHOICES = 6
const KINDS: [RfiKind, string][] = [['one', 'Tick one'], ['many', 'Tick many'], ['date', 'Date'], ['number', 'Number'], ['text', 'Text only']]
const isTick = (k: RfiKind) => k === 'one' || k === 'many'
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' })
const CODE_FIRST = "Set the customer's RFI code first."
const when = (at: string | null) => (at ? new Date(at).toLocaleString([], { timeZone: PHOENIX }) : 'not yet')
const swap = <T,>(a: T[], i: number, j: number) => {
  if (j < 0 || j >= a.length) return a
  const b = [...a]
  ;[b[i], b[j]] = [b[j], b[i]]
  return b
}

const HEADER = [['to_text', 'To'], ['from_text', 'From'], ['contact_text', 'Contact'], ['project_text', 'Project'],
  ['site_text', 'Site'], ['job_no_text', 'ALV job no.'], ['subject', 'Subject']] as const

// `locked`: opened from a job's list for its estimate's RFI, which is edited on the estimate.
export function RfiEditor({ id, locked }: { id: string; locked?: boolean }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const queryKey = rfiKey(id)
  const mutationKey = ['rfi-edit', id]
  const load = useQuery({ queryKey, queryFn: () => fetchRfi(createClient(), id) })
  const rfi = useOptimisticData<RfiWithCustomer | null, Edit>(queryKey, mutationKey, apply)
  const { mutate } = useMutation(optimisticMutationOptions<RfiWithCustomer | null, Edit>({
    queryClient, queryKey, mutationKey, apply,
    mutationFn: async (patch) => {
      const r = await saveRfi(id, patch as Parameters<typeof saveRfi>[1])
      if (!r.ok) throw new Error(r.message)
    },
    errorMessage: (_v, e) => `${e.message} Your change was undone.`,
  }))
  // 'send': asked before locking, then sends; 'change': the Change code link
  const [coding, setCoding] = useState<'send' | 'change' | null>(null)
  const [templating, setTemplating] = useState(false)
  const back = rfi?.estimate_id ? `/estimates/${rfi.estimate_id}?tab=rfis` : rfi?.job_id ? `/jobs/${rfi.job_id}?tab=rfis` : '/estimates'
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['rfis'] })

  const send = useMutation({
    // Same queue as the edits, so the lock runs after every pending save.
    scope: { id: JSON.stringify(mutationKey) },
    mutationFn: () => sendRfi(id),
    onSuccess: async (r) => {
      if (!r.ok && r.message === CODE_FIRST) {
        // the send may have moved the draft to the estimate's current customer; ask for that customer's code
        await queryClient.invalidateQueries({ queryKey })
        return setCoding('send')
      }
      if (!r.ok) return void toast.error(r.message)
      const a = document.createElement('a')
      a.href = `/rfis/${id}/pdf`
      a.download = ''
      a.click()
      try {
        await navigator.clipboard.writeText(r.url)
        toast.success('Locked. The PDF is downloading and the link is copied.')
      } catch {
        toast.success('Locked. The PDF is downloading; copy the link below.')
      }
      await refresh()
    },
    onError: () => toast.error('Couldn’t lock the RFI'),
  })
  // Queued behind pending edits so the template has what was just typed.
  const template = useMutation({
    scope: { id: JSON.stringify(mutationKey) },
    mutationFn: ({ name, replace }: { name: string; replace: boolean }) => saveRfiTemplate(id, name, replace),
    onSuccess: (r) => { if (r.ok) void queryClient.invalidateQueries({ queryKey: ['rfi-templates'] }) },
  })
  const copy = useMutation({
    mutationFn: () => createRfi({ copyFrom: id }),
    onSuccess: (r) => (r.ok ? router.push(`/rfis/${r.id}`) : toast.error(r.message)),
    onError: () => toast.error('Couldn’t create the RFI'),
  })
  const remove = useMutation({
    mutationFn: () => deleteRfi(id),
    onSuccess: async (r) => {
      if (!r.ok) return void toast.error(r.message)
      await refresh()
      router.push(back)
    },
    onError: () => toast.error('Couldn’t delete the RFI'),
  })

  if (!rfi) {
    if (load.isError) return <LoadError what="the RFI" onRetry={() => load.refetch()} />
    return <p className="text-sm text-ink-muted">{load.data === null ? 'That RFI was not found.' : 'Loading…'}</p>
  }

  const draft = rfi.status === 'draft'
  const readOnly = !draft || !!locked
  // after send, show what the customer got: answers' choice numbers refer to the snapshot
  const sections = sectionsOf(draft ? rfi : ((rfi.snapshot ?? {}) as { sections: unknown }))
  const numbers = questionNumbers(sections)
  const answers = (rfi.answers ?? {}) as RfiAnswers
  const problem = rfiProblem({ subject: rfi.subject, sections })
  const link = rfi.token && `${process.env.NEXT_PUBLIC_SITE_URL}/r/${rfi.token}`
  const save = (patch: Edit) => !readOnly && mutate(patch)
  // Built on every edit still saving, however fast they come.
  const editSections = (fn: (s: RfiSection[]) => RfiSection[]) => {
    const latest = readOptimistic<RfiWithCustomer | null, Edit>(queryClient, queryKey, mutationKey, apply)
    if (latest) save({ sections: fn(sectionsOf(latest)) as unknown as Edit['sections'] })
  }
  const editQuestion = (qid: string, patch: Partial<RfiQuestion>) => editSections((ss) =>
    ss.map((s) => ({ ...s, questions: s.questions.map((q) => (q.id === qid ? { ...q, ...patch } : q)) })))
  const setKind = (q: RfiQuestion, kind: RfiKind) => {
    const drop = !isTick(kind) && q.choices.length > 0
    if (drop && !confirm('This removes the question\'s choices.')) return
    editQuestion(q.id, { kind, ...(!isTick(kind) && { choices: [] }), ...(kind !== 'number' && { unit: undefined }) })
  }
  const applyPreset = (q: RfiQuestion, p: typeof CHOICE_PRESETS[number]) => {
    if (q.choices.length && !confirm('Replace this question\'s choices?')) return
    editQuestion(q.id, { choices: [...p.choices], ...(p === CHOICE_PRESETS[0] && { kind: 'one' as const }) })
  }
  const moveQuestion = (qid: string, to: string) => editSections((ss) => {
    const q = ss.flatMap((s) => s.questions).find((x) => x.id === qid)
    if (!q) return ss
    return ss.map((s) => ({ ...s, questions: s.id === to ? [...s.questions.filter((x) => x.id !== qid), q] : s.questions.filter((x) => x.id !== qid) }))
  })
  // Text saves when the field is left, like the other LVE forms; key remounts it when the saved value changes.
  const text = (value: string, onSave: (v: string) => void, props: { id?: string; 'aria-label'?: string; multiline?: boolean; placeholder?: string; maxLength?: number } = {}) => {
    const { multiline, ...rest } = props
    const common = { ...rest, defaultValue: value, readOnly, onBlur: (e: { target: { value: string } }) => e.target.value !== value && onSave(e.target.value) }
    // The field's name is in the key too: a question and its explanation are siblings, and two empty ones would share a key.
    const key = `${rest.id ?? rest['aria-label']}:${value}`
    return multiline ? <Textarea key={key} {...common} /> : <Input key={key} {...common} />
  }
  const impact = (k: 'cost_impact' | 'schedule_impact', label: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`rfi-${k}`}>{label}</Label>
      <select id={`rfi-${k}`} className="h-8 rounded-md border bg-background px-2 text-sm" disabled={readOnly}
        value={rfi[k] ?? ''} onChange={(e) => save({ [k]: (e.target.value || null) as RfiWithCustomer[typeof k] })}>
        {IMPACTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link className="text-sm underline" href={back}>Back</Link>
        <h1 className="text-xl font-semibold">{rfi.number ?? 'Draft RFI'}</h1>
        <span className="text-sm text-ink-muted">{rfiStatusLabel(rfi)}</span>
        {draft && !locked && (
          <button type="button" className="text-sm underline" onClick={() => setCoding('change')}>
            Change code{rfi.customer.rfi_code ? ` (${rfi.customer.rfi_code})` : ''}
          </button>
        )}
        <span className="ml-auto"><SaveStatus /></span>
      </div>

      {locked && draft && <p className="text-sm text-ink-muted">This RFI belongs to the estimate. Open it from the estimate to edit it.</p>}

      {draft ? !locked && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!problem || send.isPending} onClick={() => send.mutate()}>Lock and download</Button>
            <Button variant="outline" nativeButton={false} render={<a href={`/rfis/${id}/pdf?inline=1`} target="_blank" rel="noreferrer" />}>Preview PDF</Button>
            <Button variant="outline" onClick={() => setTemplating(true)}>Save as template</Button>
            <Button variant="outline" className="ml-auto" disabled={remove.isPending}
              onClick={() => confirm('Delete this draft RFI?') && remove.mutate()}>Delete</Button>
          </div>
          {problem && <p className="text-sm text-ink-muted">{problem}</p>}
        </div>
      ) : (
        <section className="flex flex-col gap-2 rounded-md border p-3 text-sm" aria-label="RFI link">
          {link && (
            <div className="flex flex-wrap items-center gap-2">
              <input readOnly aria-label="Link" className="h-8 min-w-0 flex-1 basis-40 rounded-md border bg-muted px-2 font-mono text-xs" value={link} />
              <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied')).catch(() => toast.error('Couldn’t copy the link'))}>Copy link</Button>
              <a className="text-sm underline" href={`/rfis/${id}/pdf`} download>Download PDF</a>
            </div>
          )}
          <div>Status {rfiStatusLabel(rfi)}</div>
          <div>Sent {when(rfi.sent_at)}</div>
          <div>First viewed {when(rfi.first_viewed_at)}</div>
          <div>Views {rfi.view_count}</div>
          {rfi.status === 'answered' && <div>Answered by {rfi.answered_name} ({rfi.answered_email}) {when(rfi.answered_at)}</div>}
          {!locked && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={copy.isPending} onClick={() => copy.mutate()}>New RFI from this one</Button>
              <Button size="sm" variant="outline" onClick={() => setTemplating(true)}>Save as template</Button>
            </div>
          )}
        </section>
      )}

      <section className="grid gap-3 sm:grid-cols-2" aria-label="Header">
        {HEADER.map(([k, label]) => (
          <div key={k} className={`flex flex-col gap-1.5 ${k === 'subject' ? 'sm:col-span-2' : ''}`}>
            <Label htmlFor={`rfi-${k}`}>{label}</Label>
            {text(rfi[k], (v) => save({ [k]: v }), { id: `rfi-${k}` })}
          </div>
        ))}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rfi-due">Response needed by</Label>
          <Input id="rfi-due" type="date" readOnly={readOnly} value={rfi.response_needed_by ?? ''}
            onChange={(e) => save({ response_needed_by: e.target.value || null })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {impact('cost_impact', 'Cost impact')}
          {impact('schedule_impact', 'Schedule impact')}
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="rfi-background">Background</Label>
          {text(rfi.background, (v) => save({ background: v }), { id: 'rfi-background', multiline: true })}
          <p className="text-sm text-amber-700">Please don&apos;t type passwords or other credentials here; send them to ALV securely.</p>
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span id="rfi-responsibility" className="text-sm font-medium">Division of responsibility</span>
          <div role="group" aria-labelledby="rfi-responsibility">
            <ResponsibilityRows value={rfi.responsibility} readOnly={readOnly} customer={rfi.customer.company_name || rfi.customer.name}
              onSave={(v) => save({ responsibility: v })} />
          </div>
        </div>
      </section>

      {sections.map((s, si) => (
        <section key={s.id} className="flex flex-col gap-3 rounded-md border p-3" aria-label={`Section ${sectionLetter(si)}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{sectionLetter(si)}.</span>
            <div className="min-w-0 flex-1">
              {text(s.title, (v) => editSections((ss) => ss.map((x) => (x.id === s.id ? { ...x, title: v } : x))), { 'aria-label': 'Section title', placeholder: 'Section title' })}
            </div>
            {!readOnly && (
              <>
                <Button size="sm" variant="outline" aria-label={`Move section ${sectionLetter(si)} up`} disabled={si === 0} onClick={() => editSections((ss) => swap(ss, si, si - 1))}>Up</Button>
                <Button size="sm" variant="outline" aria-label={`Move section ${sectionLetter(si)} down`} disabled={si === sections.length - 1} onClick={() => editSections((ss) => swap(ss, si, si + 1))}>Down</Button>
                <Button size="sm" variant="outline" aria-label={`Delete section ${sectionLetter(si)}`}
                  onClick={() => (!s.questions.length || confirm(`Delete section ${sectionLetter(si)} and its questions?`)) && editSections((ss) => ss.filter((x) => x.id !== s.id))}>
                  Delete
                </Button>
              </>
            )}
          </div>

          {s.questions.map((q, qi) => {
            const ans = answers[q.id]
            const kind = questionKind(q)
            const n = numbers.get(q.id)
            const choiceInputs = !isTick(kind) ? [] : readOnly || q.choices.length >= MAX_CHOICES ? q.choices : [...q.choices, '']
            return (
              <div key={q.id} className="flex flex-col gap-2 border-t pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Q{numbers.get(q.id)}</span>
                  {!readOnly && (
                    <>
                      <Button size="xs" variant="outline" aria-label={`Move Q${numbers.get(q.id)} up`} disabled={qi === 0}
                        onClick={() => editSections((ss) => ss.map((x) => (x.id === s.id ? { ...x, questions: swap(x.questions, qi, qi - 1) } : x)))}>Up</Button>
                      <Button size="xs" variant="outline" aria-label={`Move Q${numbers.get(q.id)} down`} disabled={qi === s.questions.length - 1}
                        onClick={() => editSections((ss) => ss.map((x) => (x.id === s.id ? { ...x, questions: swap(x.questions, qi, qi + 1) } : x)))}>Down</Button>
                      {sections.length > 1 && (
                        <select aria-label="Move to section" className="h-6 rounded-md border bg-background px-1 text-xs" value=""
                          onChange={(e) => e.target.value && moveQuestion(q.id, e.target.value)}>
                          <option value="">Move to section…</option>
                          {sections.map((t, ti) => t.id !== s.id && <option key={t.id} value={t.id}>{sectionLetter(ti)}. {t.title}</option>)}
                        </select>
                      )}
                      <Button size="xs" variant="outline" aria-label={`Delete Q${numbers.get(q.id)}`}
                        onClick={() => editSections((ss) => ss.map((x) => (x.id === s.id ? { ...x, questions: x.questions.filter((y) => y.id !== q.id) } : x)))}>Delete</Button>
                    </>
                  )}
                </div>
                {text(q.text, (v) => editQuestion(q.id, { text: v }), { 'aria-label': `Q${numbers.get(q.id)} question`, placeholder: 'Question', multiline: true })}
                {text(q.detail, (v) => editQuestion(q.id, { detail: v }), { 'aria-label': `Q${numbers.get(q.id)} explanation`, placeholder: 'Explanation (optional)', multiline: true })}
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={`Q${n} answer type`} className="h-8 rounded-md border bg-background px-2 text-sm" disabled={readOnly}
                    value={kind} onChange={(e) => setKind(q, e.target.value as RfiKind)}>
                    {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {kind === 'number' && (
                    <div className="w-36">{text(q.unit ?? '', (v) => editQuestion(q.id, { unit: v.trim().slice(0, 12) }), { 'aria-label': `Q${n} unit`, placeholder: 'Unit (optional)', maxLength: 12 })}</div>
                  )}
                  {isTick(kind) && !readOnly && (
                    <>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button size="sm" variant="outline" aria-label={`Q${n} presets`} />}>Presets</DropdownMenuTrigger>
                        <DropdownMenuContent className="w-auto">
                          {CHOICE_PRESETS.map((p) => <DropdownMenuItem key={p.label} onClick={() => applyPreset(q, p)}>{p.label}</DropdownMenuItem>)}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button size="sm" variant="outline" aria-label={`Q${n} add Other`} disabled={q.choices.length >= MAX_CHOICES || q.choices.includes(OTHER_CHOICE)}
                        onClick={() => editQuestion(q.id, { choices: [...q.choices, OTHER_CHOICE] })}>Add &quot;Other&quot;</Button>
                    </>
                  )}
                </div>
                <div className="flex flex-col gap-1 pl-4">
                  {choiceInputs.map((c, ci) => (
                    <div key={`${ci}-${c}`} className="flex items-center gap-2">
                      {ans && <span aria-hidden className="w-4">{ans.choices.includes(ci) ? '☑' : '☐'}</span>}
                      <div className="flex-1">
                        {text(c, (v) => editQuestion(q.id, { choices: q.choices.map((x, i) => (i === ci ? v : x)).concat(ci === q.choices.length ? [v] : []).filter((x) => x.trim()) }),
                          { 'aria-label': `Q${numbers.get(q.id)} choice ${ci + 1}`, placeholder: ci === q.choices.length ? 'Add a choice (a blank is ______)' : undefined })}
                      </div>
                    </div>
                  ))}
                </div>
                {ans && (
                  <div className="rounded-md bg-muted/40 p-2 text-sm">
                    {ans.value && (kind === 'date' || kind === 'number') && (
                      <div><span className="font-medium">Answer: </span>{kind === 'date' ? longDate(ans.value) : `${ans.value}${q.unit ? ` ${q.unit}` : ''}`}</div>
                    )}
                    <span className="font-medium">Response: </span>
                    <span className="whitespace-pre-wrap">{ans.text || '(none)'}</span>
                  </div>
                )}
              </div>
            )
          })}
          {!readOnly && <QuestionMenu onAdd={(nq) => editSections((ss) => ss.map((x) => (x.id === s.id ? { ...x, questions: [...x.questions, nq] } : x)))} />}
        </section>
      ))}
      {!readOnly && (
        <Button variant="outline" className="self-start" onClick={() => editSections((ss) => [...ss, { id: newId(), title: '', questions: [] }])}>
          Add section
        </Button>
      )}

      {templating && (
        <TemplateDialog subject={rfi.subject} onClose={() => setTemplating(false)}
          save={(name, replace) => template.mutateAsync({ name, replace })} />
      )}

      {coding && (
        <RfiCodeDialog customer={rfi.customer} submit={coding === 'send' ? 'Save and lock' : 'Save'} onClose={() => setCoding(null)}
          onSaved={async () => {
            const then = coding
            setCoding(null)
            await queryClient.invalidateQueries({ queryKey })
            if (then === 'send') send.mutate()
          }} />
      )}
    </div>
  )
}
