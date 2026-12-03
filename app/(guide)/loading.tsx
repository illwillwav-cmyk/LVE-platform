import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'

// Shown the moment a link is clicked, while the next screen comes from the server (and lets Next prefetch it).
export default function Loading() {
  return <PlaceholderRows count={6} />
}
