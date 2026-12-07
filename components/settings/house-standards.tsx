'use client'

// One editor for the office's Settings tab and the supervisor's /field/settings. A supervisor reads and saves the
// nine standards through the definer functions only; `office` adds labour markup and overhead from company_settings.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, TBL } from '@/components/ui/studio-page'
import { DEVICE_TYPES, medianHoursByType } from '@/lib/device-types'
import {
  houseStandardChangesQuery,
  houseStandardsQuery,
  saveHouseStandards,
  type HouseStandardChange,
  type HouseStandards,
} from '@/lib/house-standards'
import { companySettingsQuery, itemsQuery, saveCompanySettings, type CompanySettingsRow } from '@/lib/library'
import { formatBp, formatHours, parseNumber, parsePercentToBp } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

const feetFields = ['cable_ft_per_camera', 'cable_ft_per_wap', 'cable_ft_per_drop', 'cable_ft_per_reader', 'service_loop_ft'] as const
const percentFields = ['default_cable_waste_bp', 'default_material_waste_bp', 'default_material_markup_bp', 'margin_floor_bp'] as const
const labourFields = ['default_labour_markup_bp', 'default_overhead_bp'] as const
const cappedAt100: string[] = ['default_cable_waste_bp', 'default_material_waste_bp', 'margin_floor_bp']
// The database's limits on the feet standards.
const maxFeet = (f: string) => (f === 'service_loop_ft' ? 100 : 5000)
type LabourField = (typeof labourFields)[number]

const labels: Record<string, string> = {
  cable_ft_per_camera: 'Cable per camera (ft)',
  cable_ft_per_wap: 'Cable per WAP (ft)',
  cable_ft_per_drop: 'Cable per data drop (ft)',
  cable_ft_per_reader: 'Cable per card reader (ft)',
  service_loop_ft: 'Takeoff service loop (ft)',
  default_cable_waste_bp: 'Cable waste',
  default_material_waste_bp: 'Material waste',
  default_material_markup_bp: 'Material markup',
  margin_floor_bp: 'Margin floor',
  default_labour_markup_bp: 'Labor markup',
  default_overhead_bp: 'Overhead',
}

type Edit = Partial<HouseStandards>
const apply = (d: HouseStandards, e: Edit): HouseStandards => ({ ...d, ...e })
type SettingsEdit = Partial<CompanySettingsRow>
const applySettings = (d: CompanySettingsRow, e: SettingsEdit): CompanySettingsRow => ({ ...d, ...e })

const historyValue = (field: string, v: number | null) =>
  v === null ? '–' : field.endsWith('_bp') ? formatBp(v) : String(v)
const when = (at: string) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

// A percentage box that saves on blur; a bad entry goes back to the saved value with a message.
function PercentInput({ id, value, onSave }: { id: string; value: number; onSave: (bp: number) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{labels[id]}</Label>
      <Input
        id={id}
        key={value}
        defaultValue={formatBp(value)}
        inputMode="decimal"
        onBlur={(e) => {
          const bp = parsePercentToBp(e.target.value)
          const capped = cappedAt100.includes(id) // the database's own limit; markup and overhead may go over 100%
          if (bp === null || bp < 0 || (capped && bp > 10000)) {
            e.target.value = formatBp(value)
            return void toast.error(capped ? `${labels[id]} must be a percentage from 0 to 100, like 10%`
              : `${labels[id]} must be a percentage of 0 or more, like 10%`)
          }
          e.target.value = formatBp(bp)
          if (bp !== value) onSave(bp)
        }}
      />
    </div>
  )
}

export function HouseStandardsEditor({ office }: { office: boolean }) {
  const queryClient = useQueryClient()
  const load = useQuery(houseStandardsQuery)
  const history = useQuery(houseStandardChangesQuery)
  const itemsLoad = useQuery(itemsQuery)
  const items = itemsLoad.data
  const standards = useOptimisticData<HouseStandards, Edit>(['house-standards'], ['house-standards-edit'], apply)
  const refreshHistory = () => queryClient.invalidateQueries({ queryKey: houseStandardChangesQuery.queryKey })
  const { mutate } = useMutation({
    ...optimisticMutationOptions<HouseStandards, Edit>({
      queryClient,
      queryKey: ['house-standards'],
      mutationKey: ['house-standards-edit'],
      apply,
      mutationFn: (patch) => saveHouseStandards(createClient(), patch),
      errorMessage: (patch) => `Could not save ${labels[Object.keys(patch)[0]]}`,
    }),
    onSettled: refreshHistory,
  })
  if (!standards) return load.isError ? <LoadError what="house standards" onRetry={() => load.refetch()} /> : null

  const medians = items ? medianHoursByType(items) : {}
  const typeHours = DEVICE_TYPES.filter((t) => medians[t.id] !== undefined)

  // key={value} remounts an input whenever its saved value changes, including a rollback.
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className={`${CARD_FRAME} ${CARD_BODY} grid gap-4 sm:grid-cols-2`}>
        {feetFields.map((f) => (
          <div key={f} className="flex flex-col gap-2">
            <Label htmlFor={f}>{labels[f]}</Label>
            <Input
              id={f}
              key={standards[f]}
              defaultValue={standards[f]}
              inputMode="numeric"
              onBlur={(e) => {
                const ft = parseNumber(e.target.value, 0)
                if (ft === null || ft < 0 || ft > maxFeet(f)) {
                  e.target.value = String(standards[f])
                  return void toast.error(`${labels[f]} must be whole feet from 0 to ${maxFeet(f).toLocaleString('en-US')}`)
                }
                e.target.value = String(ft)
                if (ft !== standards[f]) mutate({ [f]: ft })
              }}
            />
          </div>
        ))}
        {percentFields.map((f) => (
          <PercentInput key={f} id={f} value={standards[f]} onSave={(bp) => mutate({ [f]: bp })} />
        ))}
      </div>
      {office && <LabourRates onSaved={refreshHistory} />}
      <section className={CARD_FRAME}>
        <div className={CARD_BAR}><h2 className={CARD_HEAD}>Hours per device type (catalogue middle)</h2></div>
        <div className={`${CARD_BODY} flex flex-col gap-2`}>
        {!items ? (
          itemsLoad.isError ? <LoadError what="the catalogue" onRetry={() => itemsLoad.refetch()} />
            : <p className="text-sm text-ink-muted">Loading…</p>
        ) : typeHours.length === 0 ? (
          <p className="text-sm text-ink-muted">No typed catalogue items with hours yet.</p>
        ) : (
          <table className={`${TBL} tabular-nums`}>
            <thead>
              <tr className="text-left [&>th]:border-b [&>th]:border-line [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-[11.5px] max-sm:[&>th]:text-base [&>th]:font-medium [&>th]:text-ink-muted">
                <th className="py-1">Device type</th><th className="text-right">Hours each</th>
              </tr>
            </thead>
            <tbody>
              {typeHours.map((t) => (
                <tr key={t.id} className="[&>td]:border-b [&>td]:border-line2 [&>td]:p-2.5">
                  <td className="py-1">{t.label}</td>
                  <td className="text-right">{formatHours(medians[t.id]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
      <section className={CARD_FRAME}>
        <div className={CARD_BAR}><h2 className={CARD_HEAD}>History</h2></div>
        <div className={`${CARD_BODY} flex flex-col gap-2`}>
        {history.isError ? (
          <LoadError what="history" onRetry={() => history.refetch()} />
        ) : history.data?.length === 0 ? (
          <p className="text-sm text-ink-muted">No changes yet.</p>
        ) : (
          <table className={`${TBL} tabular-nums`}>
            <thead>
              <tr className="text-left [&>th]:border-b [&>th]:border-line [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-[11.5px] max-sm:[&>th]:text-base [&>th]:font-medium [&>th]:text-ink-muted">
                <th className="py-1">Who</th><th>When</th><th>Field</th><th>Change</th>
              </tr>
            </thead>
            <tbody>
              {history.data?.map((h: HouseStandardChange) => (
                <tr key={h.id} className="[&>td]:border-b [&>td]:border-line2 [&>td]:p-2.5">
                  <td className="py-1 break-words">{h.changed_by_name}</td>
                  <td>{when(h.created_at)}</td>
                  <td>{labels[h.field] ?? h.field}</td>
                  <td className="whitespace-nowrap">
                    {historyValue(h.field, h.old_value)} → {historyValue(h.field, h.new_value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
    </div>
  )
}

// Office only: labour markup and overhead, saved through the Company tab's query and update.
function LabourRates({ onSaved }: { onSaved: () => void }) {
  const queryClient = useQueryClient()
  const load = useQuery(companySettingsQuery)
  const settings = useOptimisticData<CompanySettingsRow, SettingsEdit>(['company-settings'], ['company-settings-edit'], applySettings)
  const { mutate } = useMutation({
    ...optimisticMutationOptions<CompanySettingsRow, SettingsEdit>({
      queryClient,
      queryKey: ['company-settings'],
      mutationKey: ['company-settings-edit'],
      apply: applySettings,
      mutationFn: saveCompanySettings,
      errorMessage: (patch) => `Could not save ${labels[Object.keys(patch)[0]]}`,
    }),
    onSettled: onSaved,
  })
  return (
    <section className={CARD_FRAME}>
      <div className={CARD_BAR}><h2 className={CARD_HEAD}>Labor rates (office only)</h2></div>
      <div className={`${CARD_BODY} flex flex-col gap-2`}>
      {!settings ? (
        load.isError && <LoadError what="labor rates" onRetry={() => load.refetch()} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {labourFields.map((f: LabourField) => (
            <PercentInput key={f} id={f} value={settings[f]} onSave={(bp) => mutate({ [f]: bp })} />
          ))}
        </div>
      )}
      <p className="text-sm text-ink-muted">Class cost rates: Labor classes tab.</p>
    </div>
    </section>
  )
}
