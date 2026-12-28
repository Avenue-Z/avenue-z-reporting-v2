// Every class a component takes from the kit stylesheets must exist in that stylesheet (2026-12-08). In a production build
// a CSS module has no key for a class the stylesheet does not define, so `s.gone` puts the literal word "undefined" in the
// markup. Under Vitest a CSS module answers a name for any key, so no render test can see it: this reads the source.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const SHEETS: Record<string, string> = {
  'design/kit.module.css': 'components/report-sections/organic-social/design/kit.module.css',
  'commentary-kit.module.css': 'components/report-sections/commentary/commentary-kit.module.css',
  './aeo.module.css': 'components/report-sections/organic-social/aeo-informed/aeo.module.css',
}

function classesIn(path: string): Set<string> {
  const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return new Set([...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [p] : []
  })
}

const files = ['components', 'lib', 'app'].flatMap(sourceFiles)

test('the scan finds the components that use the kit stylesheets', () => {
  const users = files.filter((f) => Object.keys(SHEETS).some((s) => readFileSync(f, 'utf8').includes(s)))
  expect(users).toContain(join('components/report-sections/commentary/commentary-panel.tsx'))
  expect(users).toContain(join('components/report-sections/organic-social/social-listening/analysis.tsx'))
})

for (const [suffix, sheet] of Object.entries(SHEETS)) {
  test(`every class used from ${suffix} is defined in it`, () => {
    const defined = classesIn(sheet)
    const missing: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/import\s+(\w+)\s+from\s+['"][^'"]*?([\w./-]+\.module\.css)['"]/g)) {
        if (!m[2].endsWith(suffix)) continue
        const alias = m[1]
        // Code only: comments and quoted strings mention names like "kit.module" that are not class lookups.
        const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/'[^'\n]*'|"[^"\n]*"/g, "''")
        for (const u of code.matchAll(new RegExp(`\\b${alias}(?:\\.(\\w+)|\\[['"]([\\w-]+)['"]\\])`, 'g'))) {
          const name = u[1] ?? u[2]
          if (!defined.has(name)) missing.push(`${f}: ${alias}.${name}`)
        }
      }
    }
    expect([...new Set(missing)]).toEqual([])
  })
}
