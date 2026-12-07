'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { Role } from '@/lib/auth'
import { canMovePin, dropKinds, fetchJobPlans, movePin, pinCodes, planPinsKey, type JobPlansData, type JobSheet, type PlanPin } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'
import { DropPin } from './drop-pin'
import { OpenPin, PinDetails } from './open-pin'
import { PlansView, type DropAt } from './plans-view'

const sheetName = (s: JobSheet | undefined) => s && (s.sheet_number || `Page ${s.page_no}`)

// A job's Plans with pins that can be dropped, opened, moved and deleted: what the office job page, /field and /my mount.
// `dropRfi` (office page only, so the field never loads RFIs) offers the RFI kind; `taskBody` is how this screen shows an
// opened task pin, `problemBody` an opened problem pin. Read only (closed job, View as): look and open only.
// `initialPinId` (/my's ?pin=, from a blocked card's problem line) opens that pin, on its sheet.
// `fill` and `inspect` (the office job page): PlansView fills the page, and a chosen pin shows in its details panel when wide.
export function JobPlans({ jobId, estimateId, role, me, readOnly, uploads, dropRfi, taskBody, problemBody, initialPinId, fill, inspect = false }: {
  jobId: string; estimateId: string | null; role: Role | null; me: string | null | undefined; readOnly: boolean; uploads?: ReactNode
  dropRfi?: (at: DropAt, close: () => void) => ReactNode
  taskBody?: (pin: PlanPin, close: () => void) => ReactNode
  problemBody?: (pin: PlanPin) => ReactNode
  initialPinId?: string; fill?: boolean; inspect?: boolean
}) {
  const queryClient = useQueryClient()
  const [dropping, setDropping] = useState<DropAt | null>(null)
  const [openId, setOpenId] = useState<string | null>(initialPinId ?? null)
  // PlansView's own query (one fetch): the opened pin is read from it, so a move or a re-read shows in it.
  const plans = useQuery({ queryKey: planPinsKey(jobId), queryFn: () => fetchJobPlans(createClient(), jobId, role) })
  const pins = plans.data?.pins ?? []
  const open = pins.find((p) => p.id === openId)
  const closeOpen = () => { setOpenId(null); void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) }) }   // the task may have moved on
  const [moving, setMoving] = useState<PlanPin | null>(null)
  const kinds = readOnly || !me ? [] : dropKinds(role).filter((k) => k !== 'rfi' || !!dropRfi)

  async function moved(pin: PlanPin, x: number, y: number) {
    setMoving(null)
    const key = planPinsKey(jobId)
    await queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<JobPlansData>(key, (old) => old && { ...old, pins: old.pins.map((p) => (p.id === pin.id ? { ...p, x, y } : p)) })
    try {
      await movePin(createClient(), pin.id, x, y)
    } catch (e) {
      toast.error(`Couldn’t move the pin: ${(e as Error).message}`)
    }
    void queryClient.invalidateQueries({ queryKey: key })
  }

  const close = () => setDropping(null)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) })
  const codes = pinCodes(pins)
  const panel = (pin: PlanPin) => (
    <PinDetails key={pin.id} panel pin={pin} code={codes.get(pin.id) ?? ''} sheet={sheetName(plans.data?.sheets.find((s) => s.id === pin.sheet_id))} jobId={jobId} role={role} readOnly={readOnly}
      canMove={canMovePin(role, me, pin, readOnly)} taskBody={taskBody?.(pin, refresh)} problemBody={problemBody?.(pin)} onMove={() => setMoving(pin)} onClose={refresh} />
  )
  return (
    <>
      <PlansView jobId={jobId} estimateId={estimateId} role={role} readOnly={readOnly} uploads={uploads} kinds={kinds}
        onDropPin={setDropping} moving={moving} onMoved={moved} onCancelMove={() => setMoving(null)}
        onOpenPin={(pin) => setOpenId(pin.id)} initialSheetId={pins.find((p) => p.id === initialPinId)?.sheet_id}
        fill={fill} inspect={inspect ? panel : undefined} />
      {dropping && dropping.kind !== 'rfi' && me && (
        <DropPin at={{ ...dropping, kind: dropping.kind }} jobId={jobId} userId={me} role={role} onClose={close} />
      )}
      {dropping?.kind === 'rfi' && dropRfi?.(dropping, close)}
      {open && (
        <OpenPin pin={open} code={pinCodes(pins).get(open.id) ?? ''} sheet={sheetName(plans.data?.sheets.find((s) => s.id === open.sheet_id))} jobId={jobId} role={role} readOnly={readOnly}
          canMove={canMovePin(role, me, open, readOnly)} taskBody={taskBody?.(open, closeOpen)} problemBody={problemBody?.(open)}
          onMove={() => { setMoving(open); setOpenId(null) }} onClose={closeOpen} />
      )}
    </>
  )
}
