'use client'

// Loaded only by the Sites page's Map tab (next/dynamic, no server rendering), so Leaflet and its CSS stay off every other page.
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { siteAddressLine, siteTitle, type SiteSummary } from '@/lib/site-list'

const PHOENIX: L.LatLngTuple = [33.45, -112.07]

// One pin per site with a check-in position; the browser fetches OpenStreetMap tiles for the area shown, no addresses leave LVE.
// One map for the page's life; when the list changes only the pins are redrawn, so the user's pan and zoom stay.
export default function SitesMap({ sites }: { sites: SiteSummary[] }) {
  const router = useRouter()
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<{ map: L.Map; pins: L.LayerGroup; fitted: boolean } | null>(null)
  useEffect(() => {
    const m = L.map(el.current!)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    map.current = { map: m, pins: L.layerGroup().addTo(m), fitted: false }
    return () => { m.remove(); map.current = null }
  }, [])
  useEffect(() => {
    const cur = map.current!
    cur.pins.clearLayers()
    const points: L.LatLngTuple[] = []
    for (const s of sites) {
      if (s.pin_lat === null || s.pin_lng === null) continue
      const at: L.LatLngTuple = [s.pin_lat, s.pin_lng]
      points.push(at)
      // Built as elements, not an HTML string, so a site name is only ever text.
      const popup = document.createElement('div')
      const href = `/sites/${s.id}`
      const link = Object.assign(document.createElement('a'), { href, textContent: siteTitle(s) })
      link.className = 'font-medium underline'
      // Through the Next router, so the app (and its loaded data) stays; a modified click still opens a new tab.
      link.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        router.push(href)
      })
      const line = Object.assign(document.createElement('div'), { textContent: [s.customer_name, siteAddressLine(s)].filter(Boolean).join(' · ') })
      popup.append(link, line)
      L.circleMarker(at, { radius: 9, weight: 2, color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: 0.8, className: 'site-pin' })
        .bindPopup(popup)
        .bindTooltip(siteTitle(s))
        .addTo(cur.pins)
    }
    // Framed once, on the first list; later changes (a filter, a refetch) leave the view where the user put it.
    if (!cur.fitted) {
      if (points.length) cur.map.fitBounds(points, { padding: [32, 32], maxZoom: 16 })
      else cur.map.setView(PHOENIX, 10)
      cur.fitted = true
    }
  }, [sites, router])
  return <div ref={el} role="region" aria-label="Sites map" className="z-0 h-[65dvh] min-h-80 w-full rounded-md border" />
}
