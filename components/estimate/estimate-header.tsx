'use client'

import { DeleteRecordButton } from '@/components/trash/delete-record-button'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CreateJobBanner, StatusMenu } from '@/components/estimate/accept-dialog'
import { WhosHere } from '@/components/estimate/estimate-live'
import { SignedBanner } from '@/components/estimate/signed-banner'
import { FlowBar } from '@/components/flow-bar'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { PHOENIX } from '@/lib/az-clock'
import type { EstimateData, EstimateEdit } from '@/lib/estimate-data'
import type { FlowState } from '@/lib/flow'

const address = (p: { street1: string; street2: string; city: string }) => [p.street1, p.street2, p.city].filter(Boolean).join(', ')
const lockedOn = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
export const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur()

export function EstimateHeader(props: {
  id: string
  data: EstimateData
  readOnly: boolean
  edit: (e: EstimateEdit) => void
  flow: FlowState | null
  walk: { id: string; title: string } | null | undefined
  parent: { id: string; estimate_number: number | null; title: string } | null | undefined
  job: { id: string; job_number: number; phase_no: number | null } | null | undefined
  users: { id: string; full_name: string }[] | undefined
  customers: { id: string; name: string; properties: { id: string; street1: string; street2: string; city: string }[] }[] | undefined
  revising: boolean
  startRevise: () => void
  acceptOpen: boolean
  onAcceptOpenChange: (o: boolean) => void
  onSend: () => void
  onPickCustomer: () => void
  onSaveTemplate: () => void
  onDeleteTemplate: () => void
  onCreateSimilar: () => void
  copiedFrom: { id: string; estimate_number: number | null } | null | undefined
}) {
  const {
    id, data, readOnly, edit, flow, walk, parent, job, users, customers,
    revising, startRevise, acceptOpen, onAcceptOpenChange, onSend, onPickCustomer, onSaveTemplate, onDeleteTemplate,
    onCreateSimilar, copiedFrom,
  } = props
  const router = useRouter()
  const { estimate: est, version } = data
  const customer = customers?.find((c) => c.id === est.customer_id)
  const site = customer ? customer.properties.find((p) => p.id === est.property_id) : est.property

  return (
    <>
      {flow && (
        <FlowBar
          // An old version can't be sent or accepted (the Status menu isn't on it), so its one step is back to current.
          flow={data.isCurrent ? flow : { ...flow, next: { label: 'Back to current version', href: `/estimates/${id}` } }}
          busy={revising}
          onAction={(action) => {
            if (action === 'send' || action === 'follow_up') onSend()   // the Proposal tab: the link, when it was sent and opened
            else if (action === 'accept' || action === 'approve') onAcceptOpenChange(true)
            else if (action === 'revise') startRevise()
          }}
        />
      )}
      {est.parent_estimate_id && parent && (
        <Link className="text-sm underline" href={`/estimates/${parent.id}`}>
          Phase {est.phase_no} of E-{parent.estimate_number} {parent.title}
        </Link>
      )}
      {walk && (
        <Link className="text-sm underline" href={`/walks/${walk.id}`}>
          From job walk: {walk.title}
        </Link>
      )}
      {copiedFrom && (
        <Link className="text-xs text-muted-foreground underline" href={`/estimates/${copiedFrom.id}`}>
          Created from quote #{copiedFrom.estimate_number}
        </Link>
      )}
      <header className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-sm text-muted-foreground">
          {est.is_template ? 'Template' : `E-${est.estimate_number}`}
        </span>
        <select
          aria-label="Version"
          className="h-8 max-w-full min-w-0 rounded-md border bg-background px-2 text-sm"
          value={version.id}
          onChange={(e) => router.replace(e.target.value === est.current_version_id ? `/estimates/${id}` : `/estimates/${id}?version=${e.target.value}`)}
        >
          {[...data.versions].reverse().map((v) => (
            <option key={v.id} value={v.id}>
              v{v.version_no}{v.id === est.current_version_id ? ' (current)' : ''}{v.locked_at ? ` — locked ${lockedOn(v.locked_at)}` : ''}
            </option>
          ))}
        </select>
        <Input
          key={est.title}
          aria-label="Title"
          className="h-9 w-full text-lg font-semibold sm:w-80"
          defaultValue={est.title}
          readOnly={readOnly}
          onKeyDown={blurOnEnter}
          onBlur={(e) => e.target.value !== est.title && edit({ type: 'estimate.update', patch: { title: e.target.value } })}
        />
        {!est.is_template && data.isCurrent && (
          <StatusMenu estimate={est} acceptOpen={acceptOpen} onAcceptOpenChange={onAcceptOpenChange} />
        )}
        {!est.is_template && (
          <Button variant="outline" size="sm" className="max-w-full min-w-0 shrink" disabled={readOnly || !!est.parent_estimate_id}
            title={est.parent_estimate_id ? 'A phase takes its customer and site from its project' : undefined} onClick={onPickCustomer}>
            <span className="truncate">{customer?.name ?? est.customer?.name ?? 'Choose customer'}</span>
            {site && <span className="shrink-100 truncate text-muted-foreground">{address(site)}</span>}
          </Button>
        )}
        {!est.is_template && est.customer_id && (
          <span className="flex gap-3 text-sm">
            <Link className="underline" href={`/customers/${est.customer_id}`}>Customer</Link>
            {est.property_id && <Link className="underline" href={`/sites/${est.property_id}`}>Site</Link>}
          </span>
        )}
        <label className="flex items-center gap-2 text-sm">
          Bid due
          <Input
            type="date"
            className="h-8 w-40 tabular-nums"
            readOnly={readOnly}
            value={est.bid_due_date ?? ''}
            onChange={(e) => edit({ type: 'estimate.update', patch: { bid_due_date: e.target.value || null } })}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Estimator
          <select
            className="h-8 max-w-48 min-w-0 rounded-md border bg-background px-2"
            disabled={readOnly}
            value={est.estimator_id}
            onChange={(e) => edit({ type: 'estimate.update', patch: { estimator_id: e.target.value } })}
          >
            {!users?.some((u) => u.id === est.estimator_id) && <option value={est.estimator_id}>…</option>}
            {users?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name || 'Unnamed user'}
              </option>
            ))}
          </select>
        </label>
        <WhosHere />
        {/* copy_estimate copies the current version, so the button shows only while it is on screen */}
        {!est.is_template && data.isCurrent && (
          <Button variant="outline" size="sm" className="ml-auto max-md:min-h-11!" onClick={onCreateSimilar}>Create similar quote</Button>
        )}
        {/* Both actions work on the current version, so the menu is hidden while an old one is on screen. */}
        {data.isCurrent && <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className={est.is_template ? 'ml-auto' : undefined} />}>More</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {est.is_template ? (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => confirm(`Delete the template “${est.title}”?`) && onDeleteTemplate()}
              >
                Delete template
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={onSaveTemplate}>Save as template…</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>}
        {!est.is_template && (
          <DeleteRecordButton kind="estimate" id={est.id} name={[est.estimate_number && `E-${est.estimate_number}`, est.title].filter(Boolean).join(' · ')}
            inJobber={!!est.jobber_quote_id} />
        )}
      </header>

      {version.locked_at && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Version {version.version_no} was locked on {new Date(version.locked_at).toLocaleDateString([], { timeZone: PHOENIX })} when it was sent or accepted.
          {data.isCurrent && (
            <Button size="sm" className="ml-3" disabled={revising} onClick={startRevise}>
              Revise
            </Button>
          )}
        </p>
      )}

      {!est.is_template && <SignedBanner data={data} />}

      {est.status === 'accepted' && data.isCurrent && job === null && !est.change_order_job_id && <CreateJobBanner estimateId={id} data={data} />}
    </>
  )
}
