'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { SignaturePad } from '@/components/closeout/signature-pad'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { signFieldsProblem, totalWithAlternates } from '@/lib/e-signing'
import { formatCents } from '@/lib/money'
import { alternatesNote, showOf, type ProposalSnapshot } from '@/lib/proposal'

const box = 'size-5 shrink-0 accent-neutral-900'
const row = 'flex min-h-11 items-center gap-3 text-base'

// The customer's signing form under the proposal: Sign and accept opens it, Sign proposal sends it to the sign route.
export function SignForm({ token, snapshot: s }: { token: string; snapshot: ProposalSnapshot }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState(s.customer.companyName || s.customer.name)
  const [ids, setIds] = useState<string[]>([])
  const [typed, setTyped] = useState(false)
  const [png, setPng] = useState<Blob | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const priced = showOf(s).alternates === 'priced'

  if (!open) return <Button className="h-11 self-start px-5 text-base" onClick={() => setOpen(true)}>Sign and accept</Button>

  async function sign(e: React.FormEvent) {
    e.preventDefault()
    const problem = signFieldsProblem({ name, title, company, alternateIds: ids, typed, agreed })
      ?? (!typed && !png ? 'Draw your signature, or tick Use my typed name as signature.' : null)
    if (problem) return setError(problem)
    setError(null)
    setBusy(true)
    const form = new FormData()
    form.set('name', name)
    form.set('title', title)
    form.set('company', company)
    ids.forEach((id) => form.append('alternate', id))
    form.set('typed', typed ? 'yes' : 'no')
    form.set('agree', 'yes')
    if (!typed && png) form.set('signature', png, 'signature.png')
    try {
      const res = await fetch(`/p/${encodeURIComponent(token)}/sign`, { method: 'POST', body: form })
      const body = await res.json().catch(() => ({ message: '' }))
      if (!res.ok) return setError(body.message || 'Couldn’t sign the proposal. Try again.')
      router.refresh()
    } catch {
      setError('Couldn’t reach us. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, opts: { required?: boolean; autoComplete?: string } = {}) => (
    <label className="flex flex-col gap-1 text-base">
      {label}
      <Input className="h-11 text-base md:text-base" value={value} maxLength={200} onChange={(e) => set(e.target.value)} {...opts} />
    </label>
  )

  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={sign} aria-label="Sign this proposal" noValidate>
      {field('Full name', name, setName, { required: true, autoComplete: 'name' })}
      {field('Title (optional)', title, setTitle, { autoComplete: 'organization-title' })}
      {field('Company', company, setCompany, { autoComplete: 'organization' })}

      {s.alternates.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-base font-medium">Options to include</legend>
          {s.alternates.map((a) => (
            <label key={a.id} className={row}>
              <input type="checkbox" className={box} checked={ids.includes(a.id)}
                onChange={(e) => setIds((cur) => (e.target.checked ? [...cur, a.id] : cur.filter((x) => x !== a.id)))} />
              <span className="min-w-0 flex-1 break-words">{a.name}</span>
              {a.priceCents !== null && <span className="tabular-nums">{formatCents(a.priceCents)}</span>}
            </label>
          ))}
          {priced && (
            <p className="mt-1 flex border-t pt-2 text-base font-semibold tabular-nums">
              Total with your choices<span className="ml-auto">{formatCents(totalWithAlternates(s, ids))}</span>
            </p>
          )}
          {priced && alternatesNote(s) && <p className="text-sm text-neutral-600">Alternates are priced before tax.</p>}
        </fieldset>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-base font-medium">Signature</span>
        {typed
          ? <p className="min-h-11 rounded-md border px-3 py-2 font-serif text-2xl italic break-words">{name || 'Your typed name'}</p>
          : <SignaturePad onChange={setPng} />}
        <label className={row}>
          <input type="checkbox" className={box} checked={typed} onChange={(e) => { setTyped(e.target.checked); setPng(null) }} />
          Use my typed name as signature
        </label>
      </div>

      <label className={row}>
        <input type="checkbox" className={box} checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I have read and agree to this proposal and its terms
      </label>
      {error && <p role="alert" className="text-base text-red-700">{error}</p>}
      <Button type="submit" className="h-11 self-start px-5 text-base" disabled={busy}>{busy ? 'Signing…' : 'Sign proposal'}</Button>
    </form>
  )
}
