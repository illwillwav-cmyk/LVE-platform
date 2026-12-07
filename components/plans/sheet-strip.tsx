'use client'

import { useQuery } from '@tanstack/react-query'
import { sheetSource, type JobSheet, type PlanPin } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'
import { imageSigner, type Signer } from '@/lib/takeoff/sheet-images'

// The job's sheets: a thumb, sheet number (mono) and title, with each sheet's pin count. A row when Plans is narrow, a column when it is wide (PlansView's container).
// Archived sheets come last (fetchJobPlans orders them so) under their own label. `column`: always a column (the phone's Sheets sheet).
export function SheetStrip({ sheets, pins, currentId, onSelect, estimateId = null, column = false }: {
  sheets: JobSheet[]; pins: PlanPin[]; currentId: string | null; onSelect: (id: string) => void; estimateId?: string | null; column?: boolean
}) {
  const count = new Map<string, number>()
  for (const p of pins) count.set(p.sheet_id, (count.get(p.sheet_id) ?? 0) + 1)
  return (
    <nav aria-label="Sheets" className={column ? 'flex min-w-0 flex-col gap-2 [&_button]:min-h-[52px] [&_button]:w-auto [&_span]:text-base' : 'flex min-w-0 gap-2 overflow-x-auto pb-1 @4xl:min-h-0 @4xl:flex-col @4xl:gap-1.5 @4xl:overflow-x-visible @4xl:overflow-y-auto @4xl:pb-0'}>
      <p className="hidden px-1 pt-1.5 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase @4xl:block">Sheets</p>
      {sheets.map((s, i) => {
        const n = count.get(s.id) ?? 0
        return (
          <div key={s.id} className="contents">
            {s.archived && !sheets[i - 1]?.archived && (
              <p className="shrink-0 self-center px-1 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase @4xl:mt-2 @4xl:self-auto">Archived</p>
            )}
            <button type="button" aria-current={s.id === currentId ? 'true' : undefined} onClick={() => onSelect(s.id)}
              className="group grid min-h-11 w-48 shrink-0 grid-cols-[44px_minmax(0,1fr)] items-center gap-2.5 rounded-lg border border-line bg-surface p-1.5 text-left hover:bg-sunken aria-[current=true]:border-navy aria-[current=true]:bg-navy-50 @4xl:w-full @4xl:border-transparent @4xl:bg-transparent @4xl:hover:bg-surface @4xl:aria-[current=true]:border-line @4xl:aria-[current=true]:bg-surface @4xl:aria-[current=true]:shadow-card">
              <Thumb sheet={s} estimateId={estimateId} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-mono text-xs font-semibold text-ink max-md:text-base">{s.sheet_number || `Page ${s.page_no}`}</span>
                <span className="truncate text-xs text-ink-muted max-md:text-base">{s.title || 'Untitled'} · {n} pin{n === 1 ? '' : 's'}</span>
              </span>
            </button>
          </div>
        )
      })}
    </nav>
  )
}

// One signer per storage prefix (it batches and caches the links).
const signers = new Map<string, Signer>()
const signerFor = (prefix: string) => signers.get(prefix) ?? signers.set(prefix, imageSigner(createClient(), prefix)).get(prefix)!

// The sheet's stored thumb; the mockup's grid pattern while it loads, offline, or when it fails.
function Thumb({ sheet, estimateId }: { sheet: JobSheet; estimateId: string | null }) {
  const { prefix, id } = sheetSource(sheet, estimateId)
  const thumb = useQuery({ queryKey: ['sheet-thumb', prefix, id], queryFn: () => signerFor(prefix)(id, 'thumb'), staleTime: 50 * 60_000, retry: false })
  return (
    <span aria-hidden className="block h-[34px] w-11 overflow-hidden rounded-[4px] border border-line bg-white bg-[linear-gradient(#e6eaf1_1px,transparent_1px),linear-gradient(90deg,#e6eaf1_1px,transparent_1px)] bg-size-[6px_6px] group-aria-[current=true]:border-navy">
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch */}
      {thumb.data && <img src={thumb.data} alt="" className="size-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
    </span>
  )
}
