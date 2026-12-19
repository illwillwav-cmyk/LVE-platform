'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { emailIsSetUp, emailProposal } from '@/app/(app)/proposal-email-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PHOENIX } from '@/lib/az-clock'
import { proposalSubject } from '@/lib/proposal-email'
import { publishThenEmail } from '@/lib/proposal-email-flow'
import type { SendResult } from '@/lib/proposal-send'
import { createClient } from '@/lib/supabase/client'

export const emailSetUpQuery = { queryKey: ['email-set-up'], queryFn: () => emailIsSetUp(), staleTime: 5 * 60_000 }
export const proposalEmailsKey = (estimateId: string) => ['proposal-emails', estimateId] as const

const when = (at: string) => new Date(at).toLocaleString([], { timeZone: PHOENIX, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// The dialog: To (the customer's email), CC, the message (the company default), Send. The PDF and sign link are added
// by the server. A bid not sent yet passes `publish`: it is locked only when Send email is pressed, so Cancel leaves it open.
export function EmailProposalDialog({ estimate, onClose, publish }: {
  estimate: { id: string; title: string; customer_id: string | null; change_order_job_id: string | null }
  onClose: () => void
  publish?: () => Promise<SendResult>
}) {
  const queryClient = useQueryClient()
  const defaults = useQuery({
    queryKey: ['email-proposal-defaults', estimate.customer_id],
    queryFn: async () => {
      const db = createClient()
      const [c, s] = await Promise.all([
        estimate.customer_id ? db.from('customers').select('email').eq('id', estimate.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        db.from('company_settings').select('proposal_email_message').single(),
      ])
      if (c.error) throw c.error
      if (s.error) throw s.error
      return { to: c.data?.email ?? '', message: s.data.proposal_email_message }
    },
  })
  const [edits, setEdits] = useState<{ to?: string; cc?: string; message?: string }>({})
  const to = edits.to ?? defaults.data?.to ?? ''
  const cc = edits.cc ?? ''
  const message = edits.message ?? defaults.data?.message ?? ''
  // Locked already, but the email failed: a retry only emails.
  const [published, setPublished] = useState(false)
  const send = useMutation({
    // Same queue as the estimate's own edits, so the lock reads the bid only after every pending save lands.
    scope: { id: JSON.stringify(['estimate-edit', estimate.id]) },
    mutationFn: () => publishThenEmail(published ? undefined : publish, { to, cc, message }, () => emailProposal(estimate.id, { to, cc, message })),
    onSuccess: (r) => {
      if (r.published) setPublished(true)
      if (!r.ok) return void toast.error(r.published ? `Locked, but ${r.message.charAt(0).toLowerCase()}${r.message.slice(1)}` : r.message)
      toast.success(`Emailed to ${r.to}`)
      queryClient.invalidateQueries({ queryKey: proposalEmailsKey(estimate.id) })
      onClose()
    },
    onError: () => toast.error('Couldn’t email the proposal'),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Email proposal</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground break-words">{proposalSubject({ title: estimate.title, isChangeOrder: !!estimate.change_order_job_id })}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email-to">To</Label>
          <Input id="email-to" type="email" inputMode="email" className="h-11 text-base sm:h-9 sm:text-sm" value={to}
            onChange={(e) => setEdits((x) => ({ ...x, to: e.target.value }))} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email-cc">CC</Label>
          <Input id="email-cc" inputMode="email" placeholder="Optional, separate with commas" className="h-11 text-base sm:h-9 sm:text-sm" value={cc}
            onChange={(e) => setEdits((x) => ({ ...x, cc: e.target.value }))} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email-message">Message</Label>
          <Textarea id="email-message" rows={5} className="text-base sm:text-sm" value={message}
            onChange={(e) => setEdits((x) => ({ ...x, message: e.target.value }))} />
        </div>
        <p className="text-sm text-muted-foreground">The proposal PDF is attached, with a Review and sign button. Replies come to you.</p>
        {publish && !published && <p className="text-sm">Send email locks this version. Cancel leaves it as it is.</p>}
        <DialogFooter>
          <Button variant="outline" className="h-11 sm:h-9" onClick={onClose}>Cancel</Button>
          <Button className="h-11 sm:h-9" disabled={!to.trim() || send.isPending || defaults.isPending} onClick={() => send.mutate()}>
            {send.isPending ? 'Sending…' : 'Send email'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Under the link: each email sent (who, to, when, or why it failed) and the follow-up switch.
export function ProposalEmailLog({ estimateId, remindersOn }: { estimateId: string; remindersOn: boolean }) {
  const queryClient = useQueryClient()
  const log = useQuery({
    queryKey: proposalEmailsKey(estimateId),
    queryFn: async () => {
      const { data, error } = await createClient().from('proposal_emails')
        .select('id, kind, to_email, cc, sent_at, error, sender:profiles!proposal_emails_sent_by_fkey(full_name)')
        .eq('estimate_id', estimateId).order('sent_at', { ascending: false }).order('id').limit(20)
      if (error) throw error
      return data
    },
  })
  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await createClient().from('estimates').update({ reminders_on: on }).eq('id', estimateId)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['estimate', estimateId] }),
    onError: () => toast.error('Couldn’t change follow-ups'),
  })
  const emails = log.data ?? []
  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
        <input type="checkbox" className="size-4" checked={remindersOn} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
        Email follow-ups on day 3 and day 7
      </label>
      {emails.length > 0 && (
        <ul aria-label="Emails sent" className="flex flex-col gap-1">
          {emails.map((m) => (
            <li key={m.id} className="break-words">
              {m.kind === 'reminder' ? 'Follow-up' : 'Emailed'} to {m.to_email}{m.cc.length ? ` (cc ${m.cc.join(', ')})` : ''} · {when(m.sent_at)}
              {m.kind === 'sent' && m.sender?.full_name ? ` · by ${m.sender.full_name}` : ''}
              {m.error && <span className="text-destructive"> · not sent: {m.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
