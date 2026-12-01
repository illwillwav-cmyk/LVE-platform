'use client'

// Crew-safe: Scan serial / Scan MAC. The phone's back camera reads a barcode or QR code into the field.
// The browser's own BarcodeDetector where there is one (Chrome on Android), else the barcode-detector polyfill
// (ZXing), which is what makes Scan work on an iPhone. The polyfill loads on the first Scan press, never at page load.
import { ScanLine } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MobilePermissionsCard } from '@/components/mobile/pwa-setup'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { parseScan } from '@/lib/scan'

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorClass = new (options: { formats: string[] }) => Detector
const FORMATS = ['qr_code', 'code_128', 'code_39', 'data_matrix', 'ean_13', 'upc_a']

let detector: Promise<Detector> | null = null
const loadDetector = async (): Promise<Detector> => {
  const native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector
  if (native) {
    try { return new native({ formats: FORMATS }) } catch { /* a format it lacks: fall back to the polyfill */ }
  }
  const { BarcodeDetector, setZXingModuleOverrides, ZXING_WASM_VERSION } = await import('barcode-detector/ponyfill')
  // ZXing's .wasm from our own origin (public/, copied from zxing-wasm; lib/scan.test.ts checks the copy), never a CDN
  setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? `/zxing_reader-${ZXING_WASM_VERSION}.wasm` : prefix + path) })
  return new BarcodeDetector({ formats: FORMATS as never })
}

// The only place that touches BarcodeDetector.
export async function detectCodes(video: HTMLVideoElement): Promise<string[]> {
  detector ??= loadDetector().catch((e) => { detector = null; throw e })
  const found = await (await detector).detect(video)
  return found.map((c) => c.rawValue)
}

export function canScan(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}
const noSubscribe = () => () => {}

export function ScanButton({ label, pick, onValue }: { label: string; pick: 'serial' | 'mac'; onValue: (value: string) => void }) {
  const can = useSyncExternalStore(noSubscribe, canScan, () => false)
  const [open, setOpen] = useState(false)
  if (!can) return null
  return (
    <>
      <Button type="button" variant="outline" className="h-11 shrink-0 gap-1.5 px-3 text-base" onClick={() => setOpen(true)}>
        <ScanLine className="size-4" aria-hidden />
        {label}
      </Button>
      {open ? <Scanner title={label} pick={pick} onClose={() => setOpen(false)} onValue={(v) => { onValue(v); setOpen(false) }} /> : null}
    </>
  )
}

function Scanner({ title, pick, onClose, onValue }: { title: string; pick: 'serial' | 'mac'; onClose: () => void; onValue: (v: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<'blocked' | 'unavailable' | null>(null)
  const done = useRef(onValue)
  useEffect(() => { done.current = onValue })

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let stopped = false
    let busy = false
    const stop = () => {
      stopped = true
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      } catch {
        if (!stopped) setProblem('blocked')
        return
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return }
      const v = video.current!
      v.srcObject = stream
      await v.play().catch(() => {})
      timer = setInterval(async () => {
        if (busy || stopped || v.readyState < 2) return
        busy = true
        try {
          for (const raw of await detectCodes(v)) {
            const value = parseScan(raw)[pick]
            if (value && !stopped) { stop(); done.current(value); return }
          }
        } catch {
          if (!stopped) { stop(); setProblem('unavailable') }
        } finally {
          busy = false
        }
      }, 250)
    })()
    return stop   // Close, Back and a found code all stop every track
  }, [pick])

  return (
    <TechSheet open onOpenChange={(o) => { if (!o) onClose() }} title={title} subtitle="Point the back camera at the label">
      <div className="flex flex-col gap-3 text-base">
        {problem === 'blocked' ? (
          <>
            <p className="text-destructive">Camera is blocked. Type the number instead.</p>
            <MobilePermissionsCard compact />
          </>
        ) : problem === 'unavailable' ? (
          <p className="text-destructive">Scanning isn&apos;t available. Type the number instead.</p>
        ) : (
          <video ref={video} playsInline muted className="aspect-[3/4] w-full rounded-lg bg-black object-cover" />
        )}
        <Button type="button" variant="outline" className="h-11 text-base" onClick={onClose}>Close the camera</Button>
      </div>
    </TechSheet>
  )
}
