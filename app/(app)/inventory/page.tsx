import { InventoryBoard } from '@/components/inventory/inventory-board'
import { StudioPage } from '@/components/ui/studio-page'

export default function OfficeInventoryPage() {
  return (
    <StudioPage>
      <InventoryBoard canManage />
    </StudioPage>
  )
}
