'use client'

// One editor for the office's Settings → Checks and the supervisor's /field/settings (spec: supervisors may switch
// rules, 23 and 24 included, and set their numbers). Every save shows at once and is undone with a message on failure.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, CARD_PILL, CARD_ROWS, TBL } from '@/components/ui/studio-page'
import { checkRuleChangesQuery, checkRulesQuery, STARTER_RULE_TEXT, type CheckRule } from '@/lib/check-rules'
import { cantCheckList, DEVICE_TYPES, deviceLabel, type DeviceType } from '@/lib/device-types'
import {
  houseStandardChangesQuery, houseStandardsQuery, saveHouseStandards, type HouseStandards,
} from '@/lib/house-standards'
import { itemsQuery } from '@/lib/library'
import { formatBp, formatCents, parseMoneyToCents, parseNumber, parsePercentToBp } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

type Params = Record<string, number>
type Scope = 'section' | 'estimate'
type RuleEdit =
  | { type: 'update'; id: string; patch: Partial<Pick<CheckRule, 'enabled' | 'severity' | 'params'>> }
  | { type: 'add'; rule: CheckRule }
  | { type: 'delete'; id: string }
  | { type: 'param'; id: string; key: string; value: number } // one number, merged into params on the server
const applyRuleEdit = (rs: CheckRule[], e: RuleEdit): CheckRule[] =>
  e.type === 'add' ? [...rs.filter((r) => r.id !== e.rule.id), e.rule]
    : e.type === 'delete' ? rs.filter((r) => r.id !== e.id)
      : e.type === 'param' ? rs.map((r) => (r.id === e.id ? { ...r, params: { ...(r.params as Params), [e.key]: e.value } } : r))
        : rs.map((r) => (r.id === e.id ? { ...r, ...e.patch } : r))
const ruleEditKey = ['check-rules-edit']

// Shares the House standards editor's cache and edit queue, so both show the same margin floor at once.
type StandardsEdit = Partial<HouseStandards>
const applyStandards = (d: HouseStandards, e: StandardsEdit): HouseStandards => ({ ...d, ...e })

const paramLabels: Record<string, string> = {
  feet: 'Feet',
  max_feet: 'Longest run (ft)',
  factor: 'Times catalogue',
  max_cents_per_ft: 'Most per foot',
  min_feet: 'Fewest feet',
  below_pct: '% below catalogue',
}
const isMoney = (key: string) => key.endsWith('_cents_per_ft')
const paramText = (key: string, v: unknown) => (typeof v !== 'number' ? '–' : isMoney(key) ? formatCents(v) : String(v))

const typedText = (r: Pick<CheckRule, 'when_type' | 'needs_qty' | 'needs_type' | 'scope'>) =>
  `Every ${deviceLabel(r.when_type)} needs ${r.needs_qty} ${deviceLabel(r.needs_type)} in the same ${r.scope}`
const ruleName = (r: CheckRule) => (r.starter_no === null ? typedText(r) : `Rule ${r.starter_no}`)
const when = (at: string) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const severityLabel = (s: unknown) => (s === 'note' ? 'Note' : 'Warning')

// What changed, naming changed keys only.
function changeText(action: string, oldRow: CheckRule | null, newRow: CheckRule | null): string {
  if (action === 'insert') return 'Added'
  if (action === 'delete') return 'Deleted'
  if (!oldRow || !newRow) return '–'
  const out: string[] = []
  if (oldRow.enabled !== newRow.enabled) out.push(newRow.enabled ? 'Turned on' : 'Turned off')
  if (oldRow.severity !== newRow.severity) out.push(`Severity: ${severityLabel(oldRow.severity)} → ${severityLabel(newRow.severity)}`)
  const was = (oldRow.params ?? {}) as Params, now = (newRow.params ?? {}) as Params
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (was[k] !== now[k]) out.push(`${paramLabels[k] ?? k}: ${paramText(k, was[k])} → ${paramText(k, now[k])}`)
  }
  return out.join('; ') || '–'
}

export function CheckRulesEditor() {
  const queryClient = useQueryClient()
  const db = createClient()
  const load = useQuery(checkRulesQuery)
  const history = useQuery(checkRuleChangesQuery)
  const standardsLoad = useQuery(houseStandardsQuery)
  const itemsLoad = useQuery(itemsQuery)
  const rules = useOptimisticData<CheckRule[], RuleEdit>(checkRulesQuery.queryKey, ruleEditKey, applyRuleEdit)
  const standards = useOptimisticData<HouseStandards, StandardsEdit>(['house-standards'], ['house-standards-edit'], applyStandards)

  const { mutate } = useMutation({
    ...optimisticMutationOptions<CheckRule[], RuleEdit>({
      queryClient,
      queryKey: checkRulesQuery.queryKey,
      mutationKey: ruleEditKey,
      apply: applyRuleEdit,
      mutationFn: async (e) => {
        if (e.type === 'param') {
          const { data, error } = await db.rpc('set_check_rule_param', { p_id: e.id, p_key: e.key, p_value: e.value })
          if (error) throw error
          if (!data) throw new Error('Not saved')
          return
        }
        const { data, error } = e.type === 'add'
          ? await db.from('check_rules').insert({ id: e.rule.id, when_type: e.rule.when_type, needs_qty: e.rule.needs_qty,
            needs_type: e.rule.needs_type, scope: e.rule.scope }).select('id')
          : e.type === 'delete'
            ? await db.from('check_rules').delete().eq('id', e.id).select('id')
            : await db.from('check_rules').update(e.patch).eq('id', e.id).select('id')
        if (error) throw error
        if (!data.length) throw new Error('Not saved')
      },
      errorMessage: (e) => e.type === 'add' ? 'Could not add the rule' : e.type === 'delete' ? 'Could not delete the rule'
        : 'Could not save the rule — your change was undone',
    }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: checkRuleChangesQuery.queryKey }),
  })
  const saveStandards = useMutation({
    ...optimisticMutationOptions<HouseStandards, StandardsEdit>({
      queryClient,
      queryKey: ['house-standards'],
      mutationKey: ['house-standards-edit'],
      apply: applyStandards,
      mutationFn: (patch) => saveHouseStandards(db, patch),
      errorMessage: () => 'Could not save Margin floor',
    }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: houseStandardChangesQuery.queryKey }),
  })

  // Only the one number is sent and merged on the server, so another person's edit of the rule's other number stays.
  const setParam = (id: string, key: string, value: number) => mutate({ type: 'param', id, key, value })

  if (!rules) return load.isError ? <LoadError what="check rules" onRetry={() => load.refetch()} /> : null
  const cantCheck = itemsLoad.data ? cantCheckList(itemsLoad.data) : null

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <section aria-labelledby="check-rules" className={CARD_FRAME}>
      <div className={CARD_BAR}><h2 id="check-rules" className={CARD_HEAD}>Rules</h2><span className={CARD_PILL}>{rules.length}</span></div>
      <ul className={CARD_ROWS}>
        {rules.map((r) => {
          const id = `rule-${r.id}`
          const params = r.params as Params
          return (
            <li key={r.id} aria-label={ruleName(r)} className="flex flex-col gap-2 py-3 pr-4 pl-[18px]">
              <p className="text-sm max-sm:text-base">
                {r.starter_no === null ? `${typedText(r)}.` : <><span className="font-medium">{r.starter_no}.</span> {STARTER_RULE_TEXT[r.starter_no]}</>}
              </p>
              <div className="flex flex-wrap items-end gap-4">
                <label className="flex h-8 items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={r.enabled}
                    onChange={(e) => mutate({ type: 'update', id: r.id, patch: { enabled: e.target.checked } })} />
                  On
                </label>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${id}-severity`}>Severity</Label>
                  <select id={`${id}-severity`} className="h-[34px] rounded-lg border border-line bg-surface px-2 text-sm max-sm:text-base pointer-coarse:h-11" value={r.severity}
                    onChange={(e) => mutate({ type: 'update', id: r.id, patch: { severity: e.target.value as CheckRule['severity'] } })}>
                    <option value="note">Note</option>
                    <option value="warning">Warning</option>
                  </select>
                </div>
                {Object.keys(params).map((k) => (
                  <ParamInput key={k} id={`${id}-${k}`} name={k} value={params[k]} onSave={(v) => setParam(r.id, k, v)} />
                ))}
                {r.starter_no === 24 && standards && (
                  <PercentInput id={`${id}-margin-floor`} value={standards.margin_floor_bp}
                    onSave={(bp) => saveStandards.mutate({ margin_floor_bp: bp })} />
                )}
                {r.starter_no === 24 && !standards && standardsLoad.isError && (
                  <LoadError what="the margin floor" onRetry={() => standardsLoad.refetch()} />
                )}
                {r.starter_no === null && (
                  <Button size="sm" variant="outline" onClick={() => mutate({ type: 'delete', id: r.id })}>Delete rule</Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      </section>
      <AddRule onAdd={(rule) => mutate({ type: 'add', rule })} />
      <section aria-labelledby="cant-check" className={CARD_FRAME}>
        <div className={CARD_BAR}><h2 id="cant-check" className={CARD_HEAD}>Can&apos;t check</h2></div>
        <div className={`${CARD_BODY} flex flex-col gap-2`}>
        {!cantCheck ? (
          itemsLoad.isError ? <LoadError what="the catalogue" onRetry={() => itemsLoad.refetch()} />
            : <p className="text-sm text-ink-muted">Loading…</p>
        ) : cantCheck.length === 0 ? (
          <p className="text-sm text-ink-muted">Every active catalogue item has the numbers the checks need.</p>
        ) : (
          <ul className="list-disc pl-5 text-sm">{cantCheck.map((t) => <li key={t}>{t}</li>)}</ul>
        )}
      </div>
    </section>
      <section aria-labelledby="check-history" className={CARD_FRAME}>
        <div className={CARD_BAR}><h2 id="check-history" className={CARD_HEAD}>History</h2></div>
        <div className={`${CARD_BODY} flex flex-col gap-2`}>
        {history.isError ? (
          <LoadError what="history" onRetry={() => history.refetch()} />
        ) : history.data?.length === 0 ? (
          <p className="text-sm text-ink-muted">No changes yet.</p>
        ) : (
          <table className={TBL}>
            <thead>
              <tr className="text-left [&>th]:border-b [&>th]:border-line [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-[11.5px] [&>th]:font-medium [&>th]:text-ink-muted">
                <th className="py-1">Who</th><th>When</th><th>Rule</th><th>Change</th>
              </tr>
            </thead>
            <tbody>
              {history.data?.map((h) => {
                const oldRow = h.old_row as CheckRule | null, newRow = h.new_row as CheckRule | null
                const row = newRow ?? oldRow
                return (
                  <tr key={h.id} className="[&>td]:border-b [&>td]:border-line2 [&>td]:p-2.5">
                    <td className="py-1 break-words">{h.changed_by_name}</td>
                    <td>{when(h.created_at)}</td>
                    <td>{row ? ruleName(row) : '–'}</td>
                    <td>{changeText(h.action, oldRow, newRow)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
    </div>
  )
}

// A rule's number; saves on blur. A bad entry goes back to the saved value with a message.
function ParamInput({ id, name, value, onSave }: { id: string; name: string; value: number; onSave: (v: number) => void }) {
  const label = paramLabels[name] ?? name
  const show = (v: number) => (isMoney(name) ? formatCents(v) : String(v))
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        key={value}
        className="h-8 w-28"
        defaultValue={show(value)}
        inputMode="decimal"
        onBlur={(e) => {
          const v = isMoney(name) ? parseMoneyToCents(e.target.value) : parseNumber(e.target.value)
          if (v === null || v < 0) {
            e.target.value = show(value)
            return void toast.error(`${label} must be a number of 0 or more`)
          }
          if (name === 'factor' && v <= 1) { // 1× or less would flag every price
            e.target.value = show(value)
            return void toast.error(`${label} must be more than 1, like 3`)
          }
          e.target.value = show(v)
          if (v !== value) onSave(v)
        }}
      />
    </div>
  )
}

function PercentInput({ id, value, onSave }: { id: string; value: number; onSave: (bp: number) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>Margin floor</Label>
      <Input
        id={id}
        key={value}
        className="h-8 w-28"
        defaultValue={formatBp(value)}
        inputMode="decimal"
        onBlur={(e) => {
          const bp = parsePercentToBp(e.target.value)
          if (bp === null || bp < 0 || bp > 10000) {
            e.target.value = formatBp(value)
            return void toast.error('Margin floor must be a percentage from 0 to 100, like 20%')
          }
          e.target.value = formatBp(bp)
          if (bp !== value) onSave(bp)
        }}
      />
    </div>
  )
}

// Every [device type] needs [N] [device type] in the same [Section | Estimate].
function AddRule({ onAdd }: { onAdd: (rule: CheckRule) => void }) {
  const [whenType, setWhenType] = useState<DeviceType>('camera')
  const [qty, setQty] = useState('1')
  const [needsType, setNeedsType] = useState<DeviceType>('mount')
  const [scope, setScope] = useState<Scope>('section')
  const select = 'h-8 rounded-md border bg-background px-2 text-sm max-lg:h-11 pointer-coarse:h-11'
  const types = DEVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)
  return (
    <section aria-labelledby="add-rule" className={CARD_FRAME}>
      <div className={CARD_BAR}><h2 id="add-rule" className={CARD_HEAD}>Add a rule</h2></div>
      <div className={`${CARD_BODY} flex flex-col gap-2`}>
      <form
        className="flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          const n = parseNumber(qty, 2)
          if (n === null || n <= 0) return void toast.error('How many must be a number above 0, like 1')
          onAdd({ id: crypto.randomUUID(), starter_no: null, enabled: true, severity: 'warning', params: {},
            when_type: whenType, needs_qty: n, needs_type: needsType, scope })
        }}
      >
        Every
        <select aria-label="Device type" className={select} value={whenType} onChange={(e) => setWhenType(e.target.value as DeviceType)}>{types}</select>
        needs
        <Input aria-label="How many" className="h-8 w-16" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        <select aria-label="Needed device type" className={select} value={needsType} onChange={(e) => setNeedsType(e.target.value as DeviceType)}>{types}</select>
        in the same
        <select aria-label="In the same" className={select} value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
          <option value="section">Section</option>
          <option value="estimate">Estimate</option>
        </select>
        <Button type="submit" size="sm">Add</Button>
      </form>
    </div>
    </section>
  )
}
