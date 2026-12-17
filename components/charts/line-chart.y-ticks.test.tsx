// everyYTick, in its own file: Recharts caches each label's measured size per module, so sizes measured as 0 by another
// test would hide the collision these tests are about.
import { cloneElement, type ComponentProps, type ReactElement } from 'react'
import { render } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { LineChart, niceYDomain, yTicksFor } from './line-chart'

vi.mock('recharts', async () => ({
  ...(await vi.importActual<typeof import('recharts')>('recharts')),
  ResponsiveContainer: ({ children, height }: { children: ReactElement<{ width?: number; height?: number }>; height: number }) => cloneElement(children, { width: 800, height }),
}))

const PDF_HEIGHT = 150
// jsdom measures everything as 0 tall. 18px is what Recharts measures for a y label in Chrome (12px text on an 18px
// line), and the legend's height there too.
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 14, bottom: 18, width: 14, height: 18, toJSON: () => ({}) })
})

const chart = (from: number, to: number, props: Partial<ComponentProps<typeof LineChart>>) =>
  render(<LineChart data={[{ m: 'Start', v: from }, { m: 'M1', v: to }]} xKey="m" yKeys={[{ key: 'v' }]} {...props} />).container
const labels = (c: HTMLElement) => [...c.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((t) => Number(t.textContent)).sort((a, b) => a - b)
const gridLines = (c: HTMLElement) => c.querySelectorAll('.recharts-cartesian-grid-horizontal line').length

test('at the PDF height it prints 25 and its gridline, which Recharts alone leaves out', () => {
  expect(labels(chart(14.39, 24.39, { height: PDF_HEIGHT }))).toEqual([10, 15, 20, 30])
  const every = chart(14.39, 24.39, { height: PDF_HEIGHT, everyYTick: true })
  expect(labels(every)).toEqual([10, 15, 20, 25, 30])
  expect(gridLines(every)).toBe(5)
})

test.each<[[number, number], number[]]>([
  [[10, 30], [10, 15, 20, 25, 30]],
  [[10, 35], [10, 17, 24, 31, 35]],
  [[10, 65], [10, 25, 40, 55, 65]],
  [[5, 100], [5, 30, 55, 80, 100]],
  // 23 would print on top of 24, and 45 on 50, so the one under the top goes, as it does on screen.
  [[14, 24], [14, 17, 20, 24]],
  [[0, 50], [0, 15, 30, 50]],
  // Whole numbers only, as everywhere on this axis.
  [[14.5, 17.5], [15, 16, 17, 18]],
  [[0, 0.55], [0, 1]],
])('the domain %j prints %j', (domain, ticks) => {
  expect(yTicksFor(domain)).toEqual(ticks)
})

// One small chart each, so a slow machine never runs out of time on it.
test.each([[0, 0.5], [0.4, 2], [3, 5], [15, 4], [15, 8], [14.39, 10], [14.39, 14], [15, 20], [0, 45], [40, 60]])(
  "from %d, up %d: the steps are Recharts' own, so the PDF and the screen agree, less only a label too close under the top one",
  (from, lift) => {
    // Tall enough that Recharts keeps every label it picks.
    const own = labels(chart(from, from + lift, { height: 2000 }))
    const ours = yTicksFor(niceYDomain([{ v: from }, { v: from + lift }], [{ key: 'v' }])!)
    expect(own.length).toBeGreaterThan(1)
    expect(ours.filter((v) => !own.includes(v))).toEqual([])
    expect(own.filter((v) => !ours.includes(v)).every((v) => v === own.at(-2)), `${ours} against ${own}`).toBe(true)
  },
)

test('no two labels are close enough to overlap: at least a tenth of the axis apart', () => {
  for (let from = 0; from <= 40; from += 3.7) for (let lift = 1; lift <= 60; lift += 1.3) {
    const domain = niceYDomain([{ v: from }, { v: from + lift }], [{ key: 'v' }])!
    const t = yTicksFor(domain)
    expect(Math.min(...t.slice(1).map((v, i) => v - t[i])) / (t.at(-1)! - t[0]), `${domain} prints ${t}`).toBeGreaterThan(0.1)
  }
})

test('with nothing to plot it changes nothing', () => {
  expect(() => render(<LineChart data={[]} xKey="m" yKeys={[{ key: 'v' }]} everyYTick />)).not.toThrow()
})
