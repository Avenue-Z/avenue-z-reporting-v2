// Draws the chart at a fixed size (jsdom gives ResponsiveContainer no width, so
// it's stubbed) and checks the log-scale wiring where Recharts actually puts it:
// tick labels, and the median lines passing through points at the median.
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) =>
      isValidElement(children) ? cloneElement(children as ReactElement<{ width: number; height: number }>, { width: 824, height: 420 }) : null,
  }
})

import BotVsHumanScatter from './bot-vs-human-scatter'
import { computeBotVsHumanScatter } from '@/lib/peec/bot-vs-human-scatter'

// Skewed like avenuez.com: most pages quiet, one very busy page.
const bots = new Map<string, number>([['/a', 1], ['/b', 2], ['/c', 3], ['/d', 40], ['/home', 3208]])
const humans = new Map<string, number>([['/a', 1], ['/b', 3], ['/c', 5], ['/d', 60], ['/home', 6000]])
const data = computeBotVsHumanScatter({ pathBots: bots, pathHumans: humans })

function draw() {
  return render(
    <BotVsHumanScatter data={data} crawlerState="ok" crawlerFrom={null} crawlerTo={null} humansError={false} clientDomain="acme.com" />,
  ).container
}

/** Centre of each drawn point, from the symbol path's translate(). */
function pointCentres(container: HTMLElement): { x: number; y: number }[] {
  return [...container.querySelectorAll('.recharts-scatter-symbol path, .recharts-scatter-symbol')]
    .map((el) => (el.getAttribute('transform') ?? '').match(/translate\(([\d.]+),\s*([\d.]+)\)/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
}

test('both axes are labelled 0, 1, 10, 100, 1k: log ticks up to the busiest page', () => {
  const container = draw()
  const ticks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value')].map((t) => t.textContent)
  // Busiest page 3,208 / 6,000: the axes end just past it, not at 10k.
  expect(ticks).toEqual(['0', '1', '10', '100', '1k', '0', '1', '10', '100', '1k'])
  expect(container.textContent).toContain('Human sessions (GA4, log scale)')
})

test('the busiest page sits near the far edge, not most of a decade in', () => {
  const container = draw()
  const xs = pointCentres(container).map((c) => c.x)
  const gridXs = [...container.querySelectorAll('.recharts-cartesian-grid-vertical line')].map((l) => Number(l.getAttribute('x1')))
  const left = Math.min(...gridXs)
  const right = 824 - 24 // chart width minus the right margin
  expect((Math.max(...xs) - left) / (right - left)).toBeGreaterThan(0.9)
})

test('each median line passes through the point that sits at the median', () => {
  // Medians: bots 3 (/c), humans 5 (/c).
  expect(data.medianBot).toBe(3)
  expect(data.medianHuman).toBe(5)
  const container = draw()
  const lines = [...container.querySelectorAll('.recharts-reference-line line')]
  const vertical = lines.find((l) => l.getAttribute('x1') === l.getAttribute('x2'))!
  const horizontal = lines.find((l) => l.getAttribute('y1') === l.getAttribute('y2'))!
  const centres = pointCentres(container)
  expect(centres).toHaveLength(5)
  // /c is the only point on both medians; on a linear axis the lines would hug the axes instead.
  const onBoth = centres.filter((c) =>
    Math.abs(c.x - Number(vertical.getAttribute('x1'))) < 0.5 && Math.abs(c.y - Number(horizontal.getAttribute('y1'))) < 0.5)
  expect(onBoth).toHaveLength(1)
})

test('quiet pages are spread out, not crushed against the axis', () => {
  const xs = pointCentres(draw()).map((c) => c.x).sort((p, q) => p - q)
  // /a (1 visit) and /b (2 visits) are tens of pixels apart on log axes; under 1px apart on linear ones.
  expect(xs[1] - xs[0]).toBeGreaterThan(20)
})
