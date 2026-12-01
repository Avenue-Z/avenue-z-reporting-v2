// The line under each Social Listening bar with every segment's number (charts.tsx SegLine; Savannah and Thomas,
// 2026-12-01). Under Vitest a CSS module answers any key, so this reads the stylesheet itself, as kit-round3-rules.test.ts does.
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync('components/report-sections/organic-social/design/kit.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
function rule(selector: string): Record<string, string> {
  const found = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) => sel.trim() === selector)
  expect(found, selector).toHaveLength(1)
  return Object.fromEntries(found[0][2].split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':')
    return [d.slice(0, i).trim(), d.slice(i + 1).trim()]
  }))
}

test('the bar and its value line share the second column; the line is small muted text that wraps', () => {
  expect(rule('.hcell')).toEqual({ 'min-width': '0' })
  expect(rule('.segLine')).toEqual({ margin: '4px 0 0', 'font-size': '12px', 'line-height': '1.4', color: 'var(--muted)', 'font-variant-numeric': 'tabular-nums' })
})

// Paul, #567 review: with the value line under the bar, a centred label sat about 10px below the bar's middle. The row
// now aligns to the top and the label is the bar's height, so the label lines up with the bar, not with bar and line.
test('the label lines up with the bar, not with the bar and its line together', () => {
  // .hrow also appears in the narrow-screen media query (its columns only), so this reads the main rule as written.
  expect(css).toMatch(/\.hrow \{ display: grid; grid-template-columns: 170px 1fr; gap: 12px; align-items: start; \}/)
  expect(rule('.hrow .lab')['line-height']).toBe('22px')
  expect(rule('.hbar').height).toBe('22px')
})
