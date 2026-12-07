import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { BrandRanking, ProfoundOverview } from '@/lib/profound/client'

/**
 * PR #624 review, round 3 (Thomas): each window is its own top 2,000 by visibility, so a brand can be in today's
 * page and below the cap in the prior window. Its changes are unknown, not 0, so every place that shows one of them
 * shows a dash ("No comparison data") instead of a measured-looking +0.0.
 */
const h = vi.hoisted(() => ({ overview: null as unknown, prompt: '' }))
vi.mock('@/lib/profound/client', async (orig) => ({
  ...(await orig<object>()),
  getProfoundOverview: vi.fn(async () => h.overview),
}))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/glean', () => ({
  gleanChat: vi.fn(async (prompt: string) => {
    h.prompt = prompt
    return '{"synopsis":"s","actions":["a"]}'
  }),
}))

import { BrandRankingsTable } from './brand-rankings-table'
import { ProfoundAIReport } from './index'
import { PEEC_PARTS } from '../peec-ai/parts/registry'
import { FIXTURE_PEEC_CTX } from '../peec-ai/parts/__fixtures__/peec-ctx'
import type { PeecCtx } from '../peec-ai/ctx'
import { getOverviewSynopsis } from '@/lib/peec/synopsis'

const ranking = (over: Partial<BrandRanking>): BrandRanking => ({
  rank: 1, name: 'Brand', visibility: 18, visibilityDelta: 0, sov: 2, sovDelta: 0, sentiment: 0, sentimentDelta: 0,
  position: 3.5, positionDelta: 0, isYou: true, ...over,
})
const NO_PRIOR = ranking({ hasPrior: false })
const MEASURED = ranking({ name: 'Rival', isYou: false, rank: 2, visibilityDelta: 8, sovDelta: 1, positionDelta: -0.5, hasPrior: true })
const draw = (el: ReactElement) => render(<TooltipProvider>{el}</TooltipProvider>).container
const noComparison = (c: HTMLElement) => Array.from(c.querySelectorAll('[title="No comparison data"]'))

describe('Profound brand rankings table', () => {
  it('shows a dash for each change of a brand with no prior row, and the measured changes of the others', () => {
    const c = draw(<BrandRankingsTable rankings={[NO_PRIOR, MEASURED]} />)
    const [youRow, rivalRow] = Array.from(c.querySelectorAll('tbody tr'))
    expect(noComparison(youRow as HTMLElement).map((e) => e.textContent)).toEqual(['–', '–', '–'])
    expect(youRow.textContent).not.toContain('+0.0')
    expect(noComparison(rivalRow as HTMLElement)).toHaveLength(0)
    expect(rivalRow.textContent).toContain('+8.0')
    expect(rivalRow.textContent).toContain('-0.5')
  })

  it('a row without the field (a cache entry written before it) keeps its change', () => {
    const old: BrandRanking = { ...MEASURED }
    delete old.hasPrior
    const c = draw(<BrandRankingsTable rankings={[old]} />)
    expect(noComparison(c)).toHaveLength(0)
    expect(c.textContent).toContain('+8.0')
  })

  it('Show deltas off still hides every change', () => {
    const c = draw(<BrandRankingsTable rankings={[NO_PRIOR, MEASURED]} showDeltas={false} />)
    expect(noComparison(c)).toHaveLength(0)
    expect(c.textContent).not.toContain('+8.0')
  })
})

describe('AEO Overview v1 Snapshot KPIs on Profound', () => {
  const kpis = (you: PeecCtx['you']) => {
    const part = PEEC_PARTS['kpi-cards'][1]
    return draw(part.render({ ...FIXTURE_PEEC_CTX, you }, { id: 'kpi-cards', version: 1, label: 'Snapshot KPIs' }) as ReactElement)
  }

  it('the Visibility card shows a dash, not ↑ 0.0%, when the client has no prior row', () => {
    const c = kpis(NO_PRIOR as PeecCtx['you'])
    const [visibility] = Array.from(c.querySelectorAll('[data-export-block] > div'))
    expect(noComparison(visibility as HTMLElement).map((e) => e.textContent)).toEqual(['– No comparison data'])
    expect(visibility.textContent).not.toContain('0.0%')
  })

  it('the Visibility card keeps its measured change otherwise', () => {
    const c = kpis({ ...MEASURED, isYou: true } as PeecCtx['you'])
    const [visibility] = Array.from(c.querySelectorAll('[data-export-block] > div'))
    expect(noComparison(visibility as HTMLElement)).toHaveLength(0)
    expect(visibility.textContent).toContain('↑ 8.0%')
  })
})

describe('Profound report KPI cards', () => {
  const overview = (you: BrandRanking): ProfoundOverview => ({
    brandRankings: [you],
    competitorAverages: { visibility: 10, sov: 1, sentiment: 0, position: 4 },
  } as unknown as ProfoundOverview)

  it('Visibility, Share of Voice and Position each show a dash when the client has no prior row', async () => {
    h.overview = { ...overview(NO_PRIOR), topDomains: [], llmBreakdown: [], dailyVisibility: [], trackedPrompts: [] }
    const el = await ProfoundAIReport({ clientSlug: 'c', dateRange: 'last_30_days' })
    const cards = (el as ReactElement<{ children: ReactElement[] }>).props.children[1] as ReactElement
    const c = draw(cards)
    expect(noComparison(c).map((e) => e.textContent)).toEqual(Array(3).fill('– No comparison data'))
    expect(c.textContent).not.toContain('vs previous period')
  })
})

describe('Overview synopsis prompt', () => {
  const data = (you: BrandRanking) => ({
    brandRankings: [you], topDomains: [], totalCitations: 0, totalCitationsPrior: 0, yourBrandCitations: 0,
    yourBrandCitationsPrior: 0, trackedPrompts: [], llmBreakdown: [],
    competitorAverages: { visibility: 10, sov: 1, sentiment: 0, position: 4 },
  }) as unknown as ProfoundOverview

  it('gives the visibility change as n/a, not +0.0pp, when the client has no prior row', async () => {
    await getOverviewSynopsis('c-no-prior', 'last_30_days', 'profound', data(NO_PRIOR), null)
    expect(h.prompt).toContain('- Visibility: 18.0% (vs prior period: n/a)')
  })

  it('keeps the measured change otherwise', async () => {
    await getOverviewSynopsis('c-measured', 'last_30_days', 'profound', data({ ...MEASURED, isYou: true }), null)
    expect(h.prompt).toContain('- Visibility: 18.0% (vs prior period: +8.0pp)')
  })
})
