// Crew-safe (the tech and field bars use it): no imports. Decides the phone tab bar, the red + and the More menu.
export type PhoneApp = 'field' | 'tech'
export type PhoneTab = { id: 'today' | 'jobs' | 'plans' | 'inbox'; label: string; href?: string; active: boolean }
export type QuickAction = { id: 'problem' | 'material' | 'pin'; label: string; href: string }
export type MoreLink = { href: string; label: string; badge?: 'problems' | 'review' }

const HOME = { field: '/field', tech: '/my' } as const
// The tech has no job index; their visits by day each link to the job.
const JOBS = { field: '/field/jobs', tech: '/my/schedule' } as const

export function jobIdFrom(app: PhoneApp, pathname: string): string | null {
  const m = pathname.match(app === 'field' ? /^\/field\/jobs\/([^/]+)/ : /^\/my\/jobs\/([^/]+)/)
  return m ? m[1] : null
}

function under(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function phoneTabs(app: PhoneApp, pathname: string, view: string | null, hash: string): PhoneTab[] {
  const job = jobIdFrom(app, pathname)
  const jobBase = job ? `${app === 'field' ? '/field' : '/my'}/jobs/${job}` : null
  const plansHref = jobBase ? (app === 'field' ? `${jobBase}#plans` : `${jobBase}?view=plans`) : JOBS[app]
  const plans = !!job && (app === 'field' ? hash === '#plans' : view === 'plans')
  // The tech's job pages count as Today (as the old bar did); the field's as Jobs.
  const today = !plans && (pathname === HOME[app] || (app === 'tech' && !!job))
  const jobs = !plans && !today && under(pathname, JOBS[app])
  return [
    { id: 'today', label: 'Today', href: HOME[app], active: today },
    { id: 'jobs', label: 'Jobs', href: JOBS[app], active: jobs },
    { id: 'plans', label: 'Plans', href: plansHref, active: plans },
    { id: 'inbox', label: 'Inbox', active: false },
  ]
}

// null hides the +; [] means "Open a job first". Every href opens a screen or dialog that already exists.
// `checkedInJobId`: on the tech's Today, the job they are checked in at (never guessed from the schedule).
export function quickActions(app: PhoneApp, pathname: string, readOnly: boolean, checkedInJobId?: string | null): QuickAction[] | null {
  if (readOnly) return null
  const job = jobIdFrom(app, pathname) ?? (app === 'tech' && pathname === HOME.tech ? checkedInJobId ?? null : null)
  if (!job) return []
  if (app === 'tech') {
    const base = `/my/jobs/${job}`
    return [
      { id: 'problem', label: 'Report a problem', href: `${base}?sheet=problem` },
      { id: 'material', label: 'Request material', href: `${base}?sheet=material` },
      { id: 'pin', label: 'Drop a pin or photo', href: `${base}?view=plans` },
    ]
  }
  const base = `/field/jobs/${job}`
  // The field job's Roadblocks list can only resolve; reporting a problem there is the Plans drop-pin dialog.
  return [{ id: 'pin', label: 'Drop a pin, photo or problem', href: `${base}#plans` }]
}

// A + link into the page already open keeps its query (the segment) but swaps the sheet, as useSheetParam does.
export function keepParams(href: string, pathname: string, search: string): string {
  const [path, query] = href.split('?')
  if (path !== pathname || query === undefined) return href
  const next = new URLSearchParams(search)
  next.delete('sheet')
  new URLSearchParams(query).forEach((v, k) => next.set(k, v))
  return `${path}?${next}`
}

export function moreLinks(app: PhoneApp): MoreLink[] {
  if (app === 'tech') {
    return [
      { href: '/my/schedule', label: 'Schedule' },
      { href: '/my/inventory', label: 'Stock' },
      { href: '/guides', label: 'Guide' },
    ]
  }
  return [
    { href: '/field/tasks', label: 'Tasks' },
    { href: '/field/roadblocks', label: 'Problems', badge: 'problems' },
    { href: '/field#review', label: 'Review', badge: 'review' },
    { href: '/field/schedule', label: 'Schedule' },
    { href: '/field/walks', label: 'Job walks' },
    { href: '/field/meetings', label: 'Meetings' },
    { href: '/field/inventory', label: 'Inventory' },
    { href: '/guides', label: 'Field guide' },
    { href: '/field/settings', label: 'Company standards' },
  ]
}
