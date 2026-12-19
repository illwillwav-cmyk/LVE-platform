'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, TriangleAlert, Upload } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { sendProposal, type SendResult } from '@/app/(app)/actions'
import { EmailProposalDialog, emailSetUpQuery, ProposalEmailLog } from '@/components/estimate/email-proposal'
import { useChecks } from '@/components/estimate/use-checks'
import { ProposalView } from '@/components/estimate/proposal-view'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PHOENIX, phoenixToday } from '@/lib/az-clock'
import type { CheckResult } from '@/lib/checks'
import type { Database } from '@/lib/database.types'
import type { EstimateData } from '@/lib/estimate-data'
import type { LabourClassRow } from '@/lib/library'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import type { EstimateTotals } from '@/lib/pricing'
import { buildProposalSnapshot, fetchProposalParts, needsParts, presets, resolveShow, type PriceDisplay, type ProposalShow, type ProposalSnapshot } from '@/lib/proposal'
import { sendGate } from '@/lib/proposal-send-checks'
import { createClient } from '@/lib/supabase/client'

type ProposalRow = Database['public']['Tables']['proposals']['Row']
type Edit = Partial<ProposalRow>
const apply = (p: ProposalRow | null, e: Edit) => p && { ...p, ...e }

const displays: { value: PriceDisplay; label: string; help: string }[] = [
  { value: 'lump_sum', label: 'Lump sum', help: 'Lists the scope and quantities with one price for the job.' },
  { value: 'by_section', label: 'By section', help: 'Shows a price for each section; lines show quantities only.' },
  { value: 'itemised', label: 'Itemised', help: 'Shows a price on every line and section.' },
]
const presetKeys = Object.keys(presets.lump_sum) as (keyof typeof presets.lump_sum)[]
type Toggle = Exclude<keyof ProposalShow, 'alternates' | 'sectionTotalsPosition'>
// In the order they appear on the proposal. ofLines: only means something while line items are shown.
const toggles: { key: Toggle; label: string; ofLines?: boolean }[] = [
  { key: 'company', label: 'Logo and company details' },
  { key: 'sectionTotals', label: 'Section totals' },
  { key: 'lines', label: 'Line items' },
  { key: 'quantities', label: 'Quantities', ofLines: true },
  { key: 'unitPrices', label: 'Unit prices', ofLines: true },
  { key: 'linePrices', label: 'Line prices', ofLines: true },
  { key: 'materialColumn', label: 'Material column' },
  { key: 'separateLabour', label: 'Separate labor into its own line' },
  { key: 'partNumbers', label: 'Manufacturer and part number', ofLines: true },
  { key: 'hardwareKit', label: 'Hardware as one kit line', ofLines: true },
  { key: 'split', label: 'Labor and material as two amounts' },
  { key: 'labourHours', label: 'Labor hours' },
  { key: 'tax', label: 'Tax line' },
  { key: 'inclusions', label: 'Inclusions' },
  { key: 'exclusions', label: 'Exclusions' },
  { key: 'terms', label: 'Terms' },
  { key: 'signature', label: 'Signature block' },
]
const texts = [['scope', 'Scope'], ['inclusions', 'Inclusions'], ['exclusions', 'Exclusions'], ['terms', 'Terms']] as const

const companyQuery = {
  queryKey: ['company-settings'],
  queryFn: async () => {
    const { data, error } = await createClient().from('company_settings').select('*').single()
    if (error) throw error
    return data
  },
}

// The row is created on first open of the tab, prefilled from the company defaults. A locked version gets none.
async function loadProposal(versionId: string, locked: boolean): Promise<ProposalRow | null> {
  const db = createClient()
  const find = () => db.from('proposals').select('*').eq('version_id', versionId).maybeSingle()
  const found = await find()
  if (found.error) throw found.error
  if (found.data || locked) return found.data
  const { data: c, error } = await db.from('company_settings').select('default_inclusions, default_exclusions, default_terms').single()
  if (error) throw error
  // Another tab may create it first: do nothing on conflict, then read whichever row won.
  const created = await db.from('proposals').upsert(
    { version_id: versionId, inclusions: c.default_inclusions, exclusions: c.default_exclusions, terms: c.default_terms },
    { onConflict: 'version_id', ignoreDuplicates: true },
  )
  if (created.error) throw created.error
  const again = await find()
  if (again.error) throw again.error
  return again.data
}

const linkFor = (token: string) => `${process.env.NEXT_PUBLIC_SITE_URL}/p/${token}`
const when = (at: string | null) => (at ? new Date(at).toLocaleString([], { timeZone: PHOENIX }) : 'not yet')

type Wording = { priceDisplay: PriceDisplay; options?: unknown; scope: string; inclusions: string; exclusions: string; terms: string }

// A project passes `preview` (its phases priced) instead of `totals`, and `send`/`onSent` for its own send.
// `onFix` takes a check's Fix from the Send box to the line it names.
export function ProposalForm({ data, totals, classes, onAddExtraLabour, preview, send: sendWith, onSent, onFix }: {
  data: EstimateData; totals?: EstimateTotals; classes?: LabourClassRow[]
  onAddExtraLabour?: (hours: number, label?: string, classId?: string) => void
  preview?: (p: Wording, company: ProposalSnapshot['company'], today: string) => ProposalSnapshot | null
  send?: (opts: { confirmWarnings: boolean; today: string }) => Promise<SendResult>
  onSent?: () => void
  onFix?: (r: CheckResult) => void
}) {
  const [extraHours, setExtraHours] = useState('2')
  const [extraLabel, setExtraLabel] = useState('Additional Labor')
  const [extraClassId, setExtraClassId] = useState('')
  const [pushedQuote, setPushedQuote] = useState<{ quoteNumber: string; webUri: string } | null>(null)
  const queryClient = useQueryClient()

  const estJobber = data.estimate as typeof data.estimate & {
    jobber_quote_number?: string | null
    jobber_quote_url?: string | null
    jobber_pushed_at?: string | null
  }
  const jobberQuoteUrl = pushedQuote?.webUri || estJobber.jobber_quote_url || null
  const jobberQuoteNumber = pushedQuote?.quoteNumber || estJobber.jobber_quote_number || null

  const pushToJobber = useMutation({
    // Same queue as the estimate's own edits, so the push reads the quote only after every pending save lands.
    scope: { id: JSON.stringify(['estimate-edit', data.estimate.id]) },
    mutationFn: async () => {
      const res = await fetch('/api/jobber/push-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estimateId: data.estimate.id, versionId: data.version.id }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`)
      return json as { id: string; quoteNumber: string; webUri: string; title: string; message: string }
    },
    onSuccess: (created) => {
      setPushedQuote({ quoteNumber: created.quoteNumber, webUri: created.webUri })
      queryClient.invalidateQueries({ queryKey: ['estimate', data.estimate.id] })
      toast.success(created.message)
    },
    onError: (err: Error) => {
      toast.error(err.message)
    },
  })
  const id = data.estimate.id
  const { version } = data
  const queryKey = ['proposal', version.id]
  const mutationKey = ['proposal-edit', version.id]
  const load = useQuery({ queryKey, queryFn: () => loadProposal(version.id, !!version.locked_at) })
  const { data: company } = useQuery(companyQuery)
  const proposal = useOptimisticData<ProposalRow | null, Edit>(queryKey, mutationKey, apply)
  const wantsParts = !!proposal && !version.locked_at && needsParts(resolveShow(proposal.price_display, proposal.options))
  const { data: parts } = useQuery({ queryKey: ['proposal-parts', version.id], queryFn: () => fetchProposalParts(createClient(), version.id), enabled: wantsParts })
  const { mutate } = useMutation({
    ...optimisticMutationOptions<ProposalRow | null, Edit>({
      queryClient, queryKey, mutationKey, apply,
      mutationFn: async (patch) => {
        const { data: rows, error } = await createClient().from('proposals').update(patch).eq('version_id', version.id).select('id')
        if (error) throw error
        if (!rows.length) throw new Error('Not saved')
      },
      errorMessage: () => 'Couldn’t save the proposal — your change was undone',
    }),
    // Same queue as the estimate's own edits, so Lock and download runs after every pending save.
    scope: { id: JSON.stringify(['estimate-edit', id]) },
  })

  // The Send box: $0 lines and open money checks (audit #5). `email`: Send anyway goes on to the email window.
  const [gate, setGate] = useState<{ zero: number; money: CheckResult[]; email: boolean } | null>(null)
  // A project passes no totals: its phases are checked in their own editors.
  const checks = useChecks(totals && data, totals)
  const checksLoading = !!totals && checks.status === 'loading'
  // Email proposal: shown only when email is set up, and not for a project (its link can't be signed online).
  const { data: emailReady } = useQuery({ ...emailSetUpQuery, enabled: !sendWith })
  const canEmail = !!emailReady && !sendWith
  const [emailing, setEmailing] = useState(false)
  const [emailConfirmed, setEmailConfirmed] = useState(false)
  const refresh = () => Promise.all([['estimate', id], queryKey, ['estimates']].map((k) => queryClient.invalidateQueries({ queryKey: k })))
  // Locks and publishes only when Send email is pressed in the email window (audit #1), so Cancel leaves the bid open.
  const publish = async () => {
    const r = await sendProposal(id, { confirmWarnings: emailConfirmed, today: phoenixToday() })
    if (r.ok) await refresh()
    return r
  }
  const go = (email: boolean, confirmed: boolean) => {
    setGate(null)
    if (!email) return send.mutate(confirmed)
    setEmailConfirmed(confirmed)
    setEmailing(true)
  }
  const start = (email: boolean) => {
    const g = totals && sendGate(totals, checks.results)
    if (g) setGate({ ...g, email })
    else go(email, false)
  }
  const send = useMutation({
    scope: { id: JSON.stringify(['estimate-edit', id]) },
    // The sender's date, as in the preview, so the customer's copy is dated the day it was sent here.
    mutationFn: (confirmWarnings: boolean) => {
      const opts = { confirmWarnings, today: phoenixToday() }
      return sendWith ? sendWith(opts) : sendProposal(id, opts)
    },
    onSuccess: async (r) => {
      setGate(null)
      if ('needsConfirm' in r) return setGate({ zero: r.needsConfirm, money: [], email: false })
      if (!r.ok) return void toast.error(r.message)
      // Lock and download: the version is locked by the send; the customer's PDF downloads (it records no view) and
      // the link is still made and copied.
      const a = document.createElement('a')
      a.href = `${new URL(r.url).pathname}/pdf`
      a.download = ''
      a.click()
      try {
        await navigator.clipboard.writeText(r.url)
        toast.success('Locked. The PDF is downloading and the link is copied.')
      } catch {
        toast.success('Locked. The PDF is downloading; copy the link below.')
      }
      await refresh()
      onSent?.()
    },
    onError: () => toast.error('Couldn’t send the proposal'),
  })

  if (proposal === undefined || !company) {
    return load.isError ? <LoadError what="the proposal" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }

  // Matches what the public link serves: published (sent_at) on a locked version.
  const sent = !!(proposal?.token && proposal.sent_at && version.locked_at)
  const readOnly = sent || !data.isCurrent || !!version.locked_at || !proposal
  // Sent: the stored snapshot. Open: a live preview. Locked without a link (accepted by hand): none, since an
  // unlocked-version snapshot would mix base and accepted figures.
  const wording = proposal && { priceDisplay: proposal.price_display, options: proposal.options, scope: proposal.scope,
    inclusions: proposal.inclusions, exclusions: proposal.exclusions, terms: proposal.terms }
  const co = { name: company.company_name, address: company.address, phone: company.phone, email: company.email }
  const today = phoenixToday()
  const snapshot = sent ? (proposal.snapshot as unknown as ProposalSnapshot) : (wording && !version.locked_at &&
    (preview ? preview(wording, co, today) : buildProposalSnapshot(data, totals!, wording, co, today, parts)))
  const show = proposal && resolveShow(proposal.price_display, proposal.options)
  const options = (proposal?.options ?? {}) as Record<string, boolean | string>
  const save = (patch: Edit) => !readOnly && mutate(patch)
  // Said where Send is, so nobody thinks a Lock and download bid gets follow-ups.
  const noEmail = !sendWith && emailReady === false && (
    <p className="text-sm text-muted-foreground">
      Email isn’t set up in LVE yet, so LVE can’t email this proposal or send its day 3 and day 7 follow-ups. Lock and download, then send the PDF and link yourself.{' '}
      <Link className="underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center" href="/settings/email-setup">How to set it up</Link>
    </p>
  )

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="flex flex-col gap-4 lg:w-96 lg:shrink-0">
        {sent ? (
          <section className="flex flex-col gap-2 rounded-md border p-3 text-sm" aria-label="Proposal link">
            <div className="flex flex-wrap items-center gap-2">
              <input readOnly aria-label="Link" className="h-8 min-w-0 flex-1 basis-40 rounded-md border bg-muted px-2 font-mono text-xs" value={linkFor(proposal.token!)} />
              <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(linkFor(proposal.token!)).then(() => toast.success('Link copied'))}>
                Copy
              </Button>
              {/* a plain link: the PDF is a file, not a screen */}
              <a className="text-sm underline" href={`/p/${proposal.token}/pdf`} target="_blank" rel="noreferrer">Download PDF</a>
            </div>
            <div>Sent {when(proposal.sent_at)}</div>
            <div>First viewed {when(proposal.first_viewed_at)}</div>
            <div>Views {proposal.view_count}</div>
            {canEmail && data.isCurrent && (data.estimate.status === 'sent' || data.estimate.status === 'viewed') && (
              <>
                <Button className="h-11 self-start sm:h-8" onClick={() => setEmailing(true)}>Email proposal</Button>
                <ProposalEmailLog estimateId={id} remindersOn={data.estimate.reminders_on} />
              </>
            )}
            {noEmail}
          </section>
        ) : data.isCurrent && (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap gap-2">
              {canEmail && (
                <Button className="h-11 sm:h-8" disabled={readOnly || send.isPending || checksLoading} onClick={() => start(true)}>
                  Email proposal
                </Button>
              )}
              <Button className="h-11 sm:h-8" variant={canEmail ? 'outline' : 'default'} disabled={readOnly || send.isPending || checksLoading}
                onClick={() => start(false)}>
                Lock and download
              </Button>
            </div>
            {noEmail}
          </div>
        )}
        {!sent && version.locked_at && (
          <p className="text-sm text-muted-foreground">
            {data.estimate.parent_estimate_id
              ? 'This phase is locked: it was sent in its project’s proposal, or accepted. Revise the phase to send a proposal of its own; that withdraws the project’s link if one is out.'
              : 'This version was accepted without a proposal. Revise this estimate to make a new version and send a proposal from it.'}
          </p>
        )}

        {!data.estimate.is_template && (
          <section className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3 text-sm" aria-label="Jobber Draft Quote">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Jobber Draft Quote</span>
              {jobberQuoteUrl && (
                <a
                  href={jobberQuoteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline"
                >
                  Open {jobberQuoteNumber ? `Quote #${jobberQuoteNumber}` : 'in Jobber'}
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {jobberQuoteUrl ? 'Rewrites the Jobber quote to match this estimate; if it was already sent, makes a new Draft instead (never auto-sent).' : 'Creates a Draft quote in Jobber using your current proposal layout (never auto-sent).'}
              {sent ? ' The quote message carries the LVE sign link, so views still count here.' : ' Lock the proposal first to put its LVE sign link in the quote message.'}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start max-md:min-h-11"
              disabled={pushToJobber.isPending}
              onClick={() => pushToJobber.mutate()}
            >
              <Upload className="mr-1.5 size-3.5" aria-hidden />
              {pushToJobber.isPending
                ? 'Pushing to Jobber…'
                : jobberQuoteUrl
                  ? 'Update Jobber quote'
                  : 'Push Draft to Jobber'}
            </Button>
          </section>
        )}

        {proposal && (
          <>
            {!readOnly && onAddExtraLabour && (
              <section className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3 text-sm" aria-label="Add extra labor">
                <div className="font-medium">Add extra labor to Labor line</div>
                <p className="text-xs text-muted-foreground">Adds hours directly into the combined Labor line (hidden as its own line item on the PDF).</p>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 4].map((h) => (
                    <Button
                      key={h}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (!show!.separateLabour) save({ options: { ...options, separateLabour: true } })
                        onAddExtraLabour(h, extraLabel, extraClassId || undefined)
                      }}
                    >
                      +{h} hr{h === 1 ? '' : 's'}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Input
                    aria-label="Proposal extra labor description"
                    className="h-8 min-w-0 flex-1 bg-background text-sm"
                    value={extraLabel}
                    onChange={(e) => setExtraLabel(e.target.value)}
                    placeholder="Additional Labor"
                  />
                  <Input
                    aria-label="Proposal extra labor hours"
                    type="number"
                    step="0.25"
                    min="0.25"
                    className="h-8 w-20 bg-background text-right text-sm tabular-nums"
                    value={extraHours}
                    onChange={(e) => setExtraHours(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return
                      if (!show!.separateLabour) save({ options: { ...options, separateLabour: true } })
                      onAddExtraLabour(Number(extraHours), extraLabel, extraClassId || undefined)
                    }}
                  />
                </div>
                <div className="flex items-center gap-2">
                  {classes && classes.length > 0 && (
                    <select
                      aria-label="Proposal extra labor class"
                      className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                      value={extraClassId || (classes.find((c) => c.is_active && /tech/i.test(c.name))?.id ?? classes.find((c) => c.is_active)?.id ?? '')}
                      onChange={(e) => setExtraClassId(e.target.value)}
                    >
                      {classes.filter((c) => c.is_active).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (!show!.separateLabour) save({ options: { ...options, separateLabour: true } })
                      onAddExtraLabour(Number(extraHours), extraLabel, extraClassId || undefined)
                    }}
                  >
                    Add labor
                  </Button>
                </div>
              </section>
            )}
            <fieldset className="flex flex-col gap-2" disabled={readOnly}>
              <legend className="mb-1 text-sm font-medium">Presets</legend>
              <div className="flex flex-wrap gap-2">
                {displays.map((o) => {
                  const on = presetKeys.every((k) => show![k] === presets[o.value][k])
                  return (
                    <Button
                      key={o.value}
                      size="sm"
                      title={o.help}
                      variant={on ? 'default' : 'outline'}
                      aria-pressed={on}
                      // a preset resets its five switches and leaves the others as they are
                      onClick={() => save({
                        price_display: o.value,
                        options: Object.fromEntries(Object.entries(options).filter(([k]) => !(presetKeys as string[]).includes(k))),
                      })}
                    >
                      {o.label}
                    </Button>
                  )
                })}
              </div>
            </fieldset>
            <fieldset className="flex flex-col gap-2" disabled={readOnly}>
              <legend className="mb-1 text-sm font-medium">Show on the proposal</legend>
              <div className="mb-1 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={show!.separateLabour ? 'default' : 'outline'}
                  aria-pressed={show!.separateLabour}
                  onClick={() => save({ options: { ...options, separateLabour: !show!.separateLabour } })}
                >
                  {show!.separateLabour ? 'Labor separated (own line)' : 'Separate labor into own line'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={show!.materialColumn ? 'default' : 'outline'}
                  aria-pressed={show!.materialColumn}
                  onClick={() => save({ options: { ...options, materialColumn: !show!.materialColumn } })}
                >
                  {show!.materialColumn ? 'Material column: On' : 'Show material column'}
                </Button>
              </div>
              {toggles.map((t) => (
                <div key={t.key} className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={show![t.key]}
                      disabled={t.ofLines && !show!.lines}
                      onChange={(e) => save({ options: { ...options, [t.key]: e.target.checked } })}
                    />
                    {t.label}
                  </label>
                  {t.key === 'sectionTotals' && (
                    <div className="ml-6 flex items-center gap-2 text-xs text-muted-foreground">
                      <span>Section total position:</span>
                      <div className="inline-flex rounded-md border p-0.5">
                        {(['top', 'bottom'] as const).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            disabled={!show!.sectionTotals}
                            aria-pressed={show!.sectionTotalsPosition === pos}
                            onClick={() => save({ options: { ...options, sectionTotalsPosition: pos } })}
                            className={`rounded px-2 py-0.5 text-xs capitalize transition-colors disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3 ${
                              show!.sectionTotalsPosition === pos ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                            }`}
                          >
                            {pos}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <label className="flex items-center gap-2 text-sm">
                Alternates
                <select
                  className="h-8 rounded-md border bg-background px-2"
                  value={show!.alternates}
                  onChange={(e) => save({ options: { ...options, alternates: e.target.value } })}
                >
                  <option value="hidden">Hidden</option>
                  <option value="listed">Listed without prices</option>
                  <option value="priced">Listed with prices</option>
                </select>
              </label>
            </fieldset>
            {/* key={value} remounts a box whenever its saved value changes, including a rollback. */}
            {texts.map(([f, label]) => (
              <div key={f} className="flex flex-col gap-1.5">
                <Label htmlFor={`proposal-${f}`}>{label}</Label>
                <Textarea
                  id={`proposal-${f}`}
                  key={proposal[f]}
                  defaultValue={proposal[f]}
                  readOnly={readOnly}
                  onBlur={(e) => e.target.value !== proposal[f] && save({ [f]: e.target.value })}
                />
              </div>
            ))}
          </>
        )}
      </div>
      {snapshot && (
        <div className="min-w-0 rounded-md border lg:flex-1">
          <ProposalView snapshot={snapshot} />
        </div>
      )}

      {emailing && <EmailProposalDialog estimate={data.estimate} publish={sent ? undefined : publish} onClose={() => setEmailing(false)} />}

      <Dialog open={gate !== null} onOpenChange={(o) => !o && setGate(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{gate?.money.length ? 'Check the money before sending' : 'Send with $0.00 lines?'}</DialogTitle>
          </DialogHeader>
          {!!gate?.zero && (
            <p className="text-sm">
              {gate.zero} {gate.zero === 1 ? 'line has' : 'lines have'} no cost or no labor rate and will be included at $0.00.
            </p>
          )}
          {/* Only the money checks (rules 23-26): the rest stay in the Checks panel, so this box is worth reading. */}
          {!!gate?.money.length && (
            <section aria-label="Open checks" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-medium">Open checks</p>
              <ul className="mt-1 flex flex-col gap-2">
                {gate.money.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-2">
                    <TriangleAlert className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1 break-words">{r.message}</span>
                    {onFix && r.fix && (
                      <Button size="sm" variant="outline" className="h-11 sm:h-8" onClick={() => { setGate(null); onFix(r) }}>Fix</Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-11 sm:h-9" onClick={() => setGate(null)}>Cancel</Button>
            <Button className="h-11 sm:h-9" disabled={send.isPending} onClick={() => gate && go(gate.email, true)}>Send anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
