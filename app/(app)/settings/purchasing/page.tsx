import { ViewOnly } from '@/components/settings/view-only'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { VendorsTab } from '../vendors-tab'

export default async function PurchasingSettings() {
  await requireOffice()
  return <ViewOnly can={!!(await getSessionRole())?.perms.has('purchasing.po')}><VendorsTab /></ViewOnly>
}
