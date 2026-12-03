'use client'

import type { ComponentProps } from 'react'
import { useState } from 'react'
import type { AddRequest } from '@/components/estimate/add-line-box'
import { ChecksPanel } from '@/components/estimate/checks-panel'
import { blurOnEnter } from '@/components/estimate/estimate-header'
import { SaveAssemblyDialog } from '@/components/estimate/save-assembly-dialog'
import { SectionGrid } from '@/components/estimate/section-grid'
import { SettingsPanel } from '@/components/estimate/settings-panel'
import type { useCheckActions, useChecks } from '@/components/estimate/use-checks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { CheckResult } from '@/lib/checks'
import { SECTION_KINDS, type SectionKind } from '@/lib/device-types'
import type { EstimateData, EstimateEdit, LabourClassRow, SectionRow } from '@/lib/estimate-data'
import { formatBp, formatCents, formatHours, formatUnitCost } from '@/lib/money'
import { specialCostMisses } from '@/lib/special-costs'
import type { EstimateTotals, Money } from '@/lib/pricing'

function Figures({ m, className }: { m: Money; className?: string }) {
  return (
    <span className={className}>
      Cost {formatCents(m.costCents)} · {formatHours(m.labourHours)} h · Sell {formatCents(m.sellCents)} · Gross margin {formatBp(m.grossMarginBp)} · Net margin {formatBp(m.marginBp)}
    </span>
  )
}

export function LinesView(props: {
  data: EstimateData
  totals: EstimateTotals
  classes: LabourClassRow[] | undefined
  library: ComponentProps<typeof SectionGrid>['library']
  readOnly: boolean
  edit: (e: EstimateEdit) => void
  checks: ReturnType<typeof useChecks>
  checkActions: ReturnType<typeof useCheckActions>
  checksOpen: boolean
  settingsOpen: boolean
  addRequest: (AddRequest & { sectionId: string }) | null
  gridFocus: { lineId: string; col: string; n: number } | null
  onFix: (r: CheckResult) => void
  onOpenTakeoff: (lineId: string) => void
  onAddExtraLabour: (hours?: number, label?: string, classId?: string) => void
}) {
  const {
    data, totals, classes, library, readOnly, edit, checks, checkActions,
    checksOpen, settingsOpen, addRequest, gridFocus, onFix, onOpenTakeoff, onAddExtraLabour,
  } = props
  const [extraHours, setExtraHours] = useState('2')
  const [extraLabel, setExtraLabel] = useState('Additional Labor')
  const [extraClassId, setExtraClassId] = useState('')
  // Ticked lines per section (the grids' row checkboxes); a deleted line drops out by id.
  const [ticked, setTicked] = useState<Record<string, string[]>>({})
  const [savingAssembly, setSavingAssembly] = useState(false)
  const tickedIds = new Set(Object.values(ticked).flat())
  const tickedLines = data.lines.filter((l) => tickedIds.has(l.id))
  const { estimate: est, version } = data
  const sections = [...data.sections].sort((a, b) => a.sort_order - b.sort_order)
  const assemblyLines = new Set(data.components.map((c) => c.line_id))
  const catalog = new Map(library.items.map((i) => [i.id, Number(i.unit_cost_cents)]))
  const misses = specialCostMisses(data.lines.filter((l) => !assemblyLines.has(l.id)), catalog, library.specialCosts ?? new Map(),
    library.anySpecialCosts ?? [])

  function addSection() {
    const section: SectionRow = {
      id: crypto.randomUUID(), created_at: new Date().toISOString(), version_id: version.id, name: 'New section',
      sort_order: (sections.at(-1)?.sort_order ?? 0) + 1, is_alternate: false, kind: null, uses_existing_cabling: false,
      door_hardware_by_others: false,
    }
    edit({ type: 'section.add', section })
  }

  function deleteSection(s: SectionRow) {
    const lines = new Set(data.lines.filter((l) => l.section_id === s.id).map((l) => l.id))
    const marks = data.marks.filter((m) => lines.has(m.line_id)).length
    const also = marks ? ` Their ${marks} mark${marks === 1 ? '' : 's'} on the drawings are removed too.` : ''
    if (lines.size && !confirm(`Delete “${s.name}” and its ${lines.size} line${lines.size === 1 ? '' : 's'}?${also}`)) return
    edit({ type: 'section.delete', id: s.id })
  }

  return (
    <div className="flex flex-col-reverse gap-4 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* Lines keep the cost they were added with; one still at the catalog cost whose item now has a special cost for this
            customer, or one at another customer's special cost (the customer changed), is flagged here. */}
        {misses.length > 0 && (
          <aside aria-label="Special costs" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
            <p className="font-medium">
              {misses.every((m) => m.use === 'special')
                ? `${misses.length === 1 ? 'A line isn’t' : `${misses.length} lines aren’t`} using this customer’s special cost.`
                : `${misses.length === 1 ? 'A line is' : `${misses.length} lines are`} not priced for this customer.`}
            </p>
            <ul className="flex flex-col gap-1.5">
              {misses.map(({ line, cost, use }) => (
                <li key={line.id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words">
                    {line.description || 'Untitled line'}: {formatUnitCost(Number(line.unit_cost_cents))}
                    {Number(line.unit_cost_cents) !== catalog.get(line.item_id!) && ' (another customer’s special cost)'},
                    {use === 'special' ? ' special cost ' : ' catalog cost '}{formatUnitCost(cost)}
                  </span>
                  {!readOnly && (
                    <Button size="sm" variant="outline" className="min-h-11 md:min-h-8"
                      onClick={() => edit({ type: 'line.update', id: line.id, patch: { unit_cost_cents: cost } })}>
                      {use === 'special' ? 'Use special cost' : 'Use catalog cost'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </aside>
        )}
        {tickedLines.length > 0 && (
          <div role="region" aria-label="Ticked lines" className="sticky top-12 z-10 flex flex-wrap items-center gap-3 rounded-md border bg-background p-2 text-sm shadow-sm">
            <span>{tickedLines.length} line{tickedLines.length === 1 ? '' : 's'} ticked</span>
            <Button size="sm" className="max-md:min-h-11!" onClick={() => setSavingAssembly(true)}>Save as assembly</Button>
          </div>
        )}
        {savingAssembly && (
          <SaveAssemblyDialog open lines={tickedLines} components={data.components} items={library.items} assemblies={library.assemblies}
            onClose={() => setSavingAssembly(false)} onSaved={() => setSavingAssembly(false)} />
        )}
        {/* Wait for the classes: AG Grid does not redraw cells when a column's refData changes. */}
        {classes && sections.map((s) => {
          const st = totals.sections.find((t) => t.id === s.id)!
          const accepted = data.isCurrent && est.accepted_alternate_ids.includes(s.id)
          return (
            <section key={s.id} className="flex flex-col gap-2 rounded-md border p-3" aria-label={s.name}>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  key={s.name}
                  aria-label="Section name"
                  className="h-8 w-full font-medium sm:w-64"
                  defaultValue={s.name}
                  readOnly={readOnly}
                  onKeyDown={blurOnEnter}
                  onBlur={(e) => e.target.value !== s.name && edit({ type: 'section.update', id: s.id, patch: { name: e.target.value } })}
                />
                <label className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={s.is_alternate}
                    disabled={readOnly}
                    onChange={(e) => edit({ type: 'section.update', id: s.id, patch: { is_alternate: e.target.checked } })}
                  />
                  Alternate
                </label>
                {s.is_alternate && (
                  <Badge variant="outline">{accepted ? 'Alternate · accepted' : 'Alternate · not in total'}</Badge>
                )}
                {!readOnly && (
                  <>
                    <label className="flex items-center gap-1.5 text-sm">
                      Type
                      <select
                        className="h-8 rounded-md border bg-background px-2"
                        value={s.kind ?? ''}
                        onChange={(e) => edit({ type: 'section.update', id: s.id, patch: { kind: (e.target.value || null) as SectionKind | null } })}
                      >
                        <option value="">Automatic</option>
                        {SECTION_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={s.uses_existing_cabling}
                        onChange={(e) => edit({ type: 'section.update', id: s.id, patch: { uses_existing_cabling: e.target.checked } })}
                      />
                      Uses existing cabling
                    </label>
                    <label className="flex items-center gap-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={s.door_hardware_by_others}
                        onChange={(e) => edit({ type: 'section.update', id: s.id, patch: { door_hardware_by_others: e.target.checked } })}
                      />
                      Door hardware by others
                    </label>
                  </>
                )}
                <Figures m={st} className="ml-auto text-sm text-muted-foreground tabular-nums" />
                {!readOnly && (
                  <Button variant="ghost" size="sm" onClick={() => deleteSection(s)}>
                    Delete section
                  </Button>
                )}
              </div>
              <SectionGrid sectionId={s.id} data={data} totals={st.lines} classes={classes} library={library} readOnly={readOnly} edit={edit}
                onOpenTakeoff={onOpenTakeoff} checks={checks} focus={gridFocus}
                onTick={(ids) => setTicked((t) => ({ ...t, [s.id]: ids }))}
                addRequest={addRequest?.sectionId === s.id ? addRequest : null} />
            </section>
          )
        })}
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" className="self-start" onClick={addSection}>
              Add section
            </Button>
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-sm">
              <span className="font-medium">Add extra labor:</span>
              {[1, 2, 4].map((h) => (
                <Button key={h} type="button" size="sm" variant="outline" onClick={() => onAddExtraLabour(h, extraLabel, extraClassId || undefined)}>
                  +{h} hr{h === 1 ? '' : 's'}
                </Button>
              ))}
              <Input
                aria-label="Extra labor description"
                className="h-8 w-40 bg-background text-sm"
                value={extraLabel}
                onChange={(e) => setExtraLabel(e.target.value)}
                placeholder="Additional Labor"
              />
              <Input
                aria-label="Extra labor hours"
                type="number"
                step="0.25"
                min="0.25"
                className="h-8 w-20 bg-background text-right text-sm tabular-nums"
                value={extraHours}
                onChange={(e) => setExtraHours(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onAddExtraLabour(Number(extraHours), extraLabel, extraClassId || undefined)}
              />
              {classes && classes.length > 0 && (
                <select
                  aria-label="Extra labor class"
                  className="h-8 rounded-md border bg-background px-2 text-sm"
                  value={extraClassId || (classes.find((c) => c.is_active && /tech/i.test(c.name))?.id ?? classes.find((c) => c.is_active)?.id ?? '')}
                  onChange={(e) => setExtraClassId(e.target.value)}
                >
                  {classes.filter((c) => c.is_active).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
              <Button type="button" size="sm" onClick={() => onAddExtraLabour(Number(extraHours), extraLabel, extraClassId || undefined)}>
                Add labor
              </Button>
            </div>
          </div>
        )}
      </div>
      {(checksOpen || (settingsOpen && classes)) && (
        <div className="flex flex-col gap-4 lg:sticky lg:top-12 lg:max-h-[calc(100vh-4rem)] lg:w-72 lg:shrink-0 lg:overflow-y-auto">
          {checksOpen && (
            <aside className="rounded-md border p-3" aria-label="Checks">
              <ChecksPanel checks={checks} canFix={(r) => r.fix?.kind !== 'add' || !readOnly} onFix={onFix}
                onIgnore={checkActions.ignore} onTurnOff={checkActions.turnOff} onShowAgain={checkActions.showAgain} />
            </aside>
          )}
          {settingsOpen && classes && (
            <aside className="rounded-md border p-3" aria-label="Estimate settings">
              <SettingsPanel data={data} classes={classes} readOnly={readOnly} edit={edit} />
            </aside>
          )}
        </div>
      )}
    </div>
  )
}
