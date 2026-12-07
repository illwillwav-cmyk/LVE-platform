'use client'

// Settings → Vault: who can reveal, the activity log (every reveal, copy and change), and for a person leaving the
// logins they revealed in the last 90 days with Mark changed. Reads through vault_events / vault_revealed_by
// (office-only definer functions that return no secret).
import { cn } from 'cn'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ROW_EDGE } from '@/components/ui/status-chip'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { vaultPost } from '@/components/vault/site-logins'
import { createClient } from '@/lib/supabase/client'
import { ACTION_LABELS } from '@/lib/vault'

const select = 'h-11 rounded-lg border border-line bg-surface px-2 text-base'
const PAGE = 100
const when = (at: string) => new Date(at).toLocaleString('en-US', { timeZone: 'America/Phoenix', dateStyle: 'medium', timeStyle: 'short' })

export function VaultTab({ people }: { people: { id: string; full_name: string; removed: boolean }[] }) {
  const queryClient = useQueryClient()
  const [person, setPerson] = useState('')
  const [who, setWho] = useState('')
  const [what, setWhat] = useState('')
  const scope = useQuery({
    queryKey: ['vault-scope'],
    queryFn: async () => {
      const { data, error } = await createClient().from('company_settings').select('vault_reveal_scope, vault_allow_password').single()
      if (error) throw error
      return data
    },
  })
  const events = useInfiniteQuery({
    queryKey: ['vault-events', who, what],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await createClient().rpc('vault_events', {
        p_limit: PAGE, ...(who && { p_user: who }), ...(what && { p_action: what }), ...(pageParam !== null && { p_before_id: pageParam }),
      })
      if (error) throw error
      return data
    },
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
  })
  const rows = events.data?.pages.flat()
  const revealed = useQuery({
    queryKey: ['vault-revealed-by', person], enabled: !!person,
    queryFn: async () => {
      const { data, error } = await createClient().rpc('vault_revealed_by', { p_user: person })
      if (error) throw error
      return data
    },
  })

  async function setScope(patch: { vault_reveal_scope?: string; vault_allow_password?: boolean }) {
    const { error } = await createClient().from('company_settings').update(patch).eq('id', true)
    if (error) return toast.error('Not saved. Try again.')
    toast.success('Saved')
    void queryClient.invalidateQueries({ queryKey: ['vault-scope'] })
  }

  async function markChanged(credentialId: string) {
    const r = await vaultPost('/api/vault/office', { action: 'mark_changed', credentialId, userId: person })
    if (!r.ok) return toast.error(r.message ?? 'Not saved. Try again.')
    toast.success('Marked changed')
    void queryClient.invalidateQueries({ queryKey: ['vault-revealed-by', person] })
    void queryClient.invalidateQueries({ queryKey: ['vault-events'] })
  }

  return (
    <div className="flex max-w-4xl min-w-0 flex-col gap-4 max-sm:text-base">
      <StudioCard title="Access">
      <div className={`${CARD_BODY} flex flex-col gap-2`}>
        <label htmlFor="vault-scope" className="font-semibold">Who can reveal logins</label>
        <select id="vault-scope" className={`${select} max-w-md`} value={scope.data?.vault_reveal_scope ?? 'everyone'} disabled={!scope.data}
          onChange={(e) => void setScope({ vault_reveal_scope: e.target.value })}>
          <option value="everyone">Everyone in LVE</option>
          <option value="site_crew">Office, plus techs and supervisors on an active job at that site</option>
        </select>
        <p className="text-ink-muted">
          Supervisors count as on every active job they can see. Every reveal and copy is logged below. Removing someone&apos;s access stops their reveals at once.
        </p>
        <label className="flex min-h-11 max-w-xl items-center gap-3">
          <input type="checkbox" className="size-5 shrink-0" checked={scope.data?.vault_allow_password ?? false} disabled={!scope.data}
            onChange={(e) => void setScope({ vault_allow_password: e.target.checked })} />
          <span>Allow LVE password instead of Face ID / fingerprint</span>
        </label>
        <p className="text-ink-muted">
          Off: someone who has set up Face ID or a fingerprint must use it. People with no device set up can always use their password. Password unlocks are marked in the activity below.
        </p>
      </div>
      </StudioCard>

      <StudioCard title="Someone leaving">
      <div className={`${CARD_BODY} flex flex-col gap-2`}>
        <label htmlFor="vault-person" className="text-ink-muted">Logins this person revealed in the last 90 days</label>
        <select id="vault-person" className={`${select} max-w-md`} value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Pick a person</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.removed ? ' (access removed)' : ''}</option>)}
        </select>
        {person && (revealed.isError ? <p className="text-ink-muted">Could not load. Try again.</p>
          : !revealed.data ? <p className="text-ink-muted">Loading…</p>
            : revealed.data.length === 0 ? <p className="text-ink-muted">They revealed no logins in the last 90 days.</p>
              : (
                <ul aria-label="Logins they revealed" className="-mx-4 flex flex-col divide-y divide-line2 border-y border-line2">
                  {revealed.data.map((r) => (
                    <li key={r.credential_id} className={cn(ROW_EDGE.prog, 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-4 pl-[18px]')}>
                      <span className="min-w-0 font-medium break-words">{r.login_name}</span>
                      <span className="min-w-0 break-words text-ink-muted">{r.site} · last revealed {when(r.last_revealed)}</span>
                      {r.deleted && <span className="text-ink-muted">(deleted in LVE; the device may still use it)</span>}
                      {r.changed_since ? <span className="ml-auto">Changed since</span> : (
                        <Button variant="outline" className="ml-auto h-11 text-base" onClick={() => void markChanged(r.credential_id)}>Mark changed</Button>
                      )}
                    </li>
                  ))}
                </ul>
              ))}
      </div>
      </StudioCard>

      <StudioCard title="Vault activity">
      <div className={`${CARD_BODY} flex min-w-0 flex-col gap-2`}>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Person" className={select} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <select aria-label="What" className={select} value={what} onChange={(e) => setWhat(e.target.value)}>
            <option value="">Everything</option>
            {Object.entries(ACTION_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        {events.isError ? <p className="text-ink-muted">Could not load the activity. Try again.</p>
          : !rows ? <p className="text-ink-muted">Loading…</p>
            : rows.length === 0 ? <p className="text-ink-muted">Nothing yet.</p>
              : (
                <>
                  <ul aria-label="Vault activity" className="flex flex-col divide-y divide-line2">
                    {rows.map((e) => {
                      // Unlocking with the password instead of Face ID / fingerprint stands out: it's the weaker check.
                      const byPassword = e.method === 'password' && ['password_check', 'password_attempt', 'password_failed'].includes(e.action)
                      return (
                        <li key={e.id} className={`flex min-w-0 flex-col gap-0.5 py-2 ${byPassword ? 'rounded-md border-l-4 border-amber-500 bg-amber-500/10 pl-2' : ''}`}>
                          <span className="break-words">
                            <strong>{e.user_name || 'Someone'}</strong> · {ACTION_LABELS[e.action] ?? e.action}
                            {byPassword && <strong> (password, not Face ID / fingerprint)</strong>}
                            {e.login_name && <> · {e.login_name}</>}
                            {e.about_name && <> · for {e.about_name}</>}
                          </span>
                          <span className="break-words text-ink-muted">
                            {when(e.at)}{e.site && ` · ${e.site}`}{e.device_name && ` · ${e.device_name}`}
                            {e.method === 'password' && !byPassword && ' · after a password unlock'}{e.ip && ` · ${e.ip}`}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  {events.hasNextPage && (
                    <Button variant="outline" className="h-11 self-start text-base" disabled={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>
                      {events.isFetchingNextPage ? 'Loading…' : 'Show older activity'}
                    </Button>
                  )}
                </>
              )}
      </div>
      </StudioCard>
    </div>
  )
}
