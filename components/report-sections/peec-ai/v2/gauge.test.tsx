import { describe, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import kit from '../../organic-social/design/kit.module.css'
import { ModelGauge, gaugeArc } from './gauge'
import type { ModelMetricV2 } from '@/lib/aeo/v2/types'
import { MODEL_COLORS } from '@/lib/peec/models'

describe('gaugeArc', () => {
  test('maps 0, 50 and 100 to -90, 0 and 90', () => {
    expect(gaugeArc(0).angle).toBe(-90)
    expect(gaugeArc(50).angle).toBe(0)
    expect(gaugeArc(100).angle).toBe(90)
  })
  test('clamps for drawing only', () => {
    expect(gaugeArc(130).angle).toBe(90)
    expect(gaugeArc(-5).angle).toBe(-90)
  })
  test('null is not filled', () => {
    expect(gaugeArc(null)).toEqual({ angle: -90, filled: false })
  })
})

const metric = (over: Partial<ModelMetricV2> = {}): ModelMetricV2 => ({
  you: 42.3,
  youPrior: 45.4,
  competitorAvg: 46.2,
  ...over,
})
const gauge = (m: ModelMetricV2, showDeltas = true) => (
  <ModelGauge model="ChatGPT" metric={m} metricLabel="Visibility" showDeltas={showDeltas} compareSuffix="vs previous period" />
)

describe('ModelGauge', () => {
  test('sits in a kit card, its drawing and colors as before', () => {
    const card = render(gauge(metric())).container.firstElementChild!
    expect([...card.classList].sort()).toEqual([kit.card, 'flex', 'flex-col', 'items-center', 'text-center'].sort())
    expect([...card.querySelectorAll('path:not([data-fill-start])')].map((p) => p.getAttribute('stroke'))).toEqual(['#3a3a3a', MODEL_COLORS.ChatGPT])
    expect(card.querySelector('[data-tick]')!.getAttribute('stroke')).toBe('#FFFFFF')
  })
  test('shows a falling change in the bad tone', () => {
    render(gauge(metric()))
    const el = screen.getByText('-3.1 pts vs previous period')
    expect(el.className).toContain('text-[#FF4444]')
  })
  test('no prior reads No comparison data with no tone class', () => {
    render(gauge(metric({ youPrior: null })))
    const el = screen.getByText('No comparison data')
    expect(el.className).not.toContain('text-[#FF4444]')
    expect(el.className).not.toContain('text-[#60FF80]')
  })
  test('showDeltas false hides the change line', () => {
    render(gauge(metric(), false))
    expect(screen.queryByText(/vs previous period/)).toBeNull()
    expect(screen.queryByText('No comparison data')).toBeNull()
  })
  test('null competitor average has no tick', () => {
    const { container } = render(gauge(metric({ competitorAvg: null })))
    expect(container.querySelector('[data-tick]')).toBeNull()
    expect(screen.getByText('Competitor avg –')).toBeTruthy()
  })
  test('competitor average draws one tick and prints', () => {
    const { container } = render(gauge(metric()))
    expect(container.querySelectorAll('[data-tick]')).toHaveLength(1)
    expect(screen.getByText('Competitor avg 46.2%')).toBeTruthy()
  })
  test('you 0 draws the track only, no fill path', () => {
    const { container } = render(gauge(metric({ you: 0 })))
    expect(container.querySelectorAll('path')).toHaveLength(1)
    expect(screen.getByText('0.0%')).toBeTruthy()
  })
  test('the tick for a 46.2% competitor average sits at -6.84 degrees, radius 41 to 59', () => {
    // The same formula as the gauge: angle = -90 + v / 100 * 180 on a 50-radius arc centred at (60, 60), tick 9 either side.
    const angle = -90 + (46.2 / 100) * 180
    expect(angle).toBeCloseTo(-6.84, 10)
    expect(gaugeArc(46.2).angle).toBeCloseTo(angle, 10)
    const rad = (angle * Math.PI) / 180
    const at = (r: number) => ({ x: 60 + r * Math.sin(rad), y: 60 - r * Math.cos(rad) })
    const tick = render(gauge(metric())).container.querySelector('[data-tick]')!
    const [inner, outer] = [at(41), at(59)]
    expect(Number(tick.getAttribute('x1'))).toBeCloseTo(inner.x, 10)
    expect(Number(tick.getAttribute('y1'))).toBeCloseTo(inner.y, 10)
    expect(Number(tick.getAttribute('x2'))).toBeCloseTo(outer.x, 10)
    expect(Number(tick.getAttribute('y2'))).toBeCloseTo(outer.y, 10)
    // Left of centre and just under the top of the arc.
    expect(inner.x).toBeLessThan(60)
    expect(outer.y).toBeCloseTo(1.42, 2)
  })
  test('null value prints a dash', () => {
    render(gauge(metric({ you: null })))
    expect(screen.getByText('–')).toBeTruthy()
  })
  test('out of range value prints the real number', () => {
    render(gauge(metric({ you: 130 })))
    expect(screen.getByText('130.0%')).toBeTruthy()
  })
  test('labelled image and export block', () => {
    const { container } = render(gauge(metric()))
    const svg = container.querySelector('svg[role="img"]')
    expect(svg?.getAttribute('aria-label')).toBe('ChatGPT: Visibility 42.3%')
    expect(container.querySelectorAll('[data-export-block]')).toHaveLength(1)
  })
})

describe('ModelGauge fill arc', () => {
  // The gauge's own geometry: angle = -90 + v / 100 * 180 on a 50-radius arc centred at (60, 60).
  const at = (v: number) => {
    const rad = ((-90 + (v / 100) * 180) * Math.PI) / 180
    return { x: 60 + 50 * Math.sin(rad), y: 60 - 50 * Math.cos(rad) }
  }
  const fillOf = (you: number) => {
    const paths = render(gauge(metric({ you }))).container.querySelectorAll('path:not([data-fill-start])')
    expect(paths).toHaveLength(2)
    const fill = paths[1]
    const nums = fill.getAttribute('d')!.trim().split(/\s+/).slice(-2).map(Number)
    return { end: { x: nums[0], y: nums[1] }, stroke: fill.getAttribute('stroke') }
  }
  test.each([25, 50, 80])('a %s%% value ends the fill on the arc at its own angle, in the model colour', (v) => {
    const { end, stroke } = fillOf(v)
    expect(end.x).toBeCloseTo(at(v).x, 6)
    expect(end.y).toBeCloseTo(at(v).y, 6)
    expect(stroke).toBe(MODEL_COLORS.ChatGPT)
  })
  test('a value over 100% ends the fill at the end of the arc', () => {
    const { end } = fillOf(130)
    expect(end.x).toBeCloseTo(110, 6)
    expect(end.y).toBeCloseTo(60, 6)
  })
})

// Thomas, PR #589: a round cap runs strokeWidth / 2 past the path's end (5.7 degrees on this 50-radius arc, about 3.2
// points), so a value just under the competitor average was drawn past its tick. The drawn end is the path end plus the
// cap's overhang; it must stay before the tick.
describe('ModelGauge fill end against the competitor tick', () => {
  const angleOf = (x: number, y: number) => (Math.atan2(x - 60, 60 - y) * 180) / Math.PI
  test('the fill path has a butt cap; the track may stay round', () => {
    const paths = render(gauge(metric())).container.querySelectorAll('path')
    expect(paths[0].getAttribute('stroke-linecap')).toBe('round')
    expect(paths[1].getAttribute('stroke-linecap')).toBe('butt')
  })
  test('1.75 against an average of 3.51 (Renaissance Gemini share of voice) is drawn before the tick', () => {
    const { container } = render(gauge(metric({ you: 1.75, competitorAvg: 3.51 })))
    const fill = container.querySelectorAll('path')[1]
    const [x, y] = fill.getAttribute('d')!.trim().split(/\s+/).slice(-2).map(Number)
    const width = Number(fill.getAttribute('stroke-width'))
    const overhang = fill.getAttribute('stroke-linecap') === 'butt' ? 0 : ((width / 2 / 50) * 180) / Math.PI
    const drawnEnd = angleOf(x, y) + overhang
    const tick = container.querySelector('[data-tick]')!
    const tickAngle = angleOf(Number(tick.getAttribute('x1')), Number(tick.getAttribute('y1')))
    const tickHalfWidth = ((Number(tick.getAttribute('stroke-width')) / 2 / 50) * 180) / Math.PI
    expect(drawnEnd).toBeLessThan(tickAngle - tickHalfWidth)
  })
})

// Melena, 16 Dec 2026: the track's round end showed as a grey stub under the start of the fill.
describe('ModelGauge fill at the full arc', () => {
  test.each([[99.9, 'butt'], [100, 'round'], [130, 'round']])('at %s%% the value end is %s, so a full gauge covers the track\'s round end', (you, cap) => {
    const fill = render(gauge(metric({ you }))).container.querySelectorAll('path')[1]
    expect(fill.getAttribute('stroke-linecap')).toBe(cap)
  })
})

describe('ModelGauge fill start', () => {
  const startOf = (over: Partial<ModelMetricV2>) => render(gauge(metric(over))).container.querySelector('[data-fill-start]')
  test.each([0.5, 17.3, 100, 130])('at %s%% the fill covers the track\'s round start, in the model colour', (you) => {
    const start = startOf({ you })!
    expect(start.getAttribute('fill')).toBe(MODEL_COLORS.ChatGPT)
    // The half disc under the arc's start, (10, 60), as wide as the track. It never rises over the start line, so it can't
    // draw a small value past its place.
    expect(start.getAttribute('d')).toBe('M 5 60 A 5 5 0 0 0 15 60 Z')
  })
  test.each([0, -5, null])('at %s nothing is filled, so the track keeps its own start', (you) => {
    expect(startOf({ you })).toBeNull()
  })
})
