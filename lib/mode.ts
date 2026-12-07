import type { Role } from '@/lib/auth'

export type Mode = 'field' | 'office'

/** Only office users may set or honour this cookie; landingFor and the layouts ignore it for everyone else. */
export const MODE_COOKIE = 'lve_mode'

export function readMode(jar: { get(name: string): { value: string } | undefined }): Mode {
  return jar.get(MODE_COOKIE)?.value === 'field' ? 'field' : 'office'
}

/** Which jobs the field screens load: office in field mode (not viewing as anyone) sees all active jobs. */
export function fieldScope(role: Role | null, viewAs: string | null): 'all' | 'mine' {
  return role === 'office' && !viewAs ? 'all' : 'mine'
}
