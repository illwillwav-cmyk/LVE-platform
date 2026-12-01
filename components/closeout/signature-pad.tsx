'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

const HEIGHT = 180

// A box to sign in with a finger, a pen or a mouse. Gives a PNG after each stroke, null once cleared.
// ponytail: the canvas is sized once on mount; a rotation keeps the old size (the drawing stays) instead of redrawing.
export function SignaturePad({ onChange }: { onChange(blob: Blob | null): void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const c = canvas.current!
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(c.clientWidth * dpr)
    c.height = Math.round(HEIGHT * dpr)
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111'
  }, [])

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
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
