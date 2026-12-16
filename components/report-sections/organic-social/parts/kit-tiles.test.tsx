// The YouTube tab's tiles in the design kit: a heading with room under it, and values that stay inside their tile. Both are
// YouTube only; every other channel's tiles are drawn exactly as before.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import type { OutlineKpi } from '@/lib/organic-social/outline-headlines'
import { HeadedTiles, OutlineHeadlines, OutlineTiles } from '../outline-tiles'
import { KitOutlineTiles, asKit, fittedValueSize } from './kit-tiles'
import kit from '../design/kit.module.css'

const kpi = (key: string, value: number, format: OutlineKpi['format'] = 'number'): OutlineKpi =>
  ({ key, label: key, value, format, delta: undefined }) as OutlineKpi
const FIVE = [kpi('a', 5432100), kpi('b', 12), kpi('c', 13), kpi('d', 14), kpi('e', 106650000, 'duration')]
const sizes = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(`.${kit.v}`)].map((v) => v.style.fontSize)

describe('fittedValueSize', () => {
  test('a row whose values fit at the kit size is left alone', () => {
    expect(fittedValueSize(['987d:0h', '123.45%', '34,567'], 5)).toBeUndefined()
    expect(fittedValueSize(['6,543,210'], 4)).toBeUndefined()
    expect(fittedValueSize([], 5)).toBeUndefined()
  })
  // Measured in Chromium, 2026-12-15: at 30px 5,432,100 is 141.6px and 1234d:10h is 152px wide in a 136.2px tile.
  test('a row with a longer value is sized to its widest', () => {
    expect(fittedValueSize(['5,432,100', '14'], 5)).toBe(28)
    expect(fittedValueSize(['5,432,100', '1234d:10h'], 5)).toBe(26)
  })
  test('the widest value always fits its tile', () => {
    const em = (v: string) => [...v].reduce((w, c) => w + (',.:'.includes(c) ? 0.26 : c === '%' ? 0.954 : c === 'm' ? 0.889 : 0.61), 0)
    for (const cols of [4, 5]) for (const v of ['9,999,999,999,999', '123,456,789', '99999d:23h', '59m:59s', '123,456.78%']) {
      const size = fittedValueSize([v], cols) ?? 30
      expect(em(v) * size, `${v} in ${cols}`).toBeLessThanOrEqual((979 - 12 * (cols - 1)) / cols - 50)
    }
  })
})

describe('the YouTube tiles', () => {
  test('one size for the whole row, so the values stay level', () => {
    const s = sizes(render(<KitOutlineTiles kpis={FIVE} channel="YOUTUBE" />).container)
    expect(s).toHaveLength(5)
    expect(new Set(s).size).toBe(1)
    expect(parseInt(s[0], 10)).toBeLessThan(30)
  })
  test('another channel keeps the kit size whatever the value', () => {
    expect(sizes(render(<KitOutlineTiles kpis={FIVE} channel="INSTAGRAM" />).container)).toEqual(['', '', '', '', ''])
  })
})

// The kit heading's own `margin: 0` beats Tailwind's space-y, so the heading sat flush on the tiles; a flex gap does not.
describe('the heading over the tiles', () => {
  const sectionOf = (node: React.ReactNode) => render(<>{asKit(node)}</>).container.querySelector('section')!
  const data = (channel: string) => <OutlineHeadlines headline={{ channel, label: 'x', kpis: FIVE, noData: false } as never} />
  test('YouTube: room under "Data" and under the Posts heading', () => {
    for (const node of [data('YOUTUBE'), <HeadedTiles key="p" heading="Posts"><OutlineTiles kpis={FIVE} channel="YOUTUBE" /></HeadedTiles>]) {
      expect(sectionOf(node).className).toBe('flex flex-col gap-3')
    }
  })
  test('any other channel: the section is as before', () => {
    expect(sectionOf(data('INSTAGRAM')).className).toBe('space-y-3')
  })
})
