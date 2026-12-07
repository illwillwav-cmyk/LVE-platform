import { PermGate } from '@/components/perm-gate'

export default function Layout({ children }: { children: React.ReactNode }) {
  return <PermGate href="/costs" title="Job costs">{children}</PermGate>
}
