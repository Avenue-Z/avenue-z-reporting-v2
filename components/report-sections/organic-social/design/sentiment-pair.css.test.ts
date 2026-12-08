// Industry's sentiment pair (Thomas, 2026-12-02): Share of sentiment (the donut, filling its box) and Sentiment breakdown
// (Positive, Neutral and Negative as rows) side by side in one joined frame, one analysis box under both. It replaces the
// three-across legend (.donutWide, #597). Under Vitest a CSS module answers a class name for any key, so this reads the
// stylesheets themselves, as kit-round3-rules.test.ts does.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const read = (f: string) => readFileSync(`components/report-sections/organic-social/design/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const kit = read('kit.module.css')
const frames = read('frames.module.css')
/** The declarations of the one rule whose whole selector is `selector` (top level, or inside the one @media given). */
function rule(css: string, selector: string, media?: string): Record<string, string> {
  const scope = media ? (css.split(`@media (${media})`)[1] ?? '') : css
  const found = [...scope.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => sel.trim() === selector)
  expect(found, `${media ?? ''} ${selector}`).not.toHaveLength(0)
  return Object.fromEntries(found[0][2].split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':')
    return [d.slice(0, i).trim(), d.slice(i + 1).trim()]
  }))
}

describe('the joined frame (frames.module.css)', () => {
  test('two equal columns, no gap, each card a column that fills the row height', () => {
    expect(rule(frames, '.joined')).toMatchObject({ display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '0' })
    expect(rule(frames, '.joined > *')).toMatchObject({ display: 'flex', 'flex-direction': 'column' })
  })
  test('the cards meet in the middle: no inner corners, one divider line between them', () => {
    expect(rule(frames, '.joined > :first-child')).toMatchObject({ 'border-top-right-radius': '0', 'border-bottom-right-radius': '0', 'border-right': 'none' })
    expect(rule(frames, '.joined > :last-child')).toMatchObject({ 'border-top-left-radius': '0', 'border-bottom-left-radius': '0', 'border-left': '1px solid var(--border)' })
  })
  test('on a narrow screen the breakdown sits under the donut, the divider across instead of down', () => {
    const m = 'max-width: 900px'
    expect(rule(frames, '.joined', m)).toMatchObject({ 'grid-template-columns': '1fr' })
    expect(rule(frames, '.joined > :first-child', m)).toMatchObject({ 'border-radius': 'var(--r-lg) var(--r-lg) 0 0', 'border-bottom': 'none' })
    expect(rule(frames, '.joined > :last-child', m)).toMatchObject({ 'border-radius': '0 0 var(--r-lg) var(--r-lg)', 'border-top': '1px solid var(--border)' })
  })
})

// The PDF (staging, 2026-12-03): Chromium printed the export page with the narrow-screen rule matching, so Industry's donut
// and breakdown stacked. The export page keeps the two side by side. Its rules outrank the narrow-screen ones by
// specificity, so the order the rules load in does not matter.
/** Classes and pseudo-classes, and elements, in a selector; `:global(x)` counts as x, as the compiled CSS module has it. */
const specificity = (selector: string): [number, number] => {
  const s = selector.replace(/:global\(([^)]*)\)/g, '$1')
  return [(s.match(/[.:][A-Za-z-]/g) ?? []).length, (s.match(/(^|[\s>+~])[a-z]/g) ?? []).length]
}
const outranks = (a: string, b: string) => {
  const [x, y] = [specificity(a), specificity(b)]
  return x[0] > y[0] || (x[0] === y[0] && x[1] > y[1])
}

describe('the joined frame in the PDF (frames.module.css)', () => {
  const E = ':global(.export-theme) .joined'
  test('the two cards stay side by side, in two equal columns', () => {
    expect(rule(frames, E)).toEqual({ 'grid-template-columns': 'repeat(2, minmax(0, 1fr))' })
  })
  test('the left card: its own rounded left corners and bottom line, no inner corners, no line on the right', () => {
    expect(rule(frames, `${E} > :first-child`)).toEqual({ 'border-radius': 'var(--r-lg) 0 0 var(--r-lg)', 'border-right': 'none', 'border-bottom': '1px solid var(--border-soft)' })
  })
  test('the right card: its own rounded right corners and top line, no inner corners, the divider on its left', () => {
    expect(rule(frames, `${E} > :last-child`)).toEqual({ 'border-radius': '0 var(--r-lg) var(--r-lg) 0', 'border-left': '1px solid var(--border)', 'border-top': '1px solid var(--border-soft)' })
  })
  test('each PDF rule outranks the narrow-screen rule it overrides', () => {
    for (const sel of ['.joined', '.joined > :first-child', '.joined > :last-child']) {
      rule(frames, sel, 'max-width: 900px')
      expect(outranks(sel.replace('.joined', E), sel), sel).toBe(true)
    }
  })
  test('the PDF rules sit outside the @media block, so they apply at any print width', () => {
    expect(frames.match(/@media/g)).toHaveLength(1)
    const inside = /@media \(max-width: 900px\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/.exec(frames)![1]
    expect(inside).toContain('.joined')
    expect(inside).not.toContain('export-theme')
  })
  test('the specificity count is right on known selectors', () => {
    expect(specificity('.joined')).toEqual([1, 0])
    expect(specificity('.joined > :first-child')).toEqual([2, 0])
    expect(specificity(':global(.export-theme) .joined > :last-child')).toEqual([3, 0])
    expect(specificity('.card h3')).toEqual([1, 1])
  })
})

describe('inside the pair (kit.module.css)', () => {
  test('the donut sits centred in its box, drawn exactly as every other donut on the tab (Thomas, 2026-12-02)', () => {
    expect(rule(kit, '.donutFill')).toMatchObject({ display: 'flex', 'align-items': 'center', 'justify-content': 'center', flex: '1' })
    expect(rule(kit, '.donutFill svg')).toEqual(rule(kit, '.donutWrap svg'))
  })
  test('the breakdown: three rows filling the box, a line between them, each share large on the right', () => {
    expect(rule(kit, '.breakdown .legend')).toMatchObject({ flex: '1', 'justify-content': 'space-evenly' })
    expect(rule(kit, '.breakdown .legend li + li')).toMatchObject({ 'border-top': '1px solid var(--border)' })
    expect(rule(kit, '.breakdown .legend .num')).toMatchObject({ 'grid-column': '3', 'grid-row': '1 / 3', 'font-size': '32px' })
    expect(rule(kit, '.breakdown .legend .chg')).toMatchObject({ 'grid-column': '2', 'grid-row': '2' })
  })
  test('the three-across legend (.donutWide) is gone, and the plain legend is unchanged', () => {
    expect(kit).not.toMatch(/donutWide/)
    expect(rule(kit, '.legend')).toMatchObject({ 'flex-direction': 'column' })
    expect(rule(kit, '.legend li')).toMatchObject({ 'grid-template-columns': '10px 1fr auto' })
  })
})
