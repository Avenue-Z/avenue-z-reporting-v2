import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0): give it a size, as graphs.test.tsx does.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return { ...actual, ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 600, height: 260 }) }
})
import type { Trend } from '@/lib/organic-social/aeo-informed/trend'
import { CHART_COLORS } from '@/lib/constants'
import { AeoTrendChart, LINE_STYLE, trendRows, trendSummary, weekLabel } from './trend-chart'
import { NO_SOURCE_DATA, TREND } from './copy'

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
  it('one legend entry per brand, the client first', () => {
    render(<AeoTrendChart trend={TREND_DATA} />)
    expect(within(screen.getByRole('list', { name: 'Brands in the chart' })).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Example', 'Acme', 'Globex'])
  })
  it('a spoken summary: each brand\'s first and last week with a value', () => {
    expect(trendSummary(TREND_DATA)).toBe(
      'Example: 7.5% in the week of Nov 1, 5.1% in the week of Nov 29. Acme: 2.0% in the week of Nov 1, 0% in the week of Nov 29. Globex: <0.1% in the week of Nov 29.',
    )
    render(<AeoTrendChart trend={TREND_DATA} />)
    expect(screen.getByText(trendSummary(TREND_DATA)).className).toContain('sr-only')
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
  it('six looks, no two with the same color or the same dashes: the client solid, thicker and brand green, competitors from the shared palette', () => {
    expect(LINE_STYLE).toHaveLength(6)
    expect(LINE_STYLE[0]).toEqual({ color: 'var(--color-brand-green)', width: 3, dash: undefined })
    expect(LINE_STYLE.slice(1).map((l) => l.color)).toEqual([CHART_COLORS.ga4, CHART_COLORS.organicSocial, CHART_COLORS.blended, CHART_COLORS.metaAds, CHART_COLORS.neutral])
    expect(new Set(LINE_STYLE.map((l) => l.dash)).size).toBe(6)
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
    expect(screen.queryByRole('list', { name: 'Brands in the chart' })).toBeNull()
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
