'use client'

import { Check, ChevronRight, Circle, Slash } from 'lucide-react'
import Link from 'next/link'
import { Button, buttonVariants } from '@/components/ui/button'
import type { FlowAction, FlowState, FlowStepItem } from '@/lib/flow'

const STEP_NAMES: Record<FlowStepItem['step'], string> = {
  walk: 'Walk',
  estimate: 'Estimate',
  job: 'Job',
  invoice: 'Invoice',
}

function StepIcon({ state }: { state: FlowStepItem['state'] }) {
  if (state === 'done') return <Check className="size-3.5 shrink-0 text-emerald-600" aria-hidden />
  if (state === 'skipped') return <Slash className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
  if (state === 'current') return <Circle className="size-3 shrink-0 fill-primary text-primary" aria-hidden />
  return <Circle className="size-3 shrink-0 text-muted-foreground/60" aria-hidden />
}

function StepContent({ item }: { item: FlowStepItem }) {
  const baseClass =
    item.state === 'current'
      ? 'inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary'
      : item.state === 'done'
        ? 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground'
        : item.state === 'skipped'
          ? 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground line-through'
          : 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground'

  if (item.href) {
    const external = /^https?:\/\//.test(item.href)
    if (external) {
      return (
        <a href={item.href} target="_blank" rel="noreferrer" className={`${baseClass} underline hover:bg-muted`}>
          <StepIcon state={item.state} />
          <span>{item.label}</span>
        </a>
      )
    }
    return (
      <Link href={item.href} className={`${baseClass} underline hover:bg-muted`}>
        <StepIcon state={item.state} />
        <span>{item.label}</span>
      </Link>
    )
  }

  return (
    <span className={baseClass}>
      <StepIcon state={item.state} />
      <span>{item.label}</span>
    </span>
  )
}

export function FlowBar({
  flow,
  onAction,
  busy = false,
}: {
  flow: FlowState
  onAction?: (action: FlowAction) => void
  busy?: boolean
}) {
  const currentIdx = Math.max(0, flow.steps.findIndex((s) => s.state === 'current'))
  const currentStep = flow.steps[currentIdx]   // undefined when there are no steps (a service call)
  const isExternalNext = !!flow.next?.href && /^https?:\/\//.test(flow.next.href)

  const big = 'max-md:min-h-11'   // 44 px on a phone
  const actionButton = (n: NonNullable<FlowState['next']>, primary: boolean) => (
    <Button type="button" size="sm" variant={primary ? 'default' : 'outline'} className={big} disabled={busy} onClick={() => onAction?.(n.action!)}>
      {busy && primary ? 'Working…' : n.label}
    </Button>
  )

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2" aria-label="Next step" role="group">
      {flow.steps.length > 0 && <>
        {/* Compact step label below 480 px */}
        <div className="text-xs font-medium text-muted-foreground min-[480px]:hidden">
          Step {currentIdx + 1} of {flow.steps.length}: <span className="font-semibold text-foreground">{STEP_NAMES[currentStep.step]}</span>
        </div>

        {/* Full ordered list from 480 px up */}
        <ol aria-label="Where this is" className="hidden flex-wrap items-center gap-1 min-[480px]:flex">
          {flow.steps.map((item, idx) => (
            <li
              key={item.step}
              aria-current={item.state === 'current' ? 'step' : undefined}
              className="inline-flex items-center gap-1"
            >
              <StepContent item={item} />
              {idx < flow.steps.length - 1 && (
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
              )}
            </li>
          ))}
        </ol>
      </>}

      {(flow.next || flow.also) && (
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {flow.next?.reason && <p className="min-w-0 text-sm text-muted-foreground" data-testid="next-reason">{flow.next.reason}</p>}
          {flow.also?.action ? actionButton(flow.also, false) : flow.also?.href && (
            <Link href={flow.also.href} className={buttonVariants({ size: 'sm', variant: 'outline', className: big })}>{flow.also.label}</Link>
          )}
          {!flow.next ? null : flow.next.action ? actionButton(flow.next, true) : flow.next.href ? (
            isExternalNext ? (
              <a
                href={flow.next.href}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ size: 'sm', className: big })}
              >
                {flow.next.label}
              </a>
            ) : (
              <Link href={flow.next.href} className={buttonVariants({ size: 'sm', className: big })}>
                {flow.next.label}
              </Link>
            )
          ) : null}
        </div>
      )}
    </div>
  )
}
