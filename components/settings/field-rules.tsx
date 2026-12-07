'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { fieldRulesQuery, saveFieldRules, workday, type FieldRulesEdit } from '@/lib/field-rules'
import { createClient } from '@/lib/supabase/client'

const FIELD = 'max-lg:h-11 pointer-coarse:h-11 max-sm:text-base'
const HINT = 'text-xs text-ink-muted max-sm:text-base'

/** Settings → Field rules: save on blur, as the Company form does; a refused or failed save puts the value back. */
export function FieldRulesForm() {
  const queryClient = useQueryClient()
  const load = useQuery(fieldRulesQuery)
  const save = useMutation({
    mutationFn: (patch: FieldRulesEdit) => saveFieldRules(createClient(), patch),
    onError: (e) => toast.error(`Not saved: ${e.message}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fieldRulesQuery.queryKey }),
  })
  const r = load.data
  if (!r) return load.isError ? <LoadError what="field rules" onRetry={() => load.refetch()} /> : null
  const day = workday(r)

  return (
    <>
      <StudioCard title="Work day">
        <div className={`${CARD_BODY} grid max-w-3xl gap-4 sm:grid-cols-2`}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="workday_starts">Starts</Label>
            <Input id="workday_starts" type="time" className={FIELD} key={day.starts} defaultValue={day.starts}
              onBlur={(e) => e.target.value && e.target.value !== day.starts && save.mutate({ workday_starts: e.target.value })} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="workday_ends">Ends</Label>
            <Input id="workday_ends" type="time" className={FIELD} key={day.ends} defaultValue={day.ends}
              onBlur={(e) => e.target.value && e.target.value !== day.ends && save.mutate({ workday_ends: e.target.value })} />
          </div>
          <p className={`${HINT} sm:col-span-2`}>New visits start and end at these times.</p>
        </div>
      </StudioCard>
      <StudioCard title="Overtime">
        <div className={`${CARD_BODY} flex max-w-3xl flex-col gap-2`}>
          <Label htmlFor="overtime_after_hours">Overtime after</Label>
          <div className="flex flex-wrap items-center gap-2 text-sm max-sm:text-base">
            <Input id="overtime_after_hours" inputMode="decimal" className={`${FIELD} w-24`} key={String(r.overtime_after_hours)}
              defaultValue={String(r.overtime_after_hours)} aria-describedby="overtime_hint"
              onBlur={(e) => {
                const n = Number(e.target.value.trim())
                if (!Number.isFinite(n) || n < 1 || n > 80) {
                  e.target.value = String(r.overtime_after_hours)
                  return void toast.error('Overtime is 1 to 80 hours a week')
                }
                if (n !== Number(r.overtime_after_hours)) save.mutate({ overtime_after_hours: n })
              }} />
            hours a week
          </div>
          <p id="overtime_hint" className={HINT}>Weekly only: Arizona follows the federal 40-hour week, with no daily overtime. The Hours by tech tile marks this line.</p>
        </div>
      </StudioCard>
      <StudioCard title="New jobs">
        <div className={`${CARD_BODY} flex max-w-3xl flex-col gap-2`}>
          <label className="flex min-h-11 items-center gap-2 text-sm max-sm:text-base">
            <input type="checkbox" className="size-5" checked={r.new_jobs_gc_daily_logs}
              onChange={(e) => save.mutate({ new_jobs_gc_daily_logs: e.target.checked })} />
            GC requires daily logs
          </label>
          <p className={HINT}>New jobs start with this ticked. Change it per job on the job&apos;s details.</p>
        </div>
      </StudioCard>
      <p className={HINT}>Check-in distance flagging comes with the next phase{r.checkin_flag_ft ? ` (set to ${r.checkin_flag_ft} ft)` : ''}. Far check-ins are allowed.</p>
    </>
  )
}
