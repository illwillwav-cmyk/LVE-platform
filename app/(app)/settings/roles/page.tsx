import Link from 'next/link'
import { redirect } from 'next/navigation'
import { NoAccess } from '@/components/settings/no-access'
import { RolesMatrix, type MatrixRole } from '@/components/settings/roles'
import { CARD_ROW, CARD_ROWS, EmptyState, StudioCard } from '@/components/ui/studio-page'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { AUDIT_COLUMNS, auditLine, auditWhen, type AuditRow } from '@/lib/settings-audit'
import { currentViewAs } from '@/lib/view-as'

const ORDER = { office: 0, supervisor: 1, tech: 2 } as const

export default async function RolesSettings({ searchParams }: { searchParams: Promise<{ history?: string }> }) {
  const more = (await searchParams).history === 'all'
  await requireOffice()
  const [session, viewAs] = await Promise.all([getSessionRole(), currentViewAs()])
  if (viewAs) redirect('/settings')   // View as is read only: the matrix is an editor
  if (!session?.perms.has('people.manage')) return <NoAccess what="Roles & permissions" />
  const db = session.supabase
  const [roles, perms, profiles, history] = await Promise.all([
    db.from('roles').select('id, name, base, built_in'),
    db.from('role_permissions').select('role_id, perm'),
    db.from('profiles').select('id, full_name, role_id'),
    db.from('settings_audit').select(AUDIT_COLUMNS).order('created_at', { ascending: false }).limit(more ? 200 : 12),
  ])
  for (const r of [roles, perms, profiles, history]) if (r.error) throw new Error(r.error.message)
  // Built-ins first in app order, then custom roles by name.
  const matrix: MatrixRole[] = (roles.data ?? [])
    .sort((a, b) => Number(b.built_in) - Number(a.built_in) || (a.built_in ? ORDER[a.base] - ORDER[b.base] : a.name.localeCompare(b.name)))
    .map((r) => ({ ...r, people: (profiles.data ?? []).filter((p) => p.role_id === r.id).length,
      perms: (perms.data ?? []).filter((p) => p.role_id === r.id).map((p) => p.perm) }))
  const names = { people: new Map((profiles.data ?? []).map((p) => [p.id, p.full_name])), roles: new Map(matrix.map((r) => [r.id, r.name])) }
  return (
    <>
      <RolesMatrix roles={matrix} />
      <StudioCard title="Recent access changes" actions={!more && (history.data?.length ?? 0) >= 12 && (
        <Link href="/settings/roles?history=all" className="underline max-sm:text-base pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">Show more</Link>)}>
        {history.data?.length ? (
          <ul className={CARD_ROWS}>
            {(history.data as AuditRow[]).map((h) => (
              <li key={h.id} className={`${CARD_ROW} flex-wrap text-sm max-sm:text-base`}>
                <span className="w-32 shrink-0 text-ink-muted tabular-nums">{auditWhen(h.created_at)}</span>
                <span className="min-w-0 flex-1 break-words text-ink">{auditLine(h, names)}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState>No access changes yet.</EmptyState>}
      </StudioCard>
    </>
  )
}
