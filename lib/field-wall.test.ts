import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { expect, it } from 'vitest'

// Review Focus 4: the field app is the supervisor's, so office-only money stays out of its import graph. The one way in
// is the Office detail panel, which the field job page loads with React.lazy for office users only: a lazy chunk reaches
// the browser only when rendered, so that one dynamic import is an allowed edge. (A static import, even from the
// layout, would not do: Next bundles every client component a route renders into the page for every visitor.)
const JOB_PAGE = 'app/(field)/field/jobs/[id]/page.tsx'
const PANEL = '@/components/field/office-detail'
const isPanel = (f: string) => f.startsWith('components/field/office-detail/') || f === 'lib/office-detail.ts'

// The tech wall's money modules (lib/tech.test.ts) less the four a supervisor may load: money (formatting the hours
// and material budget), jobs (fetchFieldJob) and pricing behind it, and service-calls (supervisors take calls).
const OFFICE_MONEY = /^lib\/(project|estimate-data|estimate-xlsx|proposal|proposal-pdf|job-baseline|po-cost|po-pdf|vendor-prices|price-import|price-age|special-costs|assembly-from-lines|e-signing|e-signing-server|site-list|jobber-jobs|job-costing|dashboard|dashboard-layout|change-orders|device-slots|device-schedule-pdf|inventory-value)\.tsx?$/

// Like importWalk in lib/tech.test.ts, but the job page's import of the panel is an allowed edge, not followed.
function fieldWalk(roots: string[], wall = true): Map<string, string> {
  const list = (dir: string): string[] => !existsSync(dir) ? [] : !statSync(dir).isDirectory() ? [dir] : readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? list(path) : /\.tsx?$/.test(name) ? [path] : []
  })
  const resolve = (base: string) => [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
    .find((p) => existsSync(p) && statSync(p).isFile())
  const from = new Map<string, string>()   // file -> the file that first imported it (a root maps to itself)
  const queue = roots.flatMap(list).map((f) => f.replaceAll('\\', '/')).filter((f) => !wall || !isPanel(f)).map((f) => [f, f])
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [file, by] = next
    if (from.has(file)) continue
    from.set(file, by)
    for (const [whole, spec] of readFileSync(file, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      if (wall && file === JOB_PAGE && whole.startsWith('import(') && spec === PANEL) continue
      const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? normalize(join(dirname(file), spec)) : null
      if (base === null) continue
      const found = resolve(base)
      if (!found) throw new Error(`${file} imports ${spec}, which is not a file in the app`)
      queue.push([found.replaceAll('\\', '/'), file])
    }
  }
  return from
}

const chain = (from: Map<string, string>, f: string): string => from.get(f) === f ? f : `${f} <- ${chain(from, from.get(f)!)}`

it('no field screen reaches office-only money or the Office detail panel, except the job page\'s lazy import', () => {
  const from = fieldWalk(['app/(field)', 'components/field'])
  expect(from.has(JOB_PAGE)).toBe(true)
  expect([...from.keys()].filter((f) => OFFICE_MONEY.test(f) || isPanel(f)).map((f) => chain(from, f))).toEqual([])
})

it('the field job page loads the panel only lazily, and only when the server says office', () => {
  const page = readFileSync(JOB_PAGE, 'utf8')
  expect(page).toContain(`lazy(() => import('${PANEL}')`)
  expect(page).toMatch(/\{office && <Suspense.*<OfficeDetail /)
  expect(page).toMatch(/^\s*const office = useFieldOffice\(\)$/m)
  // The layout decides it from the session: office and not viewing as anyone.
  expect(readFileSync('app/(field)/layout.tsx', 'utf8')).toContain("office={fieldScope(session.role, viewAs?.id ?? null) === 'all'}")
  expect(readFileSync('components/view-as/context.tsx', 'utf8')).toContain('const OfficeContext = createContext(false)')
})

it('without the allowed edge the walk does reach office money (the wall is not vacuous)', () => {
  const from = fieldWalk(['app/(field)', 'components/field'], false)
  expect(from.has('lib/job-costing.ts')).toBe(true)
  expect(from.has('lib/office-detail.ts')).toBe(true)
})
