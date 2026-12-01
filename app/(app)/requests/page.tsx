import { redirect } from 'next/navigation'

// Material requests are listed with the roadblocks now; old links land there.
export default function RequestsPage() {
  redirect('/roadblocks?kind=material')
}
