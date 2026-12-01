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
  const currentStep = flow.steps[currentIdx]
  const isExternalNext = !!flow.next?.href && /^https?:\/\//.test(flow.next.href)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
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

      {flow.next && (
        <div className="ml-auto shrink-0">
          {flow.next.action ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => onAction?.(flow.next!.action!)}
            >
              {busy ? 'Working…' : flow.next.label}
            </Button>
          ) : flow.next.href ? (
            isExternalNext ? (
              <a
                href={flow.next.href}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ size: 'sm' })}
              >
                {flow.next.label}
              </a>
            ) : (
              <Link href={flow.next.href} className={buttonVariants({ size: 'sm' })}>
                {flow.next.label}
              </Link>
            )
          ) : null}
        </div>
      )}
    </div>
  )
}
