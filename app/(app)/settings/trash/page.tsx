import { requireOffice } from '@/lib/auth'
import { TrashList } from '@/components/trash/trash-list'

export default async function TrashSettings() {
  await requireOffice()
  return <TrashList />
}
