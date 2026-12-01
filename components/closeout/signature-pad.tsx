'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

const HEIGHT = 180

// Where a pointer lands in the drawing's units. The backing canvas keeps its mount size (so a rotation never erases
// the signature) while its shown size changes, so the point is scaled by backing size over shown size, then by the
// device pixel ratio the drawing was scaled by.
export function canvasPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number },
                            canvasWidth: number, canvasHeight: number, dpr: number): readonly [number, number] {
  return [((clientX - rect.left) * canvasWidth) / rect.width / dpr, ((clientY - rect.top) * canvasHeight) / rect.height / dpr]
}

// A box to sign in with a finger, a pen or a mouse. Gives a PNG after each stroke, null once cleared.
// The canvas is sized once on mount; after a rotation it is shown stretched, and canvasPoint keeps strokes under the finger.
export function SignaturePad({ onChange }: { onChange(blob: Blob | null): void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const dpr = useRef(1)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const c = canvas.current!
    dpr.current = window.devicePixelRatio || 1
    c.width = Math.round(c.clientWidth * dpr.current)
    c.height = Math.round(HEIGHT * dpr.current)
    const ctx = c.getContext('2d')!
    ctx.scale(dpr.current, dpr.current)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111'
  }, [])

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget
    const r = c.getBoundingClientRect()
    // the drawing area is inside the 1px border: offset by it and use the content size, as the backing size was taken from
    const box = { left: r.left + c.clientLeft, top: r.top + c.clientTop, width: c.clientWidth, height: c.clientHeight }
    return canvasPoint(e.clientX, e.clientY, box, c.width, c.height, dpr.current)
  }
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    const ctx = e.currentTarget.getContext('2d')!
    const [x, y] = point(e)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 0.01, y)   // a tap leaves a dot
    ctx.stroke()
    setEmpty(false)
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = e.currentTarget.getContext('2d')!
    const [x, y] = point(e)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  const up = () => {
    if (!drawing.current) return
    drawing.current = false
    canvas.current!.toBlob((b) => onChange(b), 'image/png')
  }
  const clear = () => {
    const c = canvas.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setEmpty(true)
    onChange(null)
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative">
        <canvas
          ref={canvas}
          aria-label="Customer signature"
          role="img"
          className="block w-full touch-none rounded-md border border-border bg-white"
          style={{ height: HEIGHT }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        {empty && (
          <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-base text-muted-foreground">
            Sign here
          </span>
        )}
      </div>
      <Button type="button" variant="outline" className="h-11 self-start px-4 text-base" onClick={clear} disabled={empty}>
        Clear signature
      </Button>
    </div>
  )
}
