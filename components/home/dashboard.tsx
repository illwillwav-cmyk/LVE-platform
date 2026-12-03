'use client'
// Office home: a grid of widgets each office person arranges for themselves (Customize → move, size, add, remove → Save layout).
import {
  closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { memo, useState } from 'react'
import { toast } from 'sonner'
import { HoursWidget } from '@/components/home/widgets/hours'
import { LaborWidget } from '@/components/home/widgets/labor'
import { MarginsWidget } from '@/components/home/widgets/margins'
import { MoneyWidget } from '@/components/home/widgets/money'
import { OnSiteWidget } from '@/components/home/widgets/onsite'
import { CONTROL, PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { ScheduleWidget } from '@/components/home/widgets/schedule'
import { TodoWidget } from '@/components/home/widgets/todo'
import { WeekWidget } from '@/components/home/widgets/week'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import {
  addWidget, DEFAULT_LAYOUT, fetchLayout, hiddenWidgets, homeLayoutKey, LayoutChangedError, moveWidget, nextSize, removeWidget, resizeWidget,
  saveLayout, SIZE_LABELS, WIDGETS, type SavedLayout, type Widget, type WidgetId, type WidgetSize,
} from '@/lib/dashboard-layout'
import { createClient } from '@/lib/supabase/client'
import { useIsPhone } from '@/lib/use-is-phone'

// Memoized: a drag re-renders the tiles, never the widgets inside them.
const BODY: Record<WidgetId, React.ComponentType> = {
  todo: memo(TodoWidget), onsite: memo(OnSiteWidget), week: memo(WeekWidget), labor: memo(LaborWidget),
  schedule: memo(ScheduleWidget), hours: memo(HoursWidget), money: memo(MoneyWidget),
  margins: memo(MarginsWidget),
}
// One column on a phone; two from 768 px; four from 1280 px, where Small, Medium, Large and Full width all differ.
const SPAN: Record<WidgetSize, string> = { s: '', m: 'md:col-span-2', l: 'md:col-span-2 xl:col-span-3', f: 'md:col-span-2 xl:col-span-4' }
const SELECT = `${CONTROL} min-h-8 rounded-md border bg-background px-2 text-sm`

function Tile({ widget, index, editing, busy, phone, onChange }: {
  widget: Widget; index: number; editing: boolean; busy: boolean; phone: boolean; onChange: (next: (l: Widget[]) => Widget[]) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: widget.id, disabled: !editing || busy })
  const { title, sizes } = WIDGETS[widget.id]
  const Body = BODY[widget.id]
  return (
    <div
      ref={setNodeRef}
      data-widget={widget.id}
      data-size={widget.size}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={`min-w-0 ${SPAN[widget.size]} ${editing ? 'flex flex-col gap-2 rounded-lg outline-2 outline-dashed outline-border outline-offset-4' : ''} ${isDragging ? 'z-10 opacity-60' : ''}`}
    >
      {editing && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${title} controls`}>
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Move ${title}`}
            disabled={busy}
            aria-roledescription="movable widget"
            className={`${CONTROL} min-h-8 min-w-11 cursor-grab touch-none rounded-md border px-2 text-sm select-none focus-visible:ring-2 focus-visible:ring-ring`}
          >
            ⠿ <span className="font-medium">{title}</span>
          </button>
          {!phone && (
            <>
              <select aria-label={`Size of ${title}`} className={SELECT} value={widget.size} disabled={busy}
                onChange={(e) => onChange((l) => resizeWidget(l, widget.id, e.target.value as WidgetSize))}>
                {sizes.map((s) => <option key={s} value={s}>{SIZE_LABELS[s]}</option>)}
              </select>
              <Button variant="outline" size="sm" className={CONTROL} aria-label={`Resize ${title}`} title="Step to the next size" disabled={busy}
                onClick={() => onChange((l) => resizeWidget(l, widget.id, nextSize(widget)))}>⤡</Button>
            </>
          )}
          <Button variant="outline" size="sm" className={`${CONTROL} ml-auto`} disabled={busy} onClick={() => onChange((l) => removeWidget(l, widget.id))}>
            Remove widget<span className="sr-only"> {title}</span>
          </Button>
          <span className="sr-only">Position {index + 1}</span>
        </div>
      )}
      <Body />
    </div>
  )
}

export function Dashboard({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const phone = useIsPhone()
  const layout = useQuery({ queryKey: homeLayoutKey, queryFn: () => fetchLayout(createClient()) })
  const [draft, setDraft] = useState<Widget[] | null>(null)
  const [changed, setChanged] = useState(false)
  // the row's stamp when Customize was pressed: a refetch while editing must not make an old draft look current
  const [readAt, setReadAt] = useState<string | null>(null)
  const editing = draft !== null
  // A layout that can't be read shows the default to look at, but Customize stays off so it is never saved over the real one.
  const shown = draft ?? layout.data?.widgets ?? (layout.isError ? DEFAULT_LAYOUT : null)

  const save = useMutation({
    mutationFn: async (next: Widget[]) => {
      const db = createClient()
      const uid = (await db.auth.getClaims()).data?.claims.sub
      if (!uid) throw new Error('signed out')
      return saveLayout(db, uid, next, readAt)
    },
    onSuccess: (saved: SavedLayout) => {
      queryClient.setQueryData(homeLayoutKey, saved)
      setDraft(null)
      toast('Layout saved')
    },
    onError: (e) => (e instanceof LayoutChangedError ? setChanged(true) : toast.error('Couldn’t save the layout')),
  })
  const reload = () => {
    setChanged(false)
    setDraft(null)
    layout.refetch()
  }
  const busy = save.isPending

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // a short press lifts a widget; a swipe still scrolls the page
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const titleOf = (id: unknown) => WIDGETS[id as WidgetId]?.title ?? 'widget'
  const positionOf = (id: unknown) => (draft?.findIndex((w) => w.id === id) ?? 0) + 1
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (busy || !over || active.id === over.id) return
    setDraft((l) => l && moveWidget(l, l.findIndex((w) => w.id === active.id), l.findIndex((w) => w.id === over.id)))
  }
  const change = (next: (l: Widget[]) => Widget[]) => { if (!busy) setDraft((l) => l && next(l)) }
  const hidden = draft ? hiddenWidgets(draft) : []

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3" data-dashboard-header>
        <div className="flex flex-wrap items-center gap-3">{children}</div>
        {!editing ? (
          <Button variant="outline" className={CONTROL} disabled={!layout.data || layout.isError}
            onClick={() => { setReadAt(layout.data!.updatedAt); setDraft(layout.data!.widgets) }}>Customize</Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {!phone && hidden.length > 0 && (
              <select aria-label="Add widget" className={SELECT} value="" disabled={busy}
                onChange={(e) => e.target.value && change((l) => addWidget(l, e.target.value as WidgetId))}>
                <option value="">Add widget…</option>
                {hidden.map((id) => <option key={id} value={id}>{WIDGETS[id].title}</option>)}
              </select>
            )}
            {!phone && <Button variant="outline" className={CONTROL} disabled={busy} onClick={() => setDraft(DEFAULT_LAYOUT)}>Reset to default</Button>}
            <Button variant="ghost" className={CONTROL} disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
            <Button className={CONTROL} disabled={busy || changed} onClick={() => save.mutate(draft)}>Save layout</Button>
          </div>
        )}
      </header>
      {layout.isError && <LoadError what="your layout" onRetry={() => layout.refetch()} />}
      {changed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/50 px-4 py-3 text-sm">
          <span>Your layout changed in another tab. Reload to see it.</span>
          <Button variant="outline" size="sm" className={CONTROL} onClick={reload}>Reload</Button>
        </div>
      )}
      {editing && (
        <p className="text-sm text-muted-foreground">
          Drag a widget by its handle, or focus the handle and press Space, the arrow keys, then Space.{phone ? '' : ' Pick a size from its menu or step through the sizes.'}
        </p>
      )}

      {!shown ? <PlaceholderRows count={4} /> : shown.length === 0 ? (
        <p className="rounded-lg border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">No widgets. Customize, then Add widget.</p>
      ) : (
        <DndContext
          id="home-dashboard"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements: {
              onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
              onDragOver: ({ active, over }) => (over ? `${titleOf(active.id)} is over ${titleOf(over.id)}.` : `${titleOf(active.id)} is not over a place.`),
              onDragEnd: ({ active, over }) => (over ? `${titleOf(active.id)} dropped at position ${positionOf(over.id)}.` : `${titleOf(active.id)} put back.`),
              onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
            },
          }}
        >
          <SortableContext items={shown.map((w) => w.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" data-dashboard>
              {shown.map((w, i) => <Tile key={w.id} widget={w} index={i} editing={editing} busy={busy} phone={phone} onChange={change} />)}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  )
}
