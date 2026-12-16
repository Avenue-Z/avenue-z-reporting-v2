import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { overviewCompare } from './compare'
import { deriveCompareRange, parseDateRange } from '@/lib/ga4/client'
import { AI_SOURCE_FILTER } from '@/lib/ga4/ai-kpis'
import type { KpiInputs } from '../ctx'
import { PEEC_V2_DEADLINE_MS } from '@/lib/peec/visibility-v2'
import { AEO_OVERVIEW_V2_TEMPLATE, PEEC_TEMPLATE } from '../template'

const getPeecOverview = vi.fn()
const getProfoundOverview = vi.fn()
const ga4Query = vi.fn()
const getProfoundSentimentKpi = vi.fn()
const getVisibilityV2 = vi.fn()

// Per-slug client rows, so a case that times out and keeps running can never read another case's config.
const clients: Record<string, { section?: Record<string, unknown>; profoundCategoryId?: string | null }> = {}

vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async (slug: string) => ({
    slug,
    peecCustomerProjectId: 'p',
    profoundCategoryId: clients[slug]?.profoundCategoryId === undefined ? 'pc' : clients[slug].profoundCategoryId,
    ga4PropertyId: 'g',
    ga4Config: null,
    reportSectionConfig: { 'peec-ai': clients[slug]?.section ?? {} },
  })),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: (...a: unknown[]) => getPeecOverview(...a) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: (...a: unknown[]) => getProfoundOverview(...a) }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: (...a: unknown[]) => getProfoundSentimentKpi(...a) }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: (...a: unknown[]) => getVisibilityV2(...a) }))
vi.mock('@/lib/ga4/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ga4/client')>()
  return { ...actual, ga4Query: (...a: unknown[]) => ga4Query(...a) }
})

type Report = typeof import('../index').PeecAIReport
/** The rank tile's wait limit and the rule that picks it, read from the report module in beforeAll. */
let RANK_TILE_WAIT_MS: number
let rankTileWaitMs: typeof import('../index').rankTileWaitMs

// PR 532 review, finding 4: the report is imported once per layout, in beforeAll with its own limit, so no case pays
// the cold import against the test timeout. Each case also uses its own client slug and reads only its own calls, so
// a case that times out and keeps running can never land its calls in the next case's assertions.
let v1: Report
let v2: Report
/** A v2 map that contains the KPI strip; the client pins it with versions: { 'kpi-cards': 2 }. */
let v2Kpi: Report
beforeAll(async () => {
  vi.resetModules()
  v1 = (await import('../index')).PeecAIReport
  vi.resetModules()
  vi.doMock('./sections', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./sections')>()
    return { ...actual, V2_PART_SECTIONS: { 'footer@1': '05' } }
  })
  v2 = (await import('../index')).PeecAIReport
  vi.resetModules()
  vi.doMock('./sections', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./sections')>()
    return { ...actual, V2_PART_SECTIONS: { 'footer@1': '05', 'kpi-cards@2': '01' } }
  })
  const kpiModule = await import('../index')
  v2Kpi = kpiModule.PeecAIReport
  RANK_TILE_WAIT_MS = kpiModule.RANK_TILE_WAIT_MS
  rankTileWaitMs = kpiModule.rankTileWaitMs
  vi.doUnmock('./sections')
}, 90_000)

const iso = (r: { startDate: string; endDate: string } | null) => `${r!.startDate},${r!.endDate}`
const callsFor = (fn: ReturnType<typeof vi.fn>, slug: string) => fn.mock.calls.filter((c) => c[0] === slug)
type Ga4Args = { clientSlug: string; dateRange: string; dimensionFilter?: unknown }
const ga4For = (slug: string) => ga4Query.mock.calls.map((c) => c[0] as Ga4Args).filter((a) => a.clientSlug === slug)
// Structural match: the report is imported after vi.resetModules, so its AI_SOURCE_FILTER is a different object.
const KPI_FILTER = JSON.stringify(AI_SOURCE_FILTER)
const kpiGa4For = (slug: string) => ga4For(slug).filter((a) => JSON.stringify(a.dimensionFilter) === KPI_FILTER)
const MAIN = iso(parseDateRange('last_30_days'))
const PRIOR = iso(deriveCompareRange('last_30_days', 'previous_period'))
const STRIP = { versions: { 'kpi-cards': 2 } }

beforeEach(() => {
  getPeecOverview.mockReset().mockResolvedValue(FIXTURE_PEEC_CTX.data)
  getProfoundOverview.mockReset().mockResolvedValue(null)
  ga4Query.mockReset().mockResolvedValue({ rows: [] })
  getProfoundSentimentKpi.mockReset().mockResolvedValue(70)
  getVisibilityV2.mockReset().mockImplementation(async (provider: string) => ({ tracked: provider }))
})

describe('PeecAIReport compare wiring', () => {
  it('v1 ignores compareRange and deltas', async () => {
    await v1({ audience: 'internal', clientSlug: 'v1-case', dateRange: 'last_30_days', compareRange: 'previous_year', deltas: 'off' })
    expect(callsFor(getPeecOverview, 'v1-case')).toEqual([['v1-case', 'last_30_days']])
    expect(callsFor(getProfoundOverview, 'v1-case')).toEqual([['v1-case', 'last_30_days']])
    expect(ga4For('v1-case')[1].dateRange).toBe(iso(deriveCompareRange('last_30_days', 'previous_period')))
  })

  it('v2 previous_year reaches both fetchers and the GA4 prior window', async () => {
    await v2({ audience: 'internal', clientSlug: 'v2-yoy', dateRange: 'last_30_days', compareRange: 'previous_year', deltas: 'off' })
    expect(callsFor(getPeecOverview, 'v2-yoy')).toEqual([['v2-yoy', 'last_30_days', 'previous_year']])
    expect(callsFor(getProfoundOverview, 'v2-yoy')).toEqual([['v2-yoy', 'last_30_days', 'previous_year']])
    expect(ga4For('v2-yoy')[1].dateRange).toBe(iso(deriveCompareRange('last_30_days', 'previous_year')))
  })

  it('v2 none fetches previous period and hides deltas', async () => {
    await v2({ audience: 'internal', clientSlug: 'v2-none', dateRange: 'last_30_days', compareRange: 'none' })
    expect(callsFor(getPeecOverview, 'v2-none')).toEqual([['v2-none', 'last_30_days']])
    expect(callsFor(getProfoundOverview, 'v2-none')).toEqual([['v2-none', 'last_30_days']])
  })
})

describe('PeecAIReport KPI requests', () => {
  it('v1 makes no KPI requests', async () => {
    // A v1 layout pins no v2 part (pinning kpi-cards@2 is what makes a layout v2).
    clients['kpi-v1'] = { section: { kpis: ['ai-sessions'] } }
    await v1({ audience: 'internal', clientSlug: 'kpi-v1', dateRange: 'last_30_days' })
    expect(ga4For('kpi-v1')).toHaveLength(2)
    expect(kpiGa4For('kpi-v1')).toHaveLength(0)
  })

  it('v2 with GA4 KPIs fetches both windows through the AI source filter', async () => {
    clients['kpi-both'] = { section: STRIP }
    await v2Kpi({ audience: 'internal', clientSlug: 'kpi-both', dateRange: 'last_30_days' })
    expect(kpiGa4For('kpi-both').map((a) => a.dateRange).sort()).toEqual([MAIN, PRIOR].sort())
  })

  it('a v2 layout without kpi-cards@2 makes no KPI requests', async () => {
    clients['kpi-nostrip'] = { section: {} }
    await v2({ audience: 'internal', clientSlug: 'kpi-nostrip', dateRange: 'last_30_days' })
    expect(ga4For('kpi-nostrip')).toHaveLength(2)
  })

  it('compare none fetches no KPI prior window', async () => {
    clients['kpi-none'] = { section: STRIP }
    await v2Kpi({ audience: 'internal', clientSlug: 'kpi-none', dateRange: 'last_30_days', compareRange: 'none' })
    expect(kpiGa4For('kpi-none').map((a) => a.dateRange)).toEqual([MAIN])
  })

  it('v2 with no GA4 KPI saved makes no KPI requests', async () => {
    clients['kpi-aeo-only'] = { section: { ...STRIP, kpis: ['visibility'] } }
    await v2Kpi({ audience: 'internal', clientSlug: 'kpi-aeo-only', dateRange: 'last_30_days' })
    expect(ga4For('kpi-aeo-only')).toHaveLength(2)
  })
})

describe('PeecAIReport Profound sentiment KPI', () => {
  type El = { props: { children?: unknown; sections?: Record<string, El>; kpi?: KpiInputs } }
  const kpiOf = (out: unknown): KpiInputs => {
    const children = (out as El).props.children as (El | false | undefined)[]
    const tabs = children.find((c): c is El => !!c && !!c.props.sections)!
    return tabs.props.sections!.peec.props.kpi!
  }

  it('v1 makes no sentiment KPI calls', async () => {
    clients['s-v1'] = { section: { kpis: ['sentiment'] } }
    const out = await v1({ audience: 'internal', clientSlug: 's-v1', dateRange: 'last_30_days' })
    expect(callsFor(getProfoundSentimentKpi, 's-v1')).toHaveLength(0)
    expect(kpiOf(out).profoundSentiment).toBeNull()
  })

  it('v2 with the default selection (no sentiment) makes no sentiment KPI calls', async () => {
    clients['s-default'] = { section: STRIP }
    await v2Kpi({ audience: 'internal', clientSlug: 's-default', dateRange: 'last_30_days' })
    expect(callsFor(getProfoundSentimentKpi, 's-default')).toHaveLength(0)
  })

  it('v2 with a saved selection without sentiment makes no sentiment KPI calls', async () => {
    clients['s-without'] = { section: { ...STRIP, kpis: ['visibility', 'ai-sessions'] } }
    await v2Kpi({ audience: 'internal', clientSlug: 's-without', dateRange: 'last_30_days' })
    expect(callsFor(getProfoundSentimentKpi, 's-without')).toHaveLength(0)
  })

  it('v2 with sentiment saved but Profound not configured makes no calls', async () => {
    clients['s-noprofound'] = { section: { ...STRIP, kpis: ['sentiment'] }, profoundCategoryId: null }
    await v2Kpi({ audience: 'internal', clientSlug: 's-noprofound', dateRange: 'last_30_days' })
    expect(callsFor(getProfoundSentimentKpi, 's-noprofound')).toHaveLength(0)
  })

  it('v2 with sentiment saved fetches both windows', async () => {
    clients['s-both'] = { section: { ...STRIP, kpis: ['sentiment'] } }
    getProfoundSentimentKpi.mockImplementation(async (_slug: string, w: string) => (w === MAIN ? 62.4 : 60.1))
    const out = await v2Kpi({ audience: 'internal', clientSlug: 's-both', dateRange: 'last_30_days' })
    expect(callsFor(getProfoundSentimentKpi, 's-both')).toEqual([['s-both', MAIN], ['s-both', PRIOR]])
    expect(kpiOf(out).profoundSentiment).toEqual({ now: 62.4, prior: 60.1 })
  })

  it('compare none fetches only the current sentiment window', async () => {
    clients['s-none'] = { section: { ...STRIP, kpis: ['sentiment'] } }
    await v2Kpi({ audience: 'internal', clientSlug: 's-none', dateRange: 'last_30_days', compareRange: 'none' })
    expect(callsFor(getProfoundSentimentKpi, 's-none')).toEqual([['s-none', MAIN]])
  })

  it('a model filter makes no sentiment calls', async () => {
    clients['s-model'] = { section: { ...STRIP, kpis: ['sentiment'] } }
    await v2Kpi({ audience: 'internal', clientSlug: 's-model', dateRange: 'last_30_days', models: ['ChatGPT'] })
    expect(callsFor(getProfoundSentimentKpi, 's-model')).toHaveLength(0)
  })

  it('a rejected side becomes null and is logged', async () => {
    clients['s-reject'] = { section: { ...STRIP, kpis: ['sentiment'] } }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    getProfoundSentimentKpi.mockImplementation(async (_slug: string, w: string) => {
      if (w === MAIN) throw new TypeError('boom')
      return 60.1
    })
    const out = await v2Kpi({ audience: 'internal', clientSlug: 's-reject', dateRange: 'last_30_days' })
    expect(kpiOf(out).profoundSentiment).toEqual({ now: null, prior: 60.1 })
    expect(err).toHaveBeenCalledWith(`[aeo-kpis] profound sentiment failed slug=s-reject window=${MAIN} error=TypeError`)
    err.mockRestore()
  })
})

// PR #642 review, round 5: the rank tile reads each provider's tracked-brand results, the ones section 02 shows, fetched
// with section 02's exact arguments so the two share one request. Since #652 the report passes the pending fetch and never
// awaits it; the tile waits behind its own Suspense boundary (kpi-cards-v2.test.tsx).
describe('PeecAIReport rank KPI tracked brands', () => {
  type El = { props: { children?: unknown; sections?: Record<string, El>; kpi?: KpiInputs } }
  const kpiOf = (out: unknown, provider: 'peec' | 'profound'): KpiInputs => {
    const children = (out as El).props.children as (El | false | undefined)[]
    const tabs = children.find((c): c is El => !!c && !!c.props.sections)!
    return tabs.props.sections![provider].props.kpi!
  }
  const RANK = { ...STRIP, kpis: ['visibility', 'visibility-rank'] }
  const trackedCalls = (slug: string) => getVisibilityV2.mock.calls.filter((c) => c[1] === slug)

  beforeEach(() => getProfoundOverview.mockResolvedValue(FIXTURE_PEEC_CTX.data))

  it('with rank saved, each provider gets its own tracked results, fetched as section 02 fetches them', async () => {
    clients['r-both'] = { section: RANK }
    const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-both', dateRange: 'last_30_days' })
    expect(trackedCalls('r-both')).toEqual([
      ['peec', 'r-both', 'last_30_days', 'previous_period'],
      ['profound', 'r-both', 'last_30_days', 'previous_period'],
    ])
    expect(await kpiOf(out, 'peec').tracked).toEqual({ status: 'ok', data: { tracked: 'peec' } })
    expect(await kpiOf(out, 'profound').tracked).toEqual({ status: 'ok', data: { tracked: 'profound' } })
  })

  it('the report returns while the tracked-brand fetch is still pending, and hands the tile that fetch (#652)', async () => {
    clients['r-hang'] = { section: RANK }
    const answers: ((v: unknown) => void)[] = []
    getVisibilityV2.mockImplementation(() => new Promise((r) => { answers.push(r) }))
    const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-hang', dateRange: 'last_30_days' })
    const pending = [kpiOf(out, 'peec').tracked, kpiOf(out, 'profound').tracked]
    for (const p of pending) expect(p).toBeInstanceOf(Promise)
    expect(answers).toHaveLength(2)
    for (const a of answers) a({ tracked: 'late' })
    for (const p of pending) expect(await p).toEqual({ status: 'ok', data: { tracked: 'late' } })
  })

  // #656 review: the export waits at most 40 s for ready (lib/export/render-pdf.ts), and a Peec pull may take up to its own
  // 60 s deadline. With no section 02 or 04 part in the layout (RANK pins only kpi-cards@2 over the v1 template), the tile
  // stops waiting at RANK_TILE_WAIT_MS and shows its unavailable state; the pull runs on.
  it('a fetch still running at RANK_TILE_WAIT_MS settles the tile to its error state, and is logged', async () => {
    clients['r-slow'] = { section: RANK }
    getVisibilityV2.mockImplementation(() => new Promise(() => {}))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-slow', dateRange: 'last_30_days' })
      const pending = kpiOf(out, 'peec').tracked as Promise<unknown>
      let settled: unknown = 'pending'
      void pending.then((v) => { settled = v })
      await vi.advanceTimersByTimeAsync(RANK_TILE_WAIT_MS - 1)
      expect(settled).toBe('pending')
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toEqual({ status: 'error' })
      expect(err).toHaveBeenCalledWith(`[aeo-kpis] peec tracked brands not in after ${RANK_TILE_WAIT_MS}ms slug=r-slow range=last_30_days`)
    } finally {
      vi.useRealTimers()
      err.mockRestore()
    }
  })

  it('a fetch that answers in time clears the wait, so nothing fires later', async () => {
    clients['r-quick'] = { section: RANK }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-quick', dateRange: 'last_30_days' })
      expect(await kpiOf(out, 'peec').tracked).toEqual({ status: 'ok', data: { tracked: 'peec' } })
      await vi.advanceTimersByTimeAsync(RANK_TILE_WAIT_MS)
      expect(err).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      err.mockRestore()
    }
  })

  // #656 review, second pass: when section 02 or 04 awaits the same pull, the export waits for it anyway, so the tile
  // follows the pull up to its deadline rather than dropping out of a PDF that does come out.
  const SHARED = { ...RANK, versions: { 'kpi-cards': 2, 'brand-rankings': 2 } }

  it('with section 02 in the layout, a pull that answers at 35 s fills the tile', async () => {
    clients['r-shared-35'] = { section: SHARED }
    getVisibilityV2.mockImplementation((provider: string) => new Promise((r) => setTimeout(() => r({ tracked: provider }), 35_000)))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-shared-35', dateRange: 'last_30_days' })
      let settled: unknown = 'pending'
      void (kpiOf(out, 'peec').tracked as Promise<unknown>).then((v) => { settled = v })
      await vi.advanceTimersByTimeAsync(RANK_TILE_WAIT_MS)
      expect(settled).toBe('pending')
      await vi.advanceTimersByTimeAsync(35_000 - RANK_TILE_WAIT_MS)
      expect(settled).toEqual({ status: 'ok', data: { tracked: 'peec' } })
      expect(await kpiOf(out, 'profound').tracked).toEqual({ status: 'ok', data: { tracked: 'profound' } })
      await vi.advanceTimersByTimeAsync(PEEC_V2_DEADLINE_MS)
      expect(err).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      err.mockRestore()
    }
  })

  it('with section 02 in the layout, a hung pull settles the tile at the pull deadline, logged with that wait', async () => {
    clients['r-shared-hung'] = { section: SHARED }
    getVisibilityV2.mockImplementation(() => new Promise(() => {}))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-shared-hung', dateRange: 'last_30_days' })
      let settled: unknown = 'pending'
      void (kpiOf(out, 'profound').tracked as Promise<unknown>).then((v) => { settled = v })
      await vi.advanceTimersByTimeAsync(PEEC_V2_DEADLINE_MS - 1)
      expect(settled).toBe('pending')
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toEqual({ status: 'error' })
      // Profound's pull has no deadline of its own yet (#658), so this wait is the tile's only cap there.
      expect(err).toHaveBeenCalledWith(`[aeo-kpis] profound tracked brands not in after ${PEEC_V2_DEADLINE_MS}ms slug=r-shared-hung range=last_30_days`)
    } finally {
      vi.useRealTimers()
      err.mockRestore()
    }
  })

  it('follows the compare window, and compare none uses previous_period as section 02 does', async () => {
    clients['r-yoy'] = { section: RANK }
    await v2Kpi({ audience: 'internal', clientSlug: 'r-yoy', dateRange: 'last_30_days', compareRange: 'previous_year' })
    expect(trackedCalls('r-yoy').map((c) => c[3])).toEqual(['previous_year', 'previous_year'])
    clients['r-none'] = { section: RANK }
    await v2Kpi({ audience: 'internal', clientSlug: 'r-none', dateRange: 'last_30_days', compareRange: 'none' })
    expect(trackedCalls('r-none').map((c) => c[3])).toEqual(['previous_period', 'previous_period'])
  })

  it('makes no call without the rank tile, under a model filter, on v1, or for a provider not configured', async () => {
    clients['r-default'] = { section: STRIP }
    const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-default', dateRange: 'last_30_days' })
    expect(kpiOf(out, 'peec').tracked).toBeNull()
    clients['r-model'] = { section: RANK }
    await v2Kpi({ audience: 'internal', clientSlug: 'r-model', dateRange: 'last_30_days', models: ['ChatGPT'] })
    clients['r-v1'] = { section: { kpis: ['visibility-rank'] } }
    await v1({ audience: 'internal', clientSlug: 'r-v1', dateRange: 'last_30_days' })
    for (const slug of ['r-default', 'r-model', 'r-v1']) expect(trackedCalls(slug)).toHaveLength(0)
    clients['r-noprofound'] = { section: RANK, profoundCategoryId: null }
    await v2Kpi({ audience: 'internal', clientSlug: 'r-noprofound', dateRange: 'last_30_days' })
    expect(trackedCalls('r-noprofound').map((c) => c[0])).toEqual(['peec'])
  })

  it('a failed fetch is an error state for that provider only, and is logged', async () => {
    clients['r-reject'] = { section: RANK }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    getVisibilityV2.mockImplementation(async (provider: string) => {
      if (provider === 'profound') throw new TypeError('boom')
      return { tracked: provider }
    })
    const out = await v2Kpi({ audience: 'internal', clientSlug: 'r-reject', dateRange: 'last_30_days' })
    expect(await kpiOf(out, 'profound').tracked).toEqual({ status: 'error' })
    expect(await kpiOf(out, 'peec').tracked).toEqual({ status: 'ok', data: { tracked: 'peec' } })
    expect(err).toHaveBeenCalledWith('[aeo-kpis] profound tracked brands failed slug=r-reject range=last_30_days error=TypeError')
    err.mockRestore()
  })
})

// The start month rule (spec 5.1, 5.2): a page whose last day is in or after designFrom draws the v2 code template, its
// compare options and the KPI choice saved under 'peec-ai' (the 'peec-ai:v2' override has no kpis). Uses the real v2 map.
describe('PeecAIReport start month', () => {
  type El = { props: { children?: unknown; sections?: Record<string, El>; kpi?: KpiInputs; template?: unknown } }
  const peecOf = (out: unknown): El => {
    const children = (out as El).props.children as (El | false | undefined)[]
    return children.find((c): c is El => !!c && !!c.props.sections)!.props.sections!.peec
  }
  const DEC = 'custom:2026-12-01,2026-12-09'
  const NOV = 'custom:2026-11-01,2026-11-30'

  it('a December range draws the v2 template and passes the saved KPIs from peec-ai to the strip', async () => {
    clients['sm-dec'] = { section: { designFrom: '2026-12', kpis: ['visibility'] } }
    const peec = peecOf(await v1({ audience: 'internal', clientSlug: 'sm-dec', dateRange: DEC }))
    expect(peec.props.kpi!.saved).toEqual(['visibility'])
    expect(peec.props.template).toEqual(AEO_OVERVIEW_V2_TEMPLATE)
  })

  it('a November range is the old view: the PEEC template, and compareRange is ignored as on v1', async () => {
    clients['sm-nov'] = { section: { designFrom: '2026-12', kpis: ['visibility'] } }
    const peec = peecOf(await v1({ audience: 'internal', clientSlug: 'sm-nov', dateRange: NOV, compareRange: 'previous_year' }))
    expect(peec.props.template).toEqual(PEEC_TEMPLATE)
    expect(callsFor(getPeecOverview, 'sm-nov')).toEqual([['sm-nov', NOV]])
  })

  it('in the new view the compare options apply, defaulting to previous_period', async () => {
    clients['sm-yoy'] = { section: { designFrom: '2026-12' } }
    await v1({ audience: 'internal', clientSlug: 'sm-yoy', dateRange: DEC, compareRange: 'previous_year' })
    expect(callsFor(getPeecOverview, 'sm-yoy')).toEqual([['sm-yoy', DEC, 'previous_year']])
    clients['sm-default'] = { section: { designFrom: '2026-12' } }
    const peec = peecOf(await v1({ audience: 'internal', clientSlug: 'sm-default', dateRange: DEC }))
    expect(peec.props).toMatchObject({ compare: 'previous_period', showDeltas: true })
  })
})

// The commentary boxes (spec 6.1): only in the new view, which draws them in place of SharedPartsHeader.
describe('PeecAIReport commentary boxes', () => {
  type El = { type: unknown; props: Record<string, unknown> }
  const nameOf = (el: El) => (typeof el.type === 'function' ? el.type.name : '')
  /** Every element in the tree, in page order. A provider's section and its body are drawn, so their boxes are in it. */
  function elements(node: unknown): El[] {
    if (Array.isArray(node)) return node.flatMap(elements)
    if (!node || typeof node !== 'object' || !('props' in node)) return []
    const el = node as El
    if (['ProviderSection', 'OverviewBody'].includes(nameOf(el))) return [el, ...elements((el.type as (p: unknown) => unknown)(el.props))]
    return [el, ...Object.values((el.props.sections as Record<string, unknown>) ?? {}).flatMap(elements), ...elements(el.props.children)]
  }
  const COMMENTARY = ['SharedPartsHeader', 'AeoTabBox', 'AeoSectionBox']
  /** The commentary boxes and the provider tabs, in page order: `AeoTabBox insights`, `AeoSectionBox kpis`, ... */
  const outline = (out: unknown) => elements(out).filter((el) => [...COMMENTARY, 'ProviderTabs'].includes(nameOf(el)))
    .map((el) => [nameOf(el), el.props.kind ?? el.props.section].filter(Boolean).join(' '))
  const SECTION_BOXES = ['kpis', 'visibility', 'models', 'topics', 'sources'].map((id) => `AeoSectionBox ${id}`)
  const DEC = 'custom:2026-11-20,2026-12-09'
  const NOV = 'custom:2026-11-01,2026-11-30'
  const draw = (clientSlug: string, dateRange: string) => v1({ audience: 'internal', clientSlug, dateRange })

  it('the new view: Insights, each provider with its five section boxes, then Recommendations, all for the month of the last day', async () => {
    clients['cb-new'] = { section: { designFrom: '2026-12' } }
    getProfoundOverview.mockResolvedValue(FIXTURE_PEEC_CTX.data)
    const out = await draw('cb-new', DEC)
    expect(outline(out)).toEqual(['AeoTabBox insights', 'ProviderTabs', ...SECTION_BOXES, ...SECTION_BOXES, 'AeoTabBox recommendations'])
    for (const el of elements(out).filter((e) => COMMENTARY.includes(nameOf(e)))) {
      expect(el.props).toMatchObject({ clientSlug: 'cb-new', tab: 'peec-ai', period: { kind: 'month', month: '2026-12' } })
    }
  })

  it('the same client before its start month: the old header with the start month, and no boxes', async () => {
    clients['cb-old'] = { section: { designFrom: '2026-12' } }
    const out = await draw('cb-old', NOV)
    expect(outline(out)).toEqual(['SharedPartsHeader', 'ProviderTabs'])
    expect(elements(out).find((e) => nameOf(e) === 'SharedPartsHeader')!.props).toEqual({ viewKey: 'peec-ai', clientSlug: 'cb-old', beforeMonth: '2026-12' })
  })

  it("no start month, with v2 parts pinned: today's header, and no boxes", async () => {
    clients['cb-pinned'] = { section: STRIP }
    const out = await draw('cb-pinned', DEC)
    expect(elements(out).some((e) => nameOf(e) === 'OverviewBody')).toBe(true)
    expect(outline(out)).toEqual(['SharedPartsHeader', 'ProviderTabs'])
    expect(elements(out).find((e) => nameOf(e) === 'SharedPartsHeader')!.props).toEqual({ viewKey: 'peec-ai', clientSlug: 'cb-pinned' })
  })
})

describe('overviewCompare', () => {
  it('none on v2', () => {
    expect(overviewCompare(true, 'none', undefined)).toEqual({ compare: 'none', showDeltas: false, fetchMode: 'previous_period' })
  })
  it('previous_year on v2 with deltas off', () => {
    expect(overviewCompare(true, 'previous_year', 'off')).toEqual({ compare: 'previous_year', showDeltas: false, fetchMode: 'previous_year' })
  })
  it('v1 ignores both', () => {
    expect(overviewCompare(false, 'previous_year', 'off')).toEqual({ compare: 'previous_period', showDeltas: true, fetchMode: 'previous_period' })
  })
})

describe('rankTileWaitMs', () => {
  const part = (id: string, version: number) => ({ id, version })
  const BASE = [part('overview-synopsis', 1), part('kpi-cards', 2), part('llm-breakdown', 2), part('prompt-performance', 1), part('footer', 1)]

  it('a full v2 layout waits for the pull, to its deadline', () => {
    const full = [...BASE, part('visibility-chart', 2), part('brand-rankings', 2), part('topic-matrix', 1)]
    expect(rankTileWaitMs(full)).toBe(PEEC_V2_DEADLINE_MS)
  })

  it.each([['brand-rankings', 2], ['visibility-chart', 2], ['topic-matrix', 1]])('%s@%i alone is enough to wait for the pull', (id, v) => {
    expect(rankTileWaitMs([...BASE, part(id, v)])).toBe(PEEC_V2_DEADLINE_MS)
  })

  it('a layout with no section 02 or 04 part that awaits the pull gives up at 30 s', () => {
    expect(RANK_TILE_WAIT_MS).toBe(30_000)
    expect(rankTileWaitMs(BASE)).toBe(RANK_TILE_WAIT_MS)
    // The v1 chart and table read the overview, not the tracked-brand pull.
    expect(rankTileWaitMs([...BASE, part('visibility-chart', 1), part('brand-rankings', 1)])).toBe(RANK_TILE_WAIT_MS)
  })
})
