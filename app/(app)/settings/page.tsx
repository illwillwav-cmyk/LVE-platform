import { redirect } from 'next/navigation'
import { SettingsIndex } from '@/components/settings/shell'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { sectionForTab } from '@/lib/settings-nav'
import { currentViewAs } from '@/lib/view-as'

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const to = sectionForTab(tab)
  if (to) redirect(to)   // bookmarks and old links: /settings?tab=<x>
  await requireOffice()
  const [session, viewAs] = await Promise.all([getSessionRole(), currentViewAs()])
  return <SettingsIndex canManage={!!session?.perms.has('people.manage') && !viewAs} />
}
