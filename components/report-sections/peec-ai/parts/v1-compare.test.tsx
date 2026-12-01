import { beforeEach, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { findElements } from '@/lib/test-utils/element-tree'

vi.mock('@/lib/peec/coverage-projection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/peec/coverage-projection')>()
  return { ...actual, getCoverageProjection: vi.fn(async () => actual.EMPTY_COVERAGE_PROJECTION) }
})
vi.mock('@/lib/peec/url-citations', () => ({ getUrlCitations: vi.fn(async () => []) }))

import { getCoverageProjection } from '@/lib/peec/coverage-projection'
import { getUrlCitations } from '@/lib/peec/url-citations'
import { PEEC_PARTS } from './registry'
import { FIXTURE_PEEC_CTX } from './__fixtures__/peec-ctx'
import { CompetitorVisibilitySection } from './competitor-visibility'
import { CompetitorGapsSection } from './competitor-gaps'
import { winnersLosersDeltaTooltip } from '../winners-losers-cards'
import type { PeecCtx } from '../ctx'
import type { PeecOverview } from '@/lib/peec/client'
import type { BrandRanking as ProfoundBrandRanking } from '@/lib/profound/client'
import { BrandRankingsTable as ProfoundBrandRankingsTable } from '../../profound-ai/brand-rankings-table'

/**
 * PR 532 review, finding 3: one fetch feeds every part, so on a v2 page the v1 parts must label their changes by the
 * selected comparison and hide them when Show deltas is off. With the v1 defaults (previous_period, deltas on) their
 * output is exactly what it was: the goldens hold the markup, and the tooltip strings are pinned here.
 */
const nameOf = (t: unknown) => (typeof t === 'function' ? (t as { name: string }).name : String(t))
const resolvedOf = (id: string) => ({ id, version: 1, label: PEEC_PARTS[id][1].defaultLabel })
const part = (id: string, ctx: PeecCtx) => PEEC_PARTS[id][1].render(ctx, resolvedOf(id)) as ReactElement<Record<string, unknown>>
const draw = (id: string, ctx: PeecCtx) => render(<TooltipProvider>{part(id, ctx)}</TooltipProvider>).container
const YOY: PeecCtx = { ...FIXTURE_PEEC_CTX, compare: 'previous_year' }
const OFF: PeecCtx = { ...FIXTURE_PEEC_CTX, compare: 'previous_year', showDeltas: false }
const kpiCards = (ctx: PeecCtx) => findElements(part('kpi-cards', ctx), (e) => nameOf(e.type) === 'KpiCard')

beforeEach(() => {
  vi.mocked(getCoverageProjection).mockClear()
  vi.mocked(getUrlCitations).mockClear()
})

test('kpi-cards with the v1 defaults: every change line and tooltip is exactly as before', () => {
  const ctx = FIXTURE_PEEC_CTX
  expect(draw('kpi-cards', ctx).textContent).toContain('% vs previous period')
  expect(kpiCards(ctx).map((c) => c.props.tooltip)).toEqual([
    `${ctx.DEF.visibility.text} (${ctx.label}.) Shown for the selected date range vs. the previous period. Competitor avg is the mean across all tracked brands for that range.`,
    `Share of total tracked-domain citations attributed to your brand's own domain in the selected date range vs. the previous period. Sourced from ${ctx.label}.`,
    'Sessions from AI referrers (ChatGPT, Perplexity, Gemini, etc.) tracked in GA4. Selected date range vs. the previous period.',
  ])
})

test('kpi-cards on Previous Year say so, in the change lines and the tooltips', () => {
  const text = draw('kpi-cards', YOY).textContent ?? ''
  expect(text).toContain('% vs same period last year')
  expect(text).not.toContain('vs previous period')
  for (const c of kpiCards(YOY)) {
    expect(c.props.tooltip).toContain('vs. the same period last year')
    expect(c.props.tooltip).not.toContain('previous period')
  }
})

test('kpi-cards with Show deltas off print no change line', () => {
  const text = draw('kpi-cards', OFF).textContent ?? ''
  expect(text).not.toMatch(/vs (previous period|same period last year)/)
  expect(text).not.toMatch(/[↑↓]/)
  for (const c of kpiCards(OFF)) expect(c.props.delta).toBeUndefined()
})

test('kpi-cards on No Comparison print no change line and no comparison in the tooltips', () => {
  const none: PeecCtx = { ...FIXTURE_PEEC_CTX, compare: 'none', showDeltas: false }
  expect(draw('kpi-cards', none).textContent).not.toMatch(/[↑↓]/)
  for (const c of kpiCards(none)) expect(c.props.tooltip).not.toMatch(/vs\. the/)
})

test('winners-losers: the Delta tooltip follows the comparison, and the column goes with Show deltas off', () => {
  expect(winnersLosersDeltaTooltip('previous_period')).toBe(
    'Change in your brand\'s average rank position for each prompt over the period vs. the previous period of equal length. Positive means you moved up.')
  expect(winnersLosersDeltaTooltip('previous_year')).toBe(
    'Change in your brand\'s average rank position for each prompt over the period vs. the same period last year. Positive means you moved up.')
  expect(part('winners-losers', YOY).props).toMatchObject({ compare: 'previous_year', showDeltas: true })
  const on = draw('winners-losers', FIXTURE_PEEC_CTX)
  expect(on.textContent).toContain('Delta')
  const off = draw('winners-losers', OFF)
  expect(off.textContent).not.toContain('Delta')
  // Rank stays; only the change goes.
  expect(off.textContent).toContain('#')
  expect(off.textContent).not.toMatch(/[+-]\d/)
})

test('Profound brand table drops its change figures with Show deltas off (PR 532 round 2)', () => {
  const rankings: ProfoundBrandRanking[] = [
    { rank: 1, name: 'You', visibility: 42.5, visibilityDelta: 3.2, sov: 12.1, sovDelta: -1.4, sentiment: 61, sentimentDelta: 2.5,
      position: 2.3, positionDelta: -0.6, isYou: true },
    { rank: 2, name: 'Rival', visibility: 30.1, visibilityDelta: -2.2, sov: 9.8, sovDelta: 0.7, sentiment: 55, sentimentDelta: -1.1,
      position: 3.1, positionDelta: 0.4 },
  ]
  const table = (showDeltas?: boolean) =>
    render(<TooltipProvider><ProfoundBrandRankingsTable rankings={rankings} showDeltas={showDeltas} /></TooltipProvider>).container.textContent ?? ''
  const on = table()
  // Visibility, share of voice and position (PR 532 round 3) each print their change.
  for (const d of ['+3.2', '-1.4', '-0.6', '+0.4']) expect(on).toContain(d)
  const off = table(false)
  expect(off).toContain('42.5%')
  for (const d of ['+3.2', '-1.4', '-2.2', '+0.7', '-0.6', '+0.4']) expect(off).not.toContain(d)
})

test('brand-rankings and domains-row tables drop their change figures with Show deltas off', () => {
  expect(part('brand-rankings', FIXTURE_PEEC_CTX).props.showDeltas).toBe(true)
  expect(part('brand-rankings', OFF).props.showDeltas).toBe(false)
  const ranksOn = draw('brand-rankings', FIXTURE_PEEC_CTX).textContent ?? ''
  const ranksOff = draw('brand-rankings', OFF).textContent ?? ''
  expect(ranksOn).toMatch(/%[+-]\d/)
  expect(ranksOff).not.toMatch(/%[+-]\d/)
  const domains = findElements(part('domains-row', OFF), (e) => e.props.domains !== undefined)
  expect(domains).toHaveLength(1)
  expect(domains[0].props.showDeltas).toBe(false)
})

test('competitor-visibility and competitor-gaps skip their prior fetch and show no change with Show deltas off', async () => {
  const data = FIXTURE_PEEC_CTX.data as PeecOverview
  await CompetitorVisibilitySection({ clientSlug: 'c', dateRange: 'last_30_days', data, models: null, showDeltas: false })
  expect(getCoverageProjection).toHaveBeenCalledTimes(1)
  vi.mocked(getCoverageProjection).mockClear()
  await CompetitorVisibilitySection({ clientSlug: 'c', dateRange: 'last_30_days', data, models: null, showDeltas: true })
  expect(getCoverageProjection).toHaveBeenCalledTimes(2)

  await CompetitorGapsSection({ clientSlug: 'c', dateRange: 'last_30_days', modelActive: false, audience: 'internal', trackedPrompts: [], showDeltas: false })
  expect(getUrlCitations).toHaveBeenCalledTimes(1)
  vi.mocked(getUrlCitations).mockClear()
  await CompetitorGapsSection({ clientSlug: 'c', dateRange: 'last_30_days', modelActive: false, audience: 'internal', trackedPrompts: [], showDeltas: true })
  expect(getUrlCitations).toHaveBeenCalledTimes(2)

  // The parts hand the switch on.
  const vis = findElements(part('competitor-visibility', OFF), (e) => nameOf(e.type) === 'CompetitorVisibilitySection')
  const gaps = findElements(part('competitor-gaps', OFF), (e) => nameOf(e.type) === 'CompetitorGapsSection')
  expect(vis[0].props.showDeltas).toBe(false)
  expect(gaps[0].props.showDeltas).toBe(false)
})
