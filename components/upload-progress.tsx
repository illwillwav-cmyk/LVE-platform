'use client'

// Crew-safe: the "Uploading… 42%" shown beside a file on its way up.
import { useEffect, useRef, useState } from 'react'

export function Uploading({ percent, className = 'text-ink-muted' }: { percent?: number | null; className?: string }) {
  return (
    <span role="progressbar" aria-label="Uploading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} className={className}>
      Uploading…{percent != null && <span className="tabular-nums"> {percent}%</span>}
    </span>
  )
}

// Each picked file's percent; `signal` is aborted when the component goes (a dialog closed mid-upload stops it).
export function useUploadProgress() {
  const [percent, setPercent] = useState(() => new Map<File, number>())
  const stop = useRef<AbortController | null>(null)
  useEffect(() => {
    const c = new AbortController()
    stop.current = c
    return () => c.abort()
  }, [])
  return {
    percent: (file: File) => percent.get(file),
    track: (file: File) => (p: number) => setPercent((m) => (m.get(file) === p ? m : new Map(m).set(file, p))),
    signal: () => stop.current?.signal,
  }
}
