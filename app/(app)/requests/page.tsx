import { RequestsPage } from '@/components/requests/requests-page'
import { StudioPage } from '@/components/ui/studio-page'

// Customer requests (leads). Material requests from the field are under From the field (/roadblocks?kind=material).
export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams
  return (
    <StudioPage>
      <RequestsPage openId={open} />
    </StudioPage>
  )
}
