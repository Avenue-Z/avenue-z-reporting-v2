// The KPI tile in the Organic Social kit's look: its shape, label, 30px value, change line and note, with the AEO's own
// source badge, change colors, two-line note and dimmed state kept.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import kit from '../../organic-social/design/kit.module.css'
import f from '../design/frames.module.css'
import { KpiTile, KpiTileSkeleton } from './kpi-tile'
import type { KpiTileModel } from './kpi-values'

const TILE: KpiTileModel = { id: 'visibility', label: 'AI visibility', badge: 'Peec', value: '45.2%', delta: 3.1, unit: 'pts', footer: 'Competitor avg · 32.5%', state: 'ok' }
const draw = (over: Partial<KpiTileModel> = {}, showDeltas = true) =>
  render(<KpiTile tile={{ ...TILE, ...over }} showDeltas={showDeltas} compare="previous_period" />).container.firstElementChild as HTMLElement
/** Each row's kit class, in order. */
const rows = (tile: Element) => [...tile.children].map((el) => ['th', 'v', 'd', 's'].find((k) => el.classList.contains(kit[k])))

describe('KpiTile', () => {
  test('the kit tile: label row, value, change line and note, as one export block', () => {
    const tile = draw()
    expect([...tile.classList].sort()).toEqual([kit.kpi, f.tile].sort())
    expect(tile.hasAttribute('data-export-block')).toBe(true)
    expect(rows(tile)).toEqual(['th', 'v', 'd', 's'])
    expect([...tile.children].map((el) => el.textContent)).toEqual(['AI visibilityPeec', '45.2%', '+3.1 pts vs previous period', 'Competitor avg · 32.5%'])
    expect(tile.querySelector(`.${kit.t}`)!.textContent).toBe('AI visibility')
  })

  test('the value has the kit\'s size at every width, and no Tailwind size beside it', () => {
    const value = draw().querySelector(`.${kit.v}`)!
    expect([...value.classList].sort()).toEqual([kit.v, 'break-words'].sort())
  })

  test.each([[3.1, 'text-[#60FF80]'], [-3.1, 'text-[#FF4444]'], [null, 'text-text-muted']] as const)('a change of %s keeps its color', (delta, tone) => {
    const line = draw({ delta }).querySelector(`.${kit.d}`)!
    expect(line.classList.contains(tone)).toBe(true)
    expect(line.getAttribute('title')).toBe(delta === null ? 'No comparison data' : null)
  })

  test('the note keeps its two-line clamp and its full text on hover', () => {
    const note = draw().querySelector(`.${kit.s}`)!
    expect(note.classList.contains('line-clamp-2')).toBe(true)
    expect(note.getAttribute('title')).toBe('Competitor avg · 32.5%')
  })

  test('a tile with no value is dimmed and has no change line; deltas off has none either', () => {
    const none = draw({ state: 'unavailable', value: '--', delta: null })
    expect(none.classList.contains('opacity-50')).toBe(true)
    expect(rows(none)).toEqual(['th', 'v', 's'])
    expect(draw().classList.contains('opacity-50')).toBe(false)
    expect(rows(draw({}, false))).toEqual(['th', 'v', 's'])
  })
})

describe('KpiTileSkeleton', () => {
  // The same rows in the same classes have the same heights, so the page does not jump when the numbers land.
  test.each([true, false])('the rows of a loaded tile (deltas %s), with no words of its own', (showDeltas) => {
    const el = render(<KpiTileSkeleton showDeltas={showDeltas} />).container.firstElementChild!
    expect([...el.classList].sort()).toEqual([kit.kpi, f.tile].sort())
    expect(rows(el)).toEqual(rows(draw({}, showDeltas)))
    expect(el.textContent).toBe('')
    expect(el.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)
  })

  test('a known label is drawn as the tile draws it', () => {
    const el = render(<KpiTileSkeleton label="AI visibility rank" showDeltas />).container
    expect(el.textContent).toBe('AI visibility rank')
    expect(el.querySelector(`.${kit.th} > .${kit.t}`)!.textContent).toBe('AI visibility rank')
  })
})
