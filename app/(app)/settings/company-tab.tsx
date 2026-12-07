'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { companySettingsQuery, labourClassesQuery, saveCompanySettings, type CompanySettingsRow } from '@/lib/library'
import { formatBp, parsePercentToBp } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'

type Settings = CompanySettingsRow
type Edit = Partial<Settings>

const labels: Record<string, string> = {
  company_name: 'Company name',
  address: 'Address',
  phone: 'Phone',
  email: 'Email',
  default_tax_bp: 'Tax',
  default_tax_labour: 'Tax labor',
  default_labour_class_id: 'Default labor class',
  default_inclusions: 'Default inclusions',
  default_exclusions: 'Default exclusions',
  default_terms: 'Default terms',
  price_check_days: 'Price check, days',
  proposal_email_message: 'Proposal email message',
}
const textFields = ['company_name', 'address', 'phone', 'email'] as const
// Markup, overhead and waste live on the House standards tab.
const percentFields = ['default_tax_bp'] as const
type LongTextField = 'default_inclusions' | 'default_exclusions' | 'default_terms' | 'proposal_email_message'

const apply = (d: Settings, e: Edit): Settings => ({ ...d, ...e })

// One form, split over the Settings sections: Company (details), Estimating (defaults and proposal text) and Documents
// (the proposal email message). Same save-on-blur with rollback in each.
export type CompanySection = 'company' | 'estimating' | 'documents'

export function CompanyTab({ section }: { section: CompanySection }) {
  const queryClient = useQueryClient()
  const load = useQuery(companySettingsQuery)
  const { data: classes } = useQuery({ ...labourClassesQuery, enabled: section === 'estimating' })
  const settings = useOptimisticData<Settings, Edit>(['company-settings'], ['company-settings-edit'], apply)
  const { mutate } = useMutation(
    optimisticMutationOptions<Settings, Edit>({
      queryClient,
      queryKey: ['company-settings'],
      mutationKey: ['company-settings-edit'],
      apply,
      mutationFn: saveCompanySettings,
      errorMessage: (patch) => `Could not save ${labels[Object.keys(patch)[0]]}`,
    }),
  )
  if (!settings) return load.isError ? <LoadError what="company settings" onRetry={() => load.refetch()} /> : null

  function save<K extends keyof Settings>(field: K, value: Settings[K]) {
    if (value !== settings![field]) mutate({ [field]: value })
  }

  // key={value} remounts an input whenever its saved value changes, including a rollback.
  const text = (f: (typeof textFields)[number]) => (
    <div key={f} className="flex flex-col gap-2">
      <Label htmlFor={f}>{labels[f]}</Label>
      <Input id={f} key={settings[f]} defaultValue={settings[f]} inputMode={f === 'phone' ? 'tel' : f === 'email' ? 'email' : undefined}
        onBlur={(e) => save(f, e.target.value)} />
    </div>
  )
  const long = (f: LongTextField) => (
    <div key={f} className="flex flex-col gap-2 sm:col-span-2">
      <Label htmlFor={f}>{labels[f]}</Label>
      <Textarea id={f} key={settings[f]} defaultValue={settings[f]} onBlur={(e) => save(f, e.target.value)} />
    </div>
  )
  if (section === 'company') {
    return (
      <StudioCard title="Company details">
        <div className={`${CARD_BODY} grid max-w-3xl gap-4 sm:grid-cols-2`}>{textFields.map(text)}</div>
      </StudioCard>
    )
  }
  if (section === 'documents') {
    return (
      <StudioCard title="Proposal email">
        <div className={`${CARD_BODY} grid max-w-3xl gap-4 sm:grid-cols-2`}>{long('proposal_email_message')}</div>
      </StudioCard>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
    <StudioCard title="Defaults">
    <div className={`${CARD_BODY} grid max-w-3xl gap-4 sm:grid-cols-2`}>
      {percentFields.map((f) => (
        <div key={f} className="flex flex-col gap-2">
          <Label htmlFor={f}>{labels[f]}</Label>
          <Input
            id={f}
            key={settings[f]}
            defaultValue={formatBp(settings[f])}
            inputMode="decimal"
            onBlur={(e) => {
              const bp = parsePercentToBp(e.target.value)
              if (bp === null) {
                e.target.value = formatBp(settings[f])
                return void toast.error(`${labels[f]} must be a percentage, like 8.25%`)
              }
              e.target.value = formatBp(bp)
              save(f, bp)
            }}
          />
        </div>
      ))}
      <div className="flex flex-col gap-2">
        <Label htmlFor="default_labour_class_id">{labels.default_labour_class_id}</Label>
        <select
          id="default_labour_class_id"
          className="h-[34px] rounded-lg border border-line bg-surface px-2 text-sm max-sm:text-base pointer-coarse:h-11"
          value={settings.default_labour_class_id ?? ''}
          onChange={(e) => save('default_labour_class_id', e.target.value || null)}
        >
          <option value="">None</option>
          {classes?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="price_check_days">{labels.price_check_days}</Label>
        <Input
          id="price_check_days"
          key={settings.price_check_days}
          defaultValue={settings.price_check_days}
          inputMode="numeric"
          aria-describedby="price_check_days_hint"
          onBlur={(e) => {
            const days = Number(e.target.value.trim())
            if (!Number.isInteger(days) || days < 1 || days > 3650) {
              e.target.value = String(settings.price_check_days)
              return void toast.error('Price check must be a whole number of days, 1 to 3650')
            }
            save('price_check_days', days)
          }}
        />
        <p id="price_check_days_hint" className="text-xs text-ink-muted max-sm:text-base">A vendor price older than this shows in Prices to check. An item can set its own.</p>
      </div>
      <label className="flex items-center gap-2 self-end text-sm max-sm:text-base pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="size-5"
          checked={settings.default_tax_labour}
          onChange={(e) => save('default_tax_labour', e.target.checked)}
        />
        {labels.default_tax_labour}
      </label>
    </div>
    </StudioCard>
    <StudioCard title="Proposal text">
      <div className={`${CARD_BODY} grid max-w-3xl gap-4 sm:grid-cols-2`}>{(['default_inclusions', 'default_exclusions', 'default_terms'] as const).map(long)}</div>
    </StudioCard>
    </div>
  )
}

/** Integrations: whether proposals can be emailed, and the setup notes when not. */
export function EmailCard({ emailReady }: { emailReady: boolean }) {
  return (
    <StudioCard title="Email" actions={!emailReady && <Link className="underline max-sm:text-base pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center" href="/settings/email-setup">Setup notes</Link>}>
      <p role="status" className={`${CARD_BODY} text-sm max-sm:text-base`}>
        {emailReady ? 'Email is set up: proposals can be emailed from LVE.' : 'Email isn’t set up yet, so proposals go out by Copy link.'}
      </p>
    </StudioCard>
  )
}
