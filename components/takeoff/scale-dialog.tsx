'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Pt } from '@/lib/takeoff/geometry'
import { parseFeet, scaleFromCalibration, STANDARD_SCALES, standardScaleFtPerPt } from '@/lib/takeoff/scale'

// The toolbar's label for a sheet's scale: a standard entry when it matches exactly, else "1 in = N ft"; null = no scale.
export function scaleLabel(ftPerPt: number | null, userUnit: number): string | null {
  if (ftPerPt == null) return null
  const std = STANDARD_SCALES.find((s) => standardScaleFtPerPt(s.ftPerInch, userUnit) === ftPerPt)
  return std ? std.label : `1 in = ${((ftPerPt * 72) / userUnit).toFixed(2)} ft`
}

// Set one sheet's scale: a standard scale, or two picked points and the distance between them.
export function ScaleDialog(props: {
  open: boolean; sheetName: string; ftPerPt: number | null; userUnit: number; runsOnSheet: number
  picked: [Pt, Pt] | null; onPickPoints: () => void; onSave: (ftPerPt: number) => void; onClose: () => void
}) {
  const { picked, userUnit } = props
  const [standard, setStandard] = useState('')
  const [distance, setDistance] = useState('')
  const [error, setError] = useState<string | null>(null)

  function save() {
    let ftPerPt: number | null
    if (picked) {
      const feet = parseFeet(distance)
      ftPerPt = feet == null ? null : scaleFromCalibration(picked[0], picked[1], feet)
      if (ftPerPt == null) return setError(feet == null ? 'Enter feet, or feet and inches like 12\' 6"' : 'Pick two points further apart.')
    } else {
      const s = STANDARD_SCALES.find((x) => x.label === standard)
      if (!s) return setError('Choose a scale.')
      ftPerPt = standardScaleFtPerPt(s.ftPerInch, userUnit)
    }
    const n = props.runsOnSheet
    if (n > 0 && !confirm(`${n} cable run${n === 1 ? '' : 's'} on this sheet will be re-measured.`)) return
    props.onSave(ftPerPt)
  }

  return (
    <Dialog open={props.open} onOpenChange={(o) => { if (!o) { setError(null); setDistance(''); props.onClose() } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Scale of {props.sheetName}</DialogTitle>
          <p className="text-sm text-muted-foreground">Now: {scaleLabel(props.ftPerPt, userUnit) ?? 'No scale'}</p>
        </DialogHeader>
        {picked ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="scale-distance">Distance</Label>
            <Input id="scale-distance" autoFocus placeholder={'e.g. 100\' or 12\' 6"'} value={distance}
              onChange={(e) => { setDistance(e.target.value); setError(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
            <p className="text-xs text-muted-foreground">The real distance between the two points you picked.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="scale-standard">Standard scale</Label>
              <select id="scale-standard" value={standard} onChange={(e) => { setStandard(e.target.value); setError(null) }}
                className="h-9 rounded-md border border-input bg-transparent px-2 text-sm">
                <option value="">Choose a scale</option>
                {STANDARD_SCALES.map((s) => <option key={s.label} value={s.label}>{s.label}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">Right only if the PDF is at full paper size.</p>
            </div>
            <div className="flex flex-col gap-1 border-t pt-3">
              <Button variant="outline" onClick={props.onPickPoints}>Pick two points</Button>
              <p className="text-xs text-muted-foreground">Click two points on the sheet a known distance apart, then type that distance.</p>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button onClick={save}>Save scale</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
