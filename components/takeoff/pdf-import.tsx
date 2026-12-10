'use client'

// The only component that loads lib/takeoff/pdf (dynamically, when a file is picked). The drawing set is read from disk
// in slices; only the ticked pages are drawn and stored, as images. Shared by takeoff (ImportDialog) and job plans
// (UploadPlans): the caller says where a sheet is stored and recorded. Imports nothing priced.
import { useMutation } from '@tanstack/react-query'
import { cn } from 'cn'
import { useRef, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'
import { screenSize } from '@/lib/takeoff/geometry'
import type { PageGeom } from '@/lib/takeoff/geometry'
import { checkFile, pageDrawer, sheetName, STORAGE_FULL, type Draw } from '@/lib/takeoff/import'
import type { PdfDoc } from '@/lib/takeoff/pdf'
import { importPlan } from '@/lib/takeoff/render-plan'
import { removeImages, sheetPaths } from '@/lib/takeoff/sheet-images'

const THUMB_SIDE = 160

// Draws, stores and records one ticked page; returns the recorded sheet's id.
export type StoreSheet = (
  src: { file: File; pageCount: number },
  sheet: { id: string; pageNo: number; name: string; geom: PageGeom },
  draw: Draw,
  o: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
) => Promise<string>

export type PdfImportProps = {
  label: string
  className?: string                            // on the pick button
  readOnly: boolean
  prefix: string                                // where store puts the images, so a cancelled sheet's are removed
  imported: (file: File) => Set<number>         // pages of this file already recorded (not tickable)
  store: StoreSheet
  onSheetDone: () => void
  onFinished?: (sheets: { id: string; name: string }[]) => void   // every ticked sheet recorded
}

export function PdfImport({ label, className, readOnly, ...rest }: PdfImportProps) {
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const [picked, setPicked] = useState<{ file: File; doc: PdfDoc } | null>(null)

  async function pick(file: File) {
    setError(null)
    const refusal = checkFile(file)
    if (refusal) return setError(refusal)
    setOpening(true)
    try {
      const { openPdf, PdfOpenError } = await import('@/lib/takeoff/pdf')
      try {
        setPicked({ file, doc: await openPdf(file) })
      } catch (e) {
        if (!(e instanceof PdfOpenError)) return setError((e as Error).message)
        setError({
          password: `${file.name} is password-protected. Remove the password and add it again.`,
          damaged: `${file.name} has a damaged index and cannot be opened at this size. Open it in Bluebeam, save it as a new file, and add that.`,
          invalid: `${file.name} could not be read as a PDF.`,
          // Also where a browser that cannot hold a very large file ends up (owner: say to split it).
          other: `${file.name} could not be read as a PDF. If it is a very large set, split it in Bluebeam first and add the parts.`,
        }[e.reason])
      }
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {!readOnly && (
        <label className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'relative cursor-pointer focus-within:ring-2', opening && 'opacity-50', className)}>
          {opening ? 'Opening…' : label}
          <input type="file" accept="application/pdf" aria-label={label} className="absolute -inset-px cursor-pointer opacity-0" disabled={opening}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f) }} />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {picked && <Picker {...picked} {...rest}
        onClose={() => { void picked.doc.close(); setPicked(null) }} />}
    </div>
  )
}

type Job = { n: number; name: string; state: 'waiting' | 'running' | 'done' | 'failed'; done: number; total: number; error?: string; id?: string }

function Picker({ file, doc, prefix, imported: importedOf, store, onSheetDone, onFinished, onClose }:
  Omit<PdfImportProps, 'label' | 'readOnly'> & { file: File; doc: PdfDoc; onClose: () => void }) {
  const names = doc.labels.map((l, i) => sheetName(file.name, l, i + 1))
  const pages = names.map((_, i) => i + 1)
  const imported = importedOf(file)

  const [find, setFind] = useState('')
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const lastTicked = useRef<number | null>(null)
  const [bytes, setBytes] = useState(doc.bytesRead())
  const [thumbs, setThumbs] = useState<Record<number, string | true>>({})   // true = drawn, text = why not
  const [sched] = useState(() => thumbScheduler(doc, (n, r) => { setThumbs((t) => ({ ...t, [n]: r })); setBytes(doc.bytesRead()) }))
  // One callback for the dialog's life, so a render does not re-observe every page cell.
  const [cellRef] = useState(() => (el: HTMLElement | null) => { if (!el) return; sched.observe(el); return () => sched.unobserve(el) })
  const [jobs, setJobsState] = useState<Job[] | null>(null)
  const jobsRef = useRef<Job[] | null>(null)
  const setJobs = (j: Job[] | null) => { jobsRef.current = j; setJobsState(j) }
  const update = (n: number, patch: Partial<Job>) => setJobs(jobsRef.current?.map((j) => (j.n === n ? { ...j, ...patch } : j)) ?? null)
  const ids = useRef(new Map<number, string>())   // once per dialog, so Retry repeats the same sheet
  const idOf = (n: number) => ids.current.get(n) ?? ids.current.set(n, crypto.randomUUID()).get(n)!
  const running = useRef(false)
  const abort = useRef<AbortController | null>(null)

  const shown = pages.filter((n) => names[n - 1].toLowerCase().includes(find.trim().toLowerCase()))
  const chosen = [...ticked].filter((n) => !imported.has(n)).sort((a, b) => a - b)

  function tick(n: number, shift: boolean) {
    const next = new Set(ticked)
    if (shift && lastTicked.current !== null) {
      const [a, b] = [lastTicked.current, n].sort((x, y) => x - y)
      for (const p of shown) if (p >= a && p <= b && !imported.has(p)) next.add(p)
    } else if (next.has(n)) next.delete(n)
    else next.add(n)
    if (next.has(n)) lastTicked.current = n
    setTicked(next)
  }

  // One mutation per sheet, so the nav shows Saving… and the browser warns before the tab closes.
  // networkMode always: offline, the sheet fails (and can be retried or cancelled) instead of waiting paused, out of Cancel's reach.
  const importSheet = useMutation({
    networkMode: 'always',
    mutationFn: async ({ n, signal }: { n: number; signal: AbortSignal }) => {
      const page = await doc.page(n)
      const id = idOf(n), images = importPlan(page.geom), db = createClient(), draw = pageDrawer(page, images)
      try {
        return await store({ file, pageCount: doc.pageCount },
          { id, pageNo: n, name: names[n - 1], geom: page.geom }, draw,
          { signal, onProgress: (done, total) => update(n, { done, total }) })
      } catch (e) {
        // A cancelled sheet leaves nothing behind. Storage refuses to remove the images of a sheet that was recorded after all.
        if (signal.aborted) await removeImages(db, sheetPaths(prefix, id, images))
        throw e
      } finally {
        draw.free()
        page.release()
        setBytes(doc.bytesRead())
      }
    },
  })

  async function run() {
    if (running.current) return
    running.current = true
    const ctrl = new AbortController()
    abort.current = ctrl
    try {
      for (let job; (job = jobsRef.current?.find((j) => j.state === 'waiting'));) {
        update(job.n, { state: 'running', done: 0 })
        try {
          const id = await importSheet.mutateAsync({ n: job.n, signal: ctrl.signal })
          update(job.n, { state: 'done', id })
          onSheetDone()
        } catch (e) {
          if (ctrl.signal.aborted) break
          const error = (e as Error).message
          update(job.n, { state: 'failed', error })
          // Storage full: every sheet left would draw and then fail the same way.
          if (error === STORAGE_FULL) {
            setJobs(jobsRef.current?.map((j) => (j.state === 'waiting' ? { ...j, state: 'failed', error } : j)) ?? null)
            break
          }
        }
      }
    } finally {
      running.current = false
    }
    if (ctrl.signal.aborted) setJobs(null)   // back to the grid, ticks as they were
    else if (jobsRef.current?.every((j) => j.state === 'done')) {
      onFinished?.(jobsRef.current.map((j) => ({ id: j.id!, name: j.name })))
      close()
    }
  }

  function start() {
    setJobs(chosen.map((n) => ({ n, name: names[n - 1], state: 'waiting', done: 0, total: 0 })))
    void run()
  }

  function close() {
    abort.current?.abort()
    sched.close()
    onClose()
  }

  const busy = jobs?.some((j) => j.state === 'running' || j.state === 'waiting')
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-4xl" data-bytes-read={bytes}>
        <DialogHeader>
          <DialogTitle className="break-all">{file.name}</DialogTitle>
          <p className="text-sm text-muted-foreground">{doc.pageCount} page{doc.pageCount === 1 ? '' : 's'}</p>
        </DialogHeader>

        <div className={cn('flex flex-col gap-3', jobs && 'hidden')}>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Find sheets" placeholder="Find sheets, e.g. T- or E-6" className="h-8 w-full sm:w-64" value={find}
              onChange={(e) => setFind(e.target.value)} />
            <Button variant="outline" size="sm" onClick={() => setTicked(new Set([...ticked, ...shown.filter((n) => !imported.has(n))]))}>Select all</Button>
            <Button variant="outline" size="sm" onClick={() => setTicked(new Set([...ticked].filter((n) => !shown.includes(n))))}>Clear</Button>
            <span className="text-sm text-muted-foreground">{chosen.length} selected</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">
            {pages.map((n) => {
              const done = imported.has(n), t = thumbs[n]
              return (
                <label key={n} data-page={n}
                  ref={cellRef}
                  className={cn('flex-col gap-1 rounded-md border p-2 text-sm [contain-intrinsic-size:auto_200px] [content-visibility:auto]',
                    shown.includes(n) ? 'flex' : 'hidden')}>
                  <span className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-sm bg-muted">
                    <canvas data-drawn={t === true ? 'true' : undefined} className={cn('max-h-full max-w-full', t !== true && 'invisible')} />
                  </span>
                  <span className="flex items-center gap-2">
                    <input type="checkbox" aria-label={names[n - 1]} checked={done || ticked.has(n)} disabled={done}
                      onChange={(e) => tick(n, (e.nativeEvent as MouseEvent).shiftKey)} />
                    <span className="truncate font-medium">{names[n - 1]}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">Page {n}{done && ' · Imported'}</span>
                  {typeof t === 'string' && <span className="text-xs text-destructive">{t}</span>}
                </label>
              )
            })}
          </div>
        </div>

        {jobs && (
          <ul className="flex flex-col gap-1">
            {jobs.map((j) => (
              <li key={j.n} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{j.name}</span>
                <span className={cn('text-muted-foreground', j.state === 'failed' && 'text-destructive')}>
                  {j.state === 'waiting' ? 'Waiting' : j.state === 'done' ? 'Done' : j.state === 'failed' ? j.error
                    : j.total ? `${j.done} of ${j.total} images` : 'Drawing…'}
                </span>
                {j.state === 'failed' && <Button size="sm" variant="outline" onClick={() => { update(j.n, { state: 'waiting', error: undefined }); void run() }}>Retry</Button>}
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          {jobs ? (
            <Button variant="outline" onClick={() => (busy ? abort.current?.abort() : setJobs(null))}>Cancel</Button>
          ) : (
            <Button disabled={!chosen.length} onClick={start}>Import {chosen.length} sheet{chosen.length === 1 ? '' : 's'}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Thumbnails drawn from the local file as cells scroll into view: one at a time, the most recently revealed first,
// cancelled when the cell leaves. Asking for a page's shape reads from the file, so nothing is drawn ahead.
function thumbScheduler(doc: PdfDoc, onDone: (n: number, r: string | true) => void) {
  const stack: number[] = [], finished = new Set<number>(), cells = new Map<number, HTMLElement>()
  let current: { n: number; cancel: () => void } | null = null, closed = false

  async function pump() {
    if (current || closed) return
    const n = stack.pop()
    if (n === undefined) return
    let cancelled = false
    const job = { n, cancel: () => { cancelled = true } }
    current = job
    try {
      const page = await doc.page(n)
      try {
        const canvas = cells.get(n)?.querySelector('canvas')
        if (!cancelled && canvas) {
          const { width, height } = screenSize(page.geom, { zoom: 1, rotation: 0 }), scale = THUMB_SIDE / Math.max(width, height)
          canvas.width = Math.round(width * scale)
          canvas.height = Math.round(height * scale)
          const r = page.render(canvas, { scale, x: 0, y: 0 })
          job.cancel = () => { cancelled = true; r.cancel() }
          await r.done
          if (!cancelled && !closed) { finished.add(n); onDone(n, true) }
        }
      } finally {
        page.release()
      }
    } catch (e) {
      if (!closed) { finished.add(n); onDone(n, (e as Error).message) }
    }
    current = null
    void pump()
  }

  const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    for (const e of entries) {
      const n = Number((e.target as HTMLElement).dataset.page)
      const i = stack.indexOf(n)
      if (i >= 0) stack.splice(i, 1)
      if (e.isIntersecting && !finished.has(n) && current?.n !== n) stack.push(n)
      if (!e.isIntersecting && current?.n === n) current.cancel()
    }
    void pump()
  })

  return {
    observe(el: HTMLElement) { cells.set(Number(el.dataset.page), el); observer?.observe(el) },
    unobserve(el: HTMLElement) { observer?.unobserve(el) },
    close() { closed = true; observer?.disconnect(); current?.cancel() },
  }
}
