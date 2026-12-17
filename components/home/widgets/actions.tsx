'use client'
// Office home widget: my open meeting action items (and the team's), with a link to all of them.
import { useQuery } from '@tanstack/react-query'
import { MyActionItems } from '@/components/action-items/my-action-items'
import { meQuery } from '@/components/tech/check-in-card'

export function ActionsWidget() {
  const { data: me } = useQuery(meQuery)
  return <MyActionItems userId={me} withTeam reportBase="/meetings" showEmpty />
}
