import { StudioPage } from '@/components/ui/studio-page'
import { JobWalkList } from '@/components/walk/job-walk-list'

export default function OfficeJobWalksPage() {
  return (
    <StudioPage>
      <JobWalkList basePath="/walks" />
    </StudioPage>
  )
}
