// A donut card on a row of its own (Thomas, 2026-12-02): Industry's Share of sentiment lost its neighbour on 2026-11-24 and
// took the full row, so the one-column legend stretched each share to the far edge. `.donutWide` lays the three sentiments
// side by side next to the donut instead. Under Vitest a CSS module answers a class name for any key, so this reads the
// stylesheet itself, as kit-round3-rules.test.ts does.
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

test('.donutWide .legend: the three sentiments sit in a row and wrap when the card is narrow', () => {
  expect(rule('.donutWide .legend')).toMatchObject({ 'flex-direction': 'row', 'flex-wrap': 'wrap' })
})

test('.donutWide .legend li: each sentiment is a column that shares the row evenly, its share under its name', () => {
  const li = rule('.donutWide .legend li')
  expect(li['grid-template-columns']).toBe('10px auto')
  expect(li.flex).toBe('1 1 160px')
  expect(rule('.donutWide .legend .num')).toMatchObject({ 'grid-column': '2', 'text-align': 'left' })
  expect(rule('.donutWide .legend .chg')).toMatchObject({ 'grid-column': '2' })
})

test('the plain donut legend is unchanged: one column, share on the right', () => {
  expect(rule('.legend')).toMatchObject({ 'flex-direction': 'column' })
  expect(rule('.legend li')).toMatchObject({ 'grid-template-columns': '10px 1fr auto' })
})
