import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0): give it a size, as graphs.test.tsx does.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return { ...actual, ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 600, height: 260 }) }
})
import type { Trend } from '@/lib/organic-social/aeo-informed/trend'
import { CHART_COLORS } from '@/lib/constants'
import { ExportModeProvider } from '@/components/export/export-mode'
import { AeoTrendChart, axisPct, axisTicks, LINE_COLORS, trendRows, trendScale, trendSummary, weekLabel } from './trend-chart'
import { NO_SOURCE_DATA, TREND, zoomText } from './copy'

const week = (start: string, end: string, partial = false) => ({ start, end, partial })
const TREND_DATA: Trend = {
  weeks: [week('2026-11-01', '2026-11-07'), week('2026-11-08', '2026-11-14'), week('2026-11-29', '2026-12-05', true)],
  series: [
    { brandId: 'own', name: 'Example', isOwn: true, values: [0.0754, 0.0601, 0.051] },
    { brandId: 'a', name: 'Acme', isOwn: false, values: [0.02, null, 0] },
    { brandId: 'g', name: 'Globex', isOwn: false, values: [null, null, 0.0004] },
  ],
}
const nothing: Trend = { weeks: TREND_DATA.weeks, series: [{ brandId: 'own', name: 'Example', isOwn: true, values: [null, null, null] }] }

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, C1 to C7.
describe('what the chart says', () => {
  it('its title, line, note and tooltip', () => {
    render(<AeoTrendChart trend={TREND_DATA} />)
    expect(screen.getByRole('heading', { name: new RegExp(`^${TREND.title.replace('.', '\\.')}`) })).toBeTruthy()
    for (const t of [TREND.line, TREND.note, TREND.tooltip]) expect(screen.getAllByText(t).length).toBeGreaterThan(0)
  })
  it('a pill per brand, the client first, each with its latest week that has a value', () => {
    render(<AeoTrendChart trend={TREND_DATA} />)
    const pills = within(screen.getByRole('group', { name: 'Brands in the chart' })).getAllByRole('button')
    expect(pills.map((l) => l.textContent)).toEqual(['Example 5.1%', 'Acme 0%', 'Globex <0.1%'])
    expect(pills.every((l) => l.getAttribute('aria-pressed') === 'true')).toBe(true)
  })
  it('a spoken summary: each brand\'s first and last week with a value', () => {
    expect(trendSummary(TREND_DATA)).toBe(
      'Example: 7.5% in the week of Nov 1, 5.1% in the week of Nov 29. Acme: 2.0% in the week of Nov 1, 0% in the week of Nov 29. Globex: <0.1% in the week of Nov 29.',
    )
    render(<AeoTrendChart trend={TREND_DATA} />)
    expect(screen.getByText(trendSummary(TREND_DATA)).className).toContain('sr-only')
  })
  it('the spoken summary stays inside its card, or the browser window gets a second scrollbar', () => {
    render(<AeoTrendChart trend={TREND_DATA} />)
    // sr-only is position: absolute, so without a positioned card around it the summary escapes the page's own scroll area (seen 2026-12-28).
    expect(screen.getByText(trendSummary(TREND_DATA)).parentElement!.classList.contains('relative')).toBe(true)
  })
  it('a brand with no value at all is said to have none', () => expect(trendSummary(nothing)).toBe('Example: No source data.'))
  it('the tooltip names a week, and says when it has not finished', () => {
    expect(weekLabel(TREND_DATA, '2026-11-08')).toBe('Week of Nov 8')
    expect(weekLabel(TREND_DATA, '2026-11-29')).toBe('Week of Nov 29 (partial week)')
  })
})

describe('the lines', () => {
  it('one row per week, a value per brand, an empty week a gap', () => {
    expect(trendRows(TREND_DATA)).toEqual([
      { week: '2026-11-01', s0: 0.0754, s1: 0.02, s2: null }, { week: '2026-11-08', s0: 0.0601, s1: null, s2: null }, { week: '2026-11-29', s0: 0.051, s1: 0, s2: 0.0004 },
    ])
  })
  it('six colors from the shared palette, no two the same, the client in the cyan every Organic Social graph leads with', () => {
    expect(LINE_COLORS).toEqual([CHART_COLORS.primary, CHART_COLORS.email, CHART_COLORS.organicSocial, CHART_COLORS.ga4, CHART_COLORS.neutral, CHART_COLORS.metaAds])
    expect(new Set(LINE_COLORS).size).toBe(6)
  })
  it('every line is solid, as on the other Organic Social graphs, and only the client has the fill', () => {
    const { container } = render(<AeoTrendChart trend={TREND_DATA} />)
    expect(container.querySelectorAll('.recharts-line-curve[stroke-dasharray="8 4"], .recharts-line-curve[stroke-dasharray="2 3"]')).toHaveLength(0)
    expect(container.querySelectorAll('.recharts-area')).toHaveLength(1)
  })
  it('a pill takes its line off the graph and puts it back, so the small lines can be read on their own scale', () => {
    const { container } = render(<AeoTrendChart trend={TREND_DATA} />)
    const top = () => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].at(-1)!.textContent
    const before = top()
    const own = screen.getByRole('button', { name: /^Example/ })
    fireEvent.click(own)
    expect(own.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2)
    expect(container.querySelectorAll('.recharts-area')).toHaveLength(0)
    expect(parseFloat(top()!)).toBeLessThan(parseFloat(before!))
    fireEvent.click(own)
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(3)
    expect(top()).toBe(before)
  })
  it('the axis names small shares apart, so a zoomed scale never repeats a label', () => {
    expect([0, 0.0001, 0.0005, 0.001, 0.02, 0.1].map(axisPct)).toEqual(['0%', '0.01%', '0.05%', '0.1%', '2%', '10%'])
  })
  const LOW: Trend = { ...TREND_DATA, series: [TREND_DATA.series[0], { ...TREND_DATA.series[1], values: [0, 0.0005, 0.0034] }, TREND_DATA.series[2]] }
  const ticksOf = (c: HTMLElement) => [...c.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((t) => t.textContent)
  it('competitors too low to read beside the client: one graph, its lower part zoomed in on them, the split marked', () => {
    const { container } = render(<AeoTrendChart trend={LOW} />)
    expect(container.querySelectorAll('.recharts-surface')).toHaveLength(1)
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(3)
    expect(ticksOf(container)).toEqual(['0%', '0.1%', '0.2%', '0.3%', '0.4%', '2%', '4%', '6%', '8%'])
    expect(container.textContent).toContain(zoomText('0.4%'))
  })
  it('one plain scale when the competitors read well, when they are all at zero, or when the client is off', () => {
    const plain = (t: Trend) => { const { container, unmount } = render(<AeoTrendChart trend={t} />); const x = [ticksOf(container), /Zoomed in/.test(container.textContent!)]; unmount(); return x }
    expect(plain(TREND_DATA)).toEqual([['0%', '2%', '4%', '6%', '8%'], false])
    expect(plain({ ...LOW, series: LOW.series.map((x) => (x.isOwn ? x : { ...x, values: [0, 0, null] })) })).toEqual([['0%', '2%', '4%', '6%', '8%'], false])
    const { container } = render(<AeoTrendChart trend={LOW} />)
    fireEvent.click(within(container).getByRole('button', { name: /^Example/ }))
    expect([ticksOf(container), /Zoomed in/.test(container.textContent!)]).toEqual([['0%', '0.1%', '0.2%', '0.3%', '0.4%'], false])
  })
  it('a split scale keeps every value in order, joins at the split, and gives back the real value', () => {
    const x = trendScale(0.0754, 0.0034)
    expect(x.split).toBe(0.004)
    const at = [0, 0.0005, 0.0034, 0.004, 0.0601, 0.0754, 0.08].map(x.place)
    expect([...at].sort((p, q) => p - q)).toEqual(at)
    expect([at[0], at[3], at.at(-1)]).toEqual([0, 0.5, 1])
    for (const v of [0, 0.0005, 0.0034, 0.004, 0.0601, 0.08]) expect(x.value(x.place(v))).toBeCloseTo(v, 10)
    // A mark too close to the split would sit on its label.
    expect(trendScale(0.0754, 0.015).ticks.map(axisPct)).toEqual(['0%', '0.5%', '1%', '1.5%', '4%', '6%', '8%'])
  })
  it('the scale has round steps at any size, from 0 to the first step at or over the highest line', () => {
    expect(axisTicks(0.0754).map(axisPct)).toEqual(['0%', '2%', '4%', '6%', '8%'])
    expect(axisTicks(0.0034).map(axisPct)).toEqual(['0%', '0.1%', '0.2%', '0.3%', '0.4%'])
    expect(axisTicks(0.0005).map(axisPct)).toEqual(['0%', '0.02%', '0.04%', '0.06%'])
    expect(axisTicks(0.93).map(axisPct)).toEqual(['0%', '25%', '50%', '75%', '100%'])
    expect(axisTicks(0).map(axisPct)).toEqual(['0%', '1%'])
  })
  it('the PDF has a key in place of the pills, with every brand drawn', () => {
    const { container } = render(<ExportModeProvider><AeoTrendChart trend={TREND_DATA} /></ExportModeProvider>)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    for (const t of ['Example 5.1%', 'Acme 0%', 'Globex <0.1%']) expect(container.textContent).toContain(t)
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(3)
  })
  it('draws a line per brand', () => {
    const { container } = render(<AeoTrendChart trend={TREND_DATA} />)
    expect(container.querySelectorAll('.recharts-line').length).toBe(3)
  })
  it('a week with no week beside it is a dot, since a line needs two', () => {
    const one: Trend = { weeks: TREND_DATA.weeks.slice(0, 1), series: TREND_DATA.series.slice(0, 2).map((s) => ({ ...s, values: s.values.slice(0, 1) })) }
    expect(render(<AeoTrendChart trend={one} />).container.querySelectorAll('[data-lone-week]')).toHaveLength(2)
    expect(render(<AeoTrendChart trend={{ ...TREND_DATA, series: [TREND_DATA.series[0]] }} />).container.querySelectorAll('[data-lone-week]')).toHaveLength(0)
  })
  it('no source data when no brand has a value, and no legend', () => {
    render(<AeoTrendChart trend={nothing} />)
    expect(screen.getByText(NO_SOURCE_DATA)).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Brands in the chart' })).toBeNull()
  })
})

describe('notes and what sits under it', () => {
  it('draws an approved note on its week, and drops one on a week the chart does not draw', () => {
    const { container } = render(<AeoTrendChart trend={TREND_DATA} marks={[{ week: '2026-11-08', label: '1', text: 'A note' }, { week: '2026-10-04', label: '2', text: 'Off the chart' }]} />)
    expect(container.querySelectorAll('[data-note-mark]')).toHaveLength(1)
    expect(container.textContent).toContain('1. A note')
    expect(container.textContent).not.toContain('Off the chart')
  })
  it('the chart and what sits under it are one block in the PDF', () => {
    const { container } = render(<AeoTrendChart trend={TREND_DATA} below={<p>Analysis here</p>} />)
    const blocks = container.querySelectorAll('[data-export-block]')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].textContent).toContain('Analysis here')
    expect(blocks[0].textContent).toContain(TREND.title)
  })
})
