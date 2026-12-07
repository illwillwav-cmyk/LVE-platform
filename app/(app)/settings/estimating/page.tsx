import { CheckRulesEditor } from '@/components/settings/check-rules'
import { HouseStandardsEditor } from '@/components/settings/house-standards'
import { ViewOnly } from '@/components/settings/view-only'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { CompanyTab } from '../company-tab'
import { LabourClassesTab } from '../labour-classes-tab'

// Defaults, labor classes, house standards, checks and proposal text. House standards and checks keep their own
// office-and-supervisor gate (the database's), so they sit outside the settings.edit view-only wrapper.
export default async function EstimatingSettings() {
  await requireOffice()
  const perms = (await getSessionRole())?.perms
  return (
    <>
      <ViewOnly can={!!perms?.has('settings.edit')}>
        <CompanyTab section="estimating" />
        {perms?.has('money.labor') && (
          <StudioCard title="Labor classes" className="max-w-xl"><div className={`${CARD_BODY} max-sm:[&_.ag-root-wrapper]:!text-base max-sm:[&_.ag-cell]:!text-base max-sm:[&_.ag-header-cell-text]:!text-base`}><LabourClassesTab /></div></StudioCard>
        )}
      </ViewOnly>
      <HouseStandardsEditor office />
      <CheckRulesEditor />
    </>
  )
}
