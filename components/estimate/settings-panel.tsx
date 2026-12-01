'use client'

import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { EstimateData, EstimateEdit, VersionRow } from '@/lib/estimate-data'
import type { LabourClassRow } from '@/lib/library'
import { difficultyRange, formatBp, formatCents, parseDifficulty, parseMoneyToCents, parsePercentToBp } from '@/lib/money'
import { marginBp, markupForMarginBp } from '@/lib/pricing'

const percentFields = [
  ['material_markup_bp', 'Material markup'],
  ['labour_markup_bp', 'Labour markup'],
  ['overhead_bp', 'Overhead'],
  ['tax_bp', 'Tax'],
  ['cable_waste_bp', 'Cable waste'],
  ['material_waste_bp', 'Material waste'],
] as const
const marginLabels: Partial<Record<(typeof percentFields)[number][0], string>> = {
  material_markup_bp: 'Material margin',
  labour_markup_bp: 'Labour margin',
}
const MARGIN_INVALID = 'Margin must be 0% or more and under 100%'

// Saves on blur (Enter blurs); bad input puts the saved value back. key={value} remounts it after a save or rollback.
function SavedInput({ id, value, format, parse, invalid, onSave, readOnly }: {
  id: string; value: number | undefined; format: (v: number) => string; parse: (t: string) => number | null
  invalid: string; onSave: (v: number) => void; readOnly: boolean
}) {
  return (
    <Input
      id={id}
      key={value ?? 'none'}
      className="h-7 w-28 text-right"
      inputMode="decimal"
      readOnly={readOnly}
      defaultValue={value === undefined ? '' : format(value)}
      placeholder="No rate"
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={(e) => {
        if (readOnly || (value !== undefined && e.target.value === format(value))) return
        const v = parse(e.target.value)
        if (v === null) {
          e.target.value = value === undefined ? '' : format(value)
          return void toast.error(invalid)
        }
        if (v !== value) onSave(v)
      }}
    />
  )
}

export function SettingsPanel({ data, classes, readOnly, edit }: {
  data: EstimateData
  classes: LabourClassRow[]
  readOnly: boolean
  edit: (e: EstimateEdit) => void
}) {
  const v = data.version
  const save = (patch: Partial<VersionRow>) => edit({ type: 'settings.update', patch })
  // Every active class, plus any inactive one this estimate already has a rate for.
  const rateClasses = classes.filter((c) => c.is_active || c.id in data.rates)
  return (
    <div className="flex flex-col gap-3 text-sm">
      {percentFields.map(([f, label]) => {
        const marginLabel = marginLabels[f]
        return (
          <div key={f} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2">
            <Label htmlFor={f}>{label}</Label>
            <SavedInput id={f} value={v[f]} format={formatBp} parse={parsePercentToBp} readOnly={readOnly}
              invalid={`${label} must be a percentage, like 8.25%`} onSave={(bp) => save({ [f]: bp })} />
            {marginLabel && (
              <>
                <Label htmlFor={`${f}_margin`} className="text-muted-foreground">{marginLabel}</Label>
                <SavedInput
                  id={`${f}_margin`}
                  value={marginBp(10000 + v[f], 10000) ?? undefined}
                  format={formatBp}
                  parse={(t) => {
                    const m = parsePercentToBp(t)
                    return m !== null && markupForMarginBp(m) !== null ? m : null
                  }}
                  readOnly={readOnly}
                  invalid={MARGIN_INVALID}
                  onSave={(m) => {
                    const mk = markupForMarginBp(m)
                    if (mk === null) toast.error(MARGIN_INVALID)
                    else save({ [f]: mk })
                  }}
                />
              </>
            )}
          </div>
        )
      })}
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-2">
        <Label htmlFor="labour_difficulty">Labour difficulty</Label>
        <SavedInput id="labour_difficulty" value={v.labour_difficulty} format={String} parse={parseDifficulty} readOnly={readOnly}
          invalid={difficultyRange} onSave={(d) => save({ labour_difficulty: d })} />
        <span className="col-span-2 text-right text-xs text-muted-foreground">1 = normal, 1.25 = 25% more hours</span>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={v.tax_labour} disabled={readOnly} onChange={(e) => save({ tax_labour: e.target.checked })} />
        Tax labour
      </label>
      <div className="flex flex-col gap-1">
        <Label htmlFor="default_labour_class_id">Default labour class</Label>
        <select
          id="default_labour_class_id"
          className="h-8 rounded-md border bg-background px-2"
          disabled={readOnly}
          value={v.default_labour_class_id ?? ''}
          onChange={(e) => save({ default_labour_class_id: e.target.value || null })}
        >
          <option value="">None</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <h3 className="mt-2 font-medium">Labour rates on this estimate</h3>
      {rateClasses.map((c) => (
        <div key={c.id} className="grid grid-cols-[1fr_auto] items-center gap-x-2">
          <Label htmlFor={`rate-${c.id}`}>{c.name}</Label>
          <SavedInput id={`rate-${c.id}`} value={data.rates[c.id]} format={formatCents} parse={parseMoneyToCents} readOnly={readOnly}
            invalid={`${c.name} rate must be an amount, like $45.00`}
            onSave={(cents) => edit({ type: 'rate.update', labourClassId: c.id, costRateCents: cents })} />
        </div>
      ))}
    </div>
  )
}
