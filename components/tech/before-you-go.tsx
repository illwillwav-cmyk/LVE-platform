'use client'

// Crew-safe: the address, contact and the site's access notes the tech can already read on the Site tab. No money.
import { useQuery } from '@tanstack/react-query'
import { KeyRound, MessageSquare, Navigation, Phone, Send } from 'lucide-react'
import { useState } from 'react'
import { useSiteInfo } from '@/components/site/site-notes'
import { TechCard } from '@/components/tech/ui/card'
import { Button } from '@/components/ui/button'
import { profilesQuery } from '@/lib/job-common'
import { mergeNotes } from '@/lib/sites'
import { deviceIsIOS, directionsUrl, isAccessNote, ON_MY_WAY_MINUTES, onMyWayText, smsUrl } from '@/lib/tech-day'
import { phoneFrom } from '@/lib/today'

export function DirectionsButton({ address, className }: { address: string; className?: string }) {
  return (
    <Button variant="outline" className={`h-11 gap-1.5 px-3 text-base ${className ?? ''}`}
      render={<a href={directionsUrl(address, deviceIsIOS())} target="_blank" rel="noreferrer" />}>
      <Navigation className="size-4" aria-hidden />
      Directions
    </Button>
  )
}

// Site notes come from the same read (and the same row-level security) as the Site tab's notes.
function AccessNotes({ propertyId, customerId, onAllNotes }: { propertyId: string; customerId: string | null; onAllNotes: () => void }) {
  const info = useSiteInfo(propertyId, false, customerId)
  const notes = info.data ? mergeNotes(info.data.notes, info.data.jobberNotes).filter((m) => isAccessNote(m.note.body ?? '')) : []
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="flex items-center gap-1.5 font-semibold"><KeyRound className="size-4" aria-hidden />Getting in</h3>
      {!info.data ? (
        <p className="text-muted-foreground">{info.isError ? 'Could not load the site notes.' : 'Loading…'}</p>
      ) : notes.length === 0 ? (
        <p className="text-muted-foreground">No door codes or access notes for this site.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label="Access notes">
          {notes.slice(0, 4).map((m) => (
            <li key={`${m.source}:${m.note.id}`} className="break-words whitespace-pre-wrap rounded-md bg-muted/60 px-3 py-2">{m.note.body}</li>
          ))}
        </ul>
      )}
      <Button variant="ghost" className="h-11 self-start px-2 text-base" onClick={onAllNotes}>See all site notes</Button>
    </div>
  )
}

export function BeforeYouGo({
  job, userId, onSite, onAllNotes,
}: {
  job: { site_address: string; site_contact: string; property_id: string | null; customer_id: string | null }
  userId: string | undefined
  onSite: boolean
  onAllNotes: () => void
}) {
  const ios = deviceIsIOS()
  const [minutes, setMinutes] = useState<number>(30)
  const { data: profiles } = useQuery(profilesQuery)   // a tech reads only their own row
  const phone = job.site_contact ? phoneFrom(job.site_contact) : null
  const name = profiles?.find((p) => p.id === userId)?.full_name

  return (
    <TechCard role="region" className="flex flex-col gap-3" aria-label="Before you go in">
      <h2 className="text-lg font-semibold">Before you go in</h2>

      {job.site_address ? (
        <div className="flex flex-col gap-2">
          <p className="break-words">{job.site_address}</p>
          <DirectionsButton address={job.site_address} className="w-full" />
        </div>
      ) : null}

      {job.site_contact ? (
        <div className="flex flex-col gap-2">
          <p className="break-words"><span className="text-muted-foreground">Site contact: </span>{job.site_contact}</p>
          {phone ? (
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" render={<a href={`tel:${phone}`} />}>
                <Phone className="size-4" aria-hidden />Call
              </Button>
              <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" render={<a href={smsUrl(phone, undefined, ios)} />}>
                <MessageSquare className="size-4" aria-hidden />Text
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {phone && !onSite ? (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 font-semibold">On my way</legend>
          <div className="grid grid-cols-4 gap-2">
            {ON_MY_WAY_MINUTES.map((m) => (
              <Button key={m} type="button" variant={minutes === m ? 'default' : 'outline'} aria-pressed={minutes === m}
                className="h-11 px-0 text-base" onClick={() => setMinutes(m)}>
                {m} min
              </Button>
            ))}
          </div>
          {/* Opens the phone's Messages app with the text filled in; the tech presses Send there. */}
          <Button className="h-11 w-full gap-1.5 text-base" render={<a href={smsUrl(phone, onMyWayText(name, minutes), ios)} />}>
            <Send className="size-4" aria-hidden />Text the site I&apos;m on my way
          </Button>
        </fieldset>
      ) : null}

      {job.property_id ? <AccessNotes propertyId={job.property_id} customerId={job.customer_id} onAllNotes={onAllNotes} /> : null}
    </TechCard>
  )
}
