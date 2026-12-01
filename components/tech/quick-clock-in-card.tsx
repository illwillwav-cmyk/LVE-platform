'use client'

// Crew-safe: lets any tech type an open (active) job number (e.g. 1001 or J-1001-2)
// and clock in immediately with best-effort GPS capture.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MapPin, Play } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'
import { mySchedulesKey } from '@/lib/schedule'
import { myJobsKey } from '@/lib/tech'
import { captureLocation, checkInByJobNumber, myOpenEntryKey, TIME_MUTATION, type TimeEntry } from '@/lib/time'

export function QuickClockInCard({ userId, openEntry }: { userId: string; openEntry: TimeEntry | null }) {
  const queryClient = useQueryClient()
  const [jobInput, setJobInput] = useState('')
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)

  const clockIn = useMutation({
    ...TIME_MUTATION,
    mutationFn: async () => {
      const id = attemptId ?? crypto.randomUUID()
      setAttemptId(id)
      const geo = await captureLocation()
      return checkInByJobNumber(createClient(), userId, { id, input: jobInput, geo })
    },
    onSuccess: (entry) => {
      setAttemptId(null)
      setErrorText(null)
      setJobInput('')
      queryClient.setQueryData(myOpenEntryKey, entry)
      queryClient.invalidateQueries({ queryKey: myJobsKey })
      void queryClient.invalidateQueries({ queryKey: mySchedulesKey })
      toast.success(
        entry.checkin_location_status === 'ok'
          ? 'Clocked in (GPS captured)'
          : 'Clocked in (GPS unavailable)',
      )
    },
    onError: (e: Error) => {
      setErrorText(e.message)
      toast.error(e.message)
    },
  })

  if (openEntry) return null

  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3" aria-label="Clock in by job number">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Clock in by Job #</h2>
        <span className="inline-flex items-center gap-1 text-base text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" />
          GPS logged
        </span>
      </div>
      <p className="text-base text-muted-foreground">
        Type any active job number (e.g. <span className="font-mono">1001</span> or <span className="font-mono">J-1001-2</span>) to clock in.
      </p>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Job number"
          className="h-11 flex-1 bg-background font-mono text-base"
          value={jobInput}
          onChange={(e) => {
            setJobInput(e.target.value)
            setAttemptId(null)
            setErrorText(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && jobInput.trim() && clockIn.mutate()}
          placeholder="J-1001"
        />
        <Button
          type="button"
          className="h-11 shrink-0 px-4 text-base"
          disabled={!jobInput.trim() || clockIn.isPending}
          onClick={() => clockIn.mutate()}
        >
          <Play className="mr-1.5 h-4 w-4" />
          {clockIn.isPending ? 'Clocking in…' : 'Clock in'}
        </Button>
      </div>
      {errorText && <p role="alert" className="text-base text-destructive">{errorText}</p>}
    </section>
  )
}
