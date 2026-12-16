// Draws the chart at a fixed size (jsdom gives ResponsiveContainer no width, so
// it's stubbed) and checks the log-scale wiring where Recharts actually puts it:
// tick labels, and the median lines passing through points at the median.
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'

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
  expect(container.textContent).toContain('AI crawler visits (log scale)')
  expect(container.textContent).toContain('Human sessions (GA4, log scale)')
})

/** Plot-area extent along one axis, from that axis's own line. */
function axisSpan(container: HTMLElement, axis: 'x' | 'y'): [number, number] {
  const line = container.querySelector(`.recharts-${axis}Axis .recharts-cartesian-axis-line`)!
  const a = Number(line.getAttribute(`${axis}1`))
  const b = Number(line.getAttribute(`${axis}2`))
  return [Math.min(a, b), Math.max(a, b)]
}

test('on each axis the busiest page sits just inside its own end, 5% short of it', () => {
  // Each axis ends at toLogAxis(max) * 1.05, so the busiest page is drawn at 1 / 1.05
  // of the axis. Catches an axis with no end set, or the y axis using the x axis's end
  // (which would put the 6,000-session page past it or pin it to the edge).
  const container = draw()
  const centres = pointCentres(container)
  const [left, right] = axisSpan(container, 'x')
  const [top, bottom] = axisSpan(container, 'y')
  const xFrac = (Math.max(...centres.map((c) => c.x)) - left) / (right - left)
  const yFrac = (bottom - Math.min(...centres.map((c) => c.y))) / (bottom - top)
  expect(xFrac).toBeCloseTo(1 / 1.05, 2)
  expect(yFrac).toBeCloseTo(1 / 1.05, 2)
})

test('the tooltip shows the real counts, not log positions', async () => {
  const container = draw()
  const symbols = [...container.querySelectorAll('.recharts-scatter-symbol')]
  const busiest = symbols.reduce((best, el) => {
    const x = (el: Element) => Number(((el.querySelector('path') ?? el).getAttribute('transform') ?? '').match(/translate\(([\d.]+)/)?.[1] ?? 0)
    return x(el) > x(best) ? el : best
  })
  fireEvent.mouseEnter(busiest)
  const tip = await vi.waitFor(() => {
    const t = container.querySelector('.recharts-tooltip-wrapper')?.textContent ?? ''
    if (!t.includes('/home')) throw new Error(`no tooltip yet: ${t}`)
    return t
  })
  expect(tip).toContain('AI Bot Visits: 3,208')
  expect(tip).toContain('Human Sessions: 6,000')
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

test('the kit look: the grid stays solid, since the caption calls the medians the dashed lines, and no frame around the line that says there is nothing to draw', () => {
  const props = { data, crawlerState: 'ok' as const, crawlerFrom: null, crawlerTo: null, humansError: false, clientDomain: 'acme.com' }
  const grid = (c: HTMLElement) => [...c.querySelectorAll('.recharts-cartesian-grid line')].map((line) => line.getAttribute('stroke-dasharray'))
  expect(new Set(grid(render(<BotVsHumanScatter {...props} look="kit" />).container))).toEqual(new Set([null]))
  expect(new Set(grid(draw()))).toEqual(new Set([null]))
  const empty = (look?: 'kit') => render(<BotVsHumanScatter {...props} humansError {...(look ? { look } : {})} />).container.querySelector('.h-64')!
  expect(empty('kit').classList.contains('border-dashed')).toBe(false)
  expect(empty().classList.contains('border-dashed')).toBe(true)
  expect(empty('kit').textContent).toBe(empty().textContent)
})
