import { MeetingsPage } from '@/components/meetings/meetings-page'
import { StudioPage } from '@/components/ui/studio-page'

export default function OfficeMeetingsPage() {
  return <StudioPage><MeetingsPage base="/meetings" /></StudioPage>
}
