import { RequestsPage } from '@/components/requests/requests-page'

// Customer requests (leads). Material requests from the field are under From the field (/roadblocks?kind=material).
export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams
  return <RequestsPage openId={open} />
}
