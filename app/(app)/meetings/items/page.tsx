import { ActionItemsPage } from '@/components/meetings/action-items-page'
import { StudioPage } from '@/components/ui/studio-page'

export default function OfficeActionItemsPage() {
  return <StudioPage><ActionItemsPage base="/meetings" /></StudioPage>
}
