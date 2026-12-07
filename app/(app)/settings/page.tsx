import { CheckRulesEditor } from '@/components/settings/check-rules'
import { HouseStandardsEditor } from '@/components/settings/house-standards'
import { CARD_BODY, PageHead, StudioCard, StudioPage } from '@/components/ui/studio-page'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { accessRemoved, requireOffice } from '@/lib/auth'
import { emailConfigured } from '@/lib/email-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CompanyTab } from './company-tab'
import { JobberTab } from './jobber-tab'
import { LabourClassesTab } from './labour-classes-tab'
import { RfiTemplatesTab } from './rfi-templates-tab'
import { UsersTab } from './users-tab'
import { VaultTab } from './vault-tab'
import { VendorsTab } from './vendors-tab'

// A rail row at lg: 34 px, left-aligned (the trays' own active style draws the white row with the card shadow).
const RAIL = 'max-sm:text-base lg:h-[34px] lg:flex-none lg:justify-start lg:px-3'

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const { supabase, userId } = await requireOffice()
  const { data: profiles, error } = await supabase.from('profiles').select('id, full_name, role').order('full_name')
  if (error) throw new Error(error.message)
  // shortcut: one page of 1000 logins, enough for this company; page through listUsers if it ever grows past that
  const { data: auth, error: authError } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (authError) throw new Error(authError.message)
  const removed = new Set(auth.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id))
  // Face ID / fingerprint devices per person (the vault's passkeys; no client can read that table)
  const { data: keys, error: keysError } = await createAdminClient().from('webauthn_credentials').select('user_id')
  if (keysError) throw new Error(keysError.message)
  const devices = (id: string) => keys.filter((k) => k.user_id === id).length
  const people = profiles.map((p) => ({ ...p, removed: removed.has(p.id), devices: devices(p.id) }))
  return (
    <StudioPage>
      <PageHead eyebrow="Company, people and rules" title="Settings" />
      {/* At lg the tabs are a rail card on the left (like the sidebar's on row); below it, one tray that scrolls in itself. */}
      <Tabs defaultValue={tab ?? 'users'} className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start lg:gap-4">
        <div className="min-w-0 overflow-x-auto lg:sticky lg:top-4 lg:overflow-visible">
          <TabsList className="h-auto! max-lg:w-max lg:w-full lg:flex-col lg:items-stretch lg:p-1.5!">
            <TabsTrigger value="users" className={RAIL}>Users</TabsTrigger>
            <TabsTrigger value="company" className={RAIL}>Company</TabsTrigger>
            <TabsTrigger value="standards" className={RAIL}>House standards</TabsTrigger>
            <TabsTrigger value="checks" className={RAIL}>Checks</TabsTrigger>
            <TabsTrigger value="labour-classes" className={RAIL}>Labor classes</TabsTrigger>
            <TabsTrigger value="vendors" className={RAIL}>Vendors</TabsTrigger>
            <TabsTrigger value="rfi-templates" className={RAIL}>RFI templates</TabsTrigger>
            <TabsTrigger value="jobber" className={RAIL}>Jobber</TabsTrigger>
            <TabsTrigger value="vault" className={RAIL}>Vault</TabsTrigger>
          </TabsList>
        </div>
        <div className="min-w-0">
          <TabsContent value="users">
            <UsersTab profiles={people} currentUserId={userId} />
          </TabsContent>
          <TabsContent value="company">
            <CompanyTab emailReady={emailConfigured()} />
          </TabsContent>
          <TabsContent value="standards">
            <HouseStandardsEditor office />
          </TabsContent>
          <TabsContent value="checks">
            <CheckRulesEditor />
          </TabsContent>
          <TabsContent value="labour-classes">
            <StudioCard title="Labor classes" className="max-w-xl"><div className={CARD_BODY}><LabourClassesTab /></div></StudioCard>
          </TabsContent>
          <TabsContent value="vendors">
            <VendorsTab />
          </TabsContent>
          <TabsContent value="rfi-templates">
            <StudioCard title="RFI templates" className="max-w-3xl"><RfiTemplatesTab /></StudioCard>
          </TabsContent>
          <TabsContent value="jobber">
            <JobberTab />
          </TabsContent>
          <TabsContent value="vault">
            <VaultTab people={people} />
          </TabsContent>
        </div>
      </Tabs>
    </StudioPage>
  )
}
