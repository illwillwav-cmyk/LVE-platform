import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { expect, it } from 'vitest'

// Netlify's function bundler has no path aliases: every file a function loads at run time must import relatively.
// Type-only imports are erased, so they may use '@/'.
it('the Jobber sync function reaches no runtime @/ import', () => {
  const resolve = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, join(base, 'index.ts')]
    .find((p) => existsSync(p) && statSync(p).isFile())
  // shortcut: jobber-sync only; push-notices still reaches lib/tech.ts through '@/' imports, add it once that is fixed.
  const queue = ['netlify/functions/jobber-sync.mts']
  const reached = new Set<string>()
  const bad: string[] = []
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (reached.has(file)) continue
    reached.add(file)
    const src = readFileSync(file, 'utf8')
    // `import … from '…'`, `export … from '…'`, a bare `import '…'` and `import('…')`; `import type` / `export type` skipped
    for (const [, type, spec] of src.matchAll(/\b(?:import|export)\b\s*(type\s)?(?:[^'"();]*?\bfrom\s*)?\(?\s*['"]([^'"]+)['"]/g)) {
      if (type) continue
      if (spec.startsWith('@/')) { bad.push(`${file}: ${spec}`); continue }
      if (!spec.startsWith('.')) continue
      const found = resolve(normalize(join(dirname(file), spec)))
      if (!found) throw new Error(`${file} imports ${spec}, which is not a file in the app`)
      queue.push(found)
    }
  }
  expect(reached).toContain(normalize('lib/vault-strip.ts'))
  expect(bad).toEqual([])
})
