// The tab's own styles sit on elements that also carry the design kit's, and which file loads last is the bundler's choice. So wherever
// one undoes the other, the tab's rule must win by specificity, not by order. The first local look (2026-12-28) found the cover icons
// stretched to 289px by the kit's rule for hand-drawn charts (`.root svg`), which no component test can see.
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const rules = (path: string) => [...readFileSync(`components/report-sections/organic-social/${path}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .flatMap(([, selectors, body]) => selectors.split(',').map((s) => ({ selector: s.trim(), body })))
const kit = rules('design/kit.module.css'), tab = rules('aeo-informed/aeo.module.css')
/** Classes and pseudo-classes, then elements; :where() counts for nothing. */
const weight = (selector: string): [number, number] => {
  const s = selector.replace(/:where\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '')
  return [(s.match(/\.[\w-]+|(?<!:):[\w-]+/g) ?? []).length, (s.replace(/[.:][\w-]+/g, ' ').match(/\b[a-z][a-z0-9]*\b/g) ?? []).length]
}
const beats = (a: string, b: string) => { const [x, y] = weight(a), [p, q] = weight(b); return x > p || (x === p && y > q) }
const one = (all: typeof kit, find: (r: (typeof kit)[number]) => boolean) => { const hit = all.filter(find); expect(hit).toHaveLength(1); return hit[0] }

test('a cover icon is 24px, over the kit rule that makes a hand-drawn chart fill its card', () => {
  const stretch = one(kit, (r) => r.selector.startsWith('.root svg:where(') && /width: 100%/.test(r.body))
  const icon = one(tab, (r) => /\.cover svg$/.test(r.selector))
  expect(icon.body).toMatch(/width: 24px/)
  expect(icon.body).toMatch(/height: 24px/)
  expect(beats(icon.selector, stretch.selector)).toBe(true)
})
test('a closed panel has no padding of its own, over the kit card', () => {
  expect(beats(one(tab, (r) => /padding: 0;/.test(r.body) && r.selector.includes('.details')).selector, '.card')).toBe(true)
})
test('no element asks a Tailwind margin to change one the module already sets: a module rule always wins over it', () => {
  for (const f of ['owned-posts.tsx', 'post-list.tsx', 'gap-list.tsx', 'sources-panel.tsx', 'section.tsx']) {
    expect(readFileSync(`components/report-sections/organic-social/aeo-informed/${f}`, 'utf8'), f).not.toMatch(/\$\{(kit\.note|a\.line)\} m[tby]-/)
  }
})
test('the PDF takes the widest layout: every rule of the 960px layout has a twin for the export page, declarations and all', () => {
  const css = readFileSync('components/report-sections/organic-social/aeo-informed/aeo.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const wide = [...css.slice(css.indexOf('@media (min-width: 960px)')).split('\n}')[0].matchAll(/^ {2}([^{}@]+?) \{ ([^{}]+) \}/gm)].map((m) => [m[1], m[2]])
  expect(wide.length).toBeGreaterThan(5)
  const twins = [...css.matchAll(/^:global\(\.export-theme\) ([^{}]+?) \{ ([^{}]+) \}/gm)].map((m) => [m[1], m[2]])
  for (const rule of wide) expect(twins).toContainEqual(rule)
})
