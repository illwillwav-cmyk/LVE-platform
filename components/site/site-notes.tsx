'use client'

// Crew-safe: drawn on the tech's job page too, so it imports lib/sites and UI pieces only.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { createClient } from '@/lib/supabase/client'
import { addSiteNote, deleteSiteNote, fetchSiteInfo, mergeNotes, noteLabel, SITE_REFUSED, siteInfoKey, updateSiteNote, type JobberNoteRow, type SiteNote } from '@/lib/sites'

// One read for a site's notes and files. A file link works for 10 minutes and this is re-read every 5.
// The office asks for both kinds of file; a tech's screen for crew files only.
export const useSiteInfo = (propertyId: string, canEdit: boolean, customerId: string | null) => useQuery({
  queryKey: siteInfoKey(propertyId),
  queryFn: () => fetchSiteInfo(createClient(), propertyId, canEdit ? ['crew', 'office'] : ['crew'], customerId),
  staleTime: 5 * 60_000, refetchInterval: 5 * 60_000,
})

// A failed save shows this; the text stays in the box for another try.
export const saveProblem = (error: Error) => (error.message === SITE_REFUSED ? SITE_REFUSED : 'Not saved. Check your connection and try again.')

// One add box for everyone. `canEdit` (the office) adds editing in place and Delete; a tech's own notes are text only.
export function SiteNotes({ propertyId, canEdit, customerId }: { propertyId: string; canEdit: boolean; customerId: string | null }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const info = useSiteInfo(propertyId, canEdit, customerId)
  // Made once and replaced only after the note is saved, so Add note after a failure retries the same note.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [body, setBody] = useState('')
  const refresh = () => queryClient.invalidateQueries({ queryKey: siteInfoKey(propertyId) })
  const add = useMutation({
    mutationFn: (v: { id: string; body: string }) => addSiteNote(createClient(), propertyId, v.body, v.id),
    onSuccess: () => { setId(crypto.randomUUID()); setBody(''); void refresh() },
  })
  const edit = useMutation({
    mutationFn: (v: { id: string; body: string }) => updateSiteNote(createClient(), v.id, v.body),
    onError: (error) => void toast.error(`Could not save the note: ${error.message}`),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: (noteId: string) => deleteSiteNote(createClient(), noteId),
    onError: (error) => void toast.error(`Could not delete the note: ${error.message}`),
    onSettled: refresh,
  })

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={(e) => { e.preventDefault(); add.mutate({ id, body }) }}>
        {/* Locked while the note is on its way: the save clears the box, so anything typed meanwhile would be lost. */}
        <fieldset disabled={add.isPending} className="flex min-w-0 flex-col gap-2">
          <label htmlFor={`${uid}note`} className="font-medium">Add a site note</label>
          <Textarea id={`${uid}note`} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
          <p id={`${uid}hint`} className="text-muted-foreground">
            {canEdit ? 'Visible to the crew on any job at this site. Never put prices here.' : 'Everyone on a job at this site sees this, on later jobs too. No prices.'}
          </p>
          <CrewTextWarning text={body} />
          <Button type="submit" className="h-11 self-start px-4 text-base" disabled={add.isPending || !body.trim()}>
            {add.isPending ? 'Adding…' : 'Add note'}
          </Button>
          {add.isError && <p role="alert" className="break-words text-destructive">{saveProblem(add.error)}</p>}
        </fieldset>
      </form>

      {info.data ? (
        info.data.notes.length + info.data.jobberNotes.length === 0 ? <p className="text-muted-foreground">No site notes yet.</p> : (
          <ul className="flex flex-col">
            {mergeNotes(info.data.notes, info.data.jobberNotes).map((m) => m.source === 'jobber' ? <JobberNote key={`j:${m.note.id}`} note={m.note} /> : (
              <Note key={`${m.note.id}:${m.note.body}`} note={m.note} canEdit={canEdit}
                onSave={(text) => text.trim() && text.trim() !== m.note.body && edit.mutate({ id: m.note.id, body: text })}
                onDelete={() => confirm('Delete this site note?') && remove.mutate(m.note.id)} />
            ))}
          </ul>
        )
      ) : info.isError ? <LoadError phone={!canEdit} what="the site notes" onRetry={() => info.refetch()} /> : <p className="text-muted-foreground">Loading…</p>}
    </div>
  )
}

function Note({ note, canEdit, onSave, onDelete }: { note: SiteNote; canEdit: boolean; onSave: (text: string) => void; onDelete: () => void }) {
  const [typed, setTyped] = useState<string>()   // for the price warning while typing; left, the saved text speaks
  return (
    <li id={`note-${note.id}`} className="flex scroll-mt-20 flex-col gap-1 border-b py-2 target:bg-muted">
      <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
        <span className="font-medium text-foreground">{note.author_name}</span>
        <span>{new Date(note.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
        {canEdit && <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Delete note by ${note.author_name}`} onClick={onDelete}>Delete</Button>}
      </p>
      {canEdit
        // Emptied and left: the saved text comes back, so a blank box never reads as deleted (Delete is the button above).
        ? <>
            <Textarea defaultValue={note.body} aria-label={`Note by ${note.author_name}`} onChange={(e) => setTyped(e.target.value)}
              onBlur={(e) => { setTyped(undefined); if (e.target.value.trim()) onSave(e.target.value); else e.target.value = note.body }} />
            <CrewTextWarning text={typed ?? note.body} />
          </>
        : <p className="break-words whitespace-pre-wrap">{note.body}</p>}
    </li>
  )
}

// Read only: it lives in Jobber, so there is no Edit or Delete here.
function JobberNote({ note }: { note: JobberNoteRow }) {
  return (
    <li id={`note-${note.id}`} className="flex scroll-mt-20 flex-col gap-1 border-b py-2 target:bg-muted">
      <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
        <span className="font-medium text-foreground">{note.author_name}</span>
        <span>{new Date(note.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
        <span>{noteLabel(note)}</span>
        {note.jobber_url && <a className="underline" href={note.jobber_url} target="_blank" rel="noreferrer">Open in Jobber</a>}
      </p>
      <p className="break-words whitespace-pre-wrap">{note.body}</p>
    </li>
  )
}
