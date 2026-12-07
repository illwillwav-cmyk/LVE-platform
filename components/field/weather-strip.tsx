'use client'

import { useQuery } from '@tanstack/react-query'
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Moon, Sun, TriangleAlert, Wind, type LucideIcon } from 'lucide-react'
import { useViewAs } from '@/components/view-as/context'
import { phoenixClockText, phoenixDay } from '@/lib/az-clock'
import { crewNote, weatherKey, weatherMood, type IconKind, type Weather } from '@/lib/weather'

// Crew-safe: no money import. Today's weather at the top of the tech and field home screens (spec:
// docs/superpowers/specs/2026-12-06-lve-field-weather-design.md). Persisted offline (lib/offline-cache 'weather').
const ICONS: Record<IconKind, LucideIcon> = {
  sun: Sun, moon: Moon, partly: CloudSun, cloud: Cloud, rain: CloudRain, storm: CloudLightning, snow: CloudSnow, haze: CloudFog, wind: Wind,
}

async function fetchWeather(): Promise<Weather> {
  const res = await fetch('/api/weather')
  if (!res.ok) throw new Error('Weather unavailable')
  return res.json()
}

const until = (iso: string) => {
  const d = new Date(iso)
  const day = phoenixDay(d) === phoenixDay(new Date()) ? '' : `${d.toLocaleDateString('en-US', { timeZone: 'America/Phoenix', weekday: 'short' })} `
  return ` until ${day}${phoenixClockText(d)}`
}

export function WeatherStrip() {
  // View as: the route answers for the signed-in office user, not the viewed person, so hide it (like OnSiteBanner).
  const viewAs = useViewAs()
  const q = useQuery({ queryKey: weatherKey, queryFn: fetchWeather, staleTime: 10 * 60_000, refetchInterval: 30 * 60_000, retry: 1, enabled: !viewAs, meta: { quiet: true } })
  const w = q.data
  if (viewAs) return null
  if (!w) {
    return q.isError ? <p className="text-base text-ink-muted">Weather unavailable</p> : null
  }
  const Icon = ICONS[w.icon] ?? Sun
  const old = q.isError || q.fetchStatus === 'paused'
  const mood = weatherMood(w)
  const c = MOOD[mood]
  const note = crewNote(w, until)
  const more = [...w.alerts].sort((a, b) => Number(b.warning) - Number(a.warning)).slice(1)
  const top = w.alerts.length ? [...w.alerts].sort((a, b) => Number(b.warning) - Number(a.warning))[0] : null
  const details = [w.place, w.highF !== null ? `high ${w.highF}°` : '', w.lowF !== null ? `low ${w.lowF}°` : '', `rain ${w.rainPct}%`, `wind ${w.windMph} mph`].filter(Boolean).join(' · ')
  // Studio mockup (lve-look-G-studio .wx): a warm job note, not a widget. Text stays 16 px on phones (responsive rule).
  return (
    <section aria-label="Weather" className={`grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-3.5 ${c.card}`}>
      {w.icon === 'sun' ? (
        <span aria-hidden className="row-span-2 size-11 rounded-full bg-[radial-gradient(circle,#fbbf24_0_40%,rgba(251,191,36,.25)_41%_70%,transparent_71%)]" />
      ) : (
        <span aria-hidden className={`row-span-2 grid size-11 place-items-center rounded-full ${c.disc}`}><Icon className="size-6" /></span>
      )}
      <p className="text-xl font-semibold tracking-[-0.02em]">{w.tempF}° · {w.condition}</p>
      <p className={`min-w-0 break-words text-base sm:text-sm ${c.small}`}>
        {details} · {old ? 'as of' : 'updated'} {phoenixClockText(new Date(w.updatedAt))}
      </p>
      {note ? (
        <div className={`col-span-2 mt-2 text-base leading-snug sm:text-sm ${c.note}`}>
          <p>
            {note.alert ? <TriangleAlert className={`mr-1.5 inline size-4 align-[-2px] ${top?.warning ? 'text-[#b42318]' : ''}`} aria-hidden /> : null}
            <b className={note.alert && top?.warning ? 'text-[#b42318]' : ''}>{note.lead}</b> {note.advice}
          </p>
          {top?.headline ? (
            <details className="mt-1">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2 sm:min-h-8">Full alert</summary>
              <p className="break-words">{top.headline}</p>
            </details>
          ) : null}
          {more.map((a) => <p key={a.event + a.ends} className="mt-1">Also: {a.event}{a.ends ? until(a.ends) : ''}</p>)}
        </div>
      ) : null}
    </section>
  )
}

const MOOD = {
  warm: { card: 'border-[#f6dcae] bg-[linear-gradient(135deg,#fff7e8,#ffeccc)] text-[#3a2304]', disc: 'bg-[#fde7c0] text-[#a15c07]', small: 'text-[#7a4a05]', note: 'text-[#5c3804]' },
  cool: { card: 'border-[#c6d8f2] bg-[linear-gradient(135deg,#f1f6ff,#dfeafb)] text-[#14284f]', disc: 'bg-[#d6e4f8] text-[#1f3b7c]', small: 'text-[#31507f]', note: 'text-[#1f3b7c]' },
  night: { card: 'border-[#cfd5e3] bg-[linear-gradient(135deg,#f1f3f8,#e1e5ef)] text-[#1b2232]', disc: 'bg-[#dde2ee] text-[#2a3142]', small: 'text-[#4b5468]', note: 'text-[#2a3142]' },
} as const
