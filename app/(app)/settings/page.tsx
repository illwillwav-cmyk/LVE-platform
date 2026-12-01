import { CheckRulesEditor } from '@/components/settings/check-rules'
import { HouseStandardsEditor } from '@/components/settings/house-standards'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { accessRemoved, requireOffice } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { CompanyTab } from './company-tab'
import { JobberTab } from './jobber-tab'
import { LabourClassesTab } from './labour-classes-tab'
import { UsersTab } from './users-tab'
import { VendorsTab } from './vendors-tab'

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const { supabase, userId } = await requireOffice()
  const { data: profiles, error } = await supabase.from('profiles').select('id, full_name, role').order('full_name')
  if (error) throw new Error(error.message)
  // shortcut: one page of 1000 logins, enough for this company; page through listUsers if it ever grows past that
  const { data: auth, error: authError } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (authError) throw new Error(authError.message)
  const removed = new Set(auth.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id))
  const people = profiles.map((p) => ({ ...p, removed: removed.has(p.id) }))
  return (
    <Tabs defaultValue={tab ?? 'users'}>
      {/* Seven tabs: they wrap on a phone rather than push the page wide. */}
      <TabsList className="flex-wrap group-data-horizontal/tabs:h-auto">
        <TabsTrigger value="users">Users</TabsTrigger>
        <TabsTrigger value="company">Company</TabsTrigger>
        <TabsTrigger value="standards">House standards</TabsTrigger>
        <TabsTrigger value="checks">Checks</TabsTrigger>
        <TabsTrigger value="labour-classes">Labour classes</TabsTrigger>
        <TabsTrigger value="vendors">Vendors</TabsTrigger>
        <TabsTrigger value="jobber">Jobber</TabsTrigger>
      </TabsList>
      <TabsContent value="users">
        <UsersTab profiles={people} currentUserId={userId} />
      </TabsContent>
      <TabsContent value="company">
        <CompanyTab />
      </TabsContent>
      <TabsContent value="standards">
        <HouseStandardsEditor office />
      </TabsContent>
      <TabsContent value="checks">
        <CheckRulesEditor />
      </TabsContent>
      <TabsContent value="labour-classes">
        <LabourClassesTab />
      </TabsContent>
      <TabsContent value="vendors">
        <VendorsTab />
      </TabsContent>
      <TabsContent value="jobber">
        <JobberTab />
      </TabsContent>
    </Tabs>
  )
}
