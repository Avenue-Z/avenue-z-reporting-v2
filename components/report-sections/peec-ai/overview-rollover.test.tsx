import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { FIXTURE_PEEC_CTX } from './parts/__fixtures__/peec-ctx'
import { deriveCompareRange, parseDateRange } from '@/lib/ga4/client'
import { periodWindows } from './v2/compare'
import type { OverviewSectionId } from './v2/sections'

// PR #789 review (Thomas): Last 30 Days, opened on 1 December just before midnight UTC, with midnight passing while a fetch
// is in flight. The figures ended 30 November and the commentary boxes got December. One render has one set of dates.

const BEFORE = new Date('2026-12-01T23:59:58Z') // Last 30 Days = 1 to 30 November
const AFTER = new Date('2026-12-02T00:00:05Z') // ... = 2 November to 1 December
const NOVEMBER = '2026-11-01,2026-11-30'

type Window = { startDate: string; endDate: string }
const iso = (w: Window | null) => (w ? `${w.startDate},${w.endDate}` : null)

/** Where midnight passes in this case. */
let rollsDuring: 'client row' | 'peec' | 'profound' | null = null
let designFrom = '2026-11'
const rollover = async (at: typeof rollsDuring) => {
  await Promise.resolve()
  if (at === rollsDuring) vi.setSystemTime(AFTER)
}

/** Every vendor call, with the windows it covers, worked out when it is made, as the real fetchers do. */
let calls: { who: string; main: string | null; prior?: string | null }[] = []
const ranged = (who: string, range = 'last_30_days', mode = 'previous_period') =>
  calls.push({ who, main: iso(parseDateRange(range)), prior: iso(deriveCompareRange(range, mode)) })
const overview = async (who: 'peec' | 'profound', range?: string, mode?: string) => {
  ranged(who, range, mode)
  await rollover(who)
  return FIXTURE_PEEC_CTX.data
}
/** A section's own fetch: it only records, so the section needs no data to draw. */
const recorded = (who: string) => async (provider: string, _slug: string, range?: string, mode?: string) => {
  ranged(`${who} ${provider}`, range, mode)
  throw new Error('recorded')
}

vi.mock('@/auth', () => ({ auth: vi.fn(async () => null) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => {
    await rollover('client row')
    return {
      slug: 'acme', peecCustomerProjectId: 'p', profoundCategoryId: 'c', ga4PropertyId: 'g', ga4Config: null,
      reportSectionConfig: { 'peec-ai': { designFrom, kpis: ['visibility-rank', 'sentiment', 'ai-sessions'] } },
    }
  }),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: (_s: string, r?: string, m?: string) => overview('peec', r, m) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: (_s: string, r?: string, m?: string) => overview('profound', r, m) }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: async (_s: string, main: string) => { calls.push({ who: 'sentiment', main }); return null } }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: async (q: { dateRange: string }) => { calls.push({ who: 'ga4', main: q.dateRange }); return { rows: [] } } }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: (...a: [string, string, string?, string?]) => recorded('visibility')(...a) }))
vi.mock('@/lib/aeo/v2/models', () => ({ getModelsV2: (...a: [string, string, string?, string?]) => recorded('models')(...a) }))
vi.mock('@/lib/aeo/v2/topics-prompts', () => ({ getTopicsPromptsV2: (...a: [string, string, string?, string?]) => recorded('topics')(...a) }))
const cited = (who: string) => async (_slug: string, main: Window, prior: Window | null) => {
  calls.push({ who: `cited ${who}`, main: iso(main), prior: iso(prior) })
  throw new Error('recorded')
}
vi.mock('@/lib/peec/cited-urls', () => ({ getPeecCitedUrls: (...a: [string, Window, Window | null]) => cited('peec')(...a) }))
vi.mock('@/lib/profound/cited-urls', () => ({ getProfoundCitedUrls: (...a: [string, Window, Window | null]) => cited('profound')(...a) }))

let report: typeof import('./index')
let sectionFetches: ((ctx: never) => Promise<unknown>)[]
beforeAll(async () => {
  report = await import('./index')
  const { VisibilityV2Section } = await import('./v2/visibility-v2-section')
  const { BrandTableV2Section } = await import('./v2/brand-table-section')
  const { ModelsSection } = await import('./v2/models-section')
  const { TopicMatrixSection, PromptPerformanceSection } = await import('./v2/topics-section')
  const { CitedSourcesSection } = await import('./parts/cited-sources')
  sectionFetches = [
    ...[VisibilityV2Section, BrandTableV2Section, ModelsSection, TopicMatrixSection, PromptPerformanceSection].map((S) => (ctx: never) => S({ ctx })),
    (ctx: never) => CitedSourcesSection(ctx),
  ]
}, 90_000)

const realTz = process.env.TZ
beforeEach(() => {
  // Presets turn over at midnight in the machine's zone, and the servers run on UTC: without this the window never moves
  // on a laptop in New York, and every case below passes whatever the code does.
  process.env.TZ = 'UTC'
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
  rollsDuring = null
  designFrom = '2026-11'
  calls = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['Date'], now: BEFORE })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (realTz === undefined) delete process.env.TZ
  else process.env.TZ = realTz
})

type Props = Record<string, unknown>
/** The props of every element with this component name in the returned tree. Provider sections sit in ProviderTabs' `sections`. */
function found(node: unknown, name: string): Props[] {
  if (Array.isArray(node)) return node.flatMap((n) => found(n, name))
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const el = node as ReactElement<Props>
  const own = typeof el.type === 'function' && el.type.name === name ? [el.props] : []
  return [...own, ...found(el.props.children, name), ...found(Object.values((el.props.sections as object | undefined) ?? {}), name)]
}

const draw = (over: Partial<Parameters<typeof report.PeecAIReport>[0]> = {}) =>
  report.PeecAIReport({ audience: 'internal', clientSlug: 'acme', dateRange: 'last_30_days', ...over })
const NOV = { kind: 'month', month: '2026-11' }

it('the preset does move across this midnight', () => {
  expect(iso(parseDateRange('last_30_days'))).toBe(NOVEMBER)
  vi.setSystemTime(AFTER)
  expect(iso(parseDateRange('last_30_days'))).toBe('2026-11-02,2026-12-01')
})

describe('midnight passes while the Overview is loading', () => {
  describe.each(['client row', 'peec', 'profound'] as const)('during the %s fetch', (during) => {
    it.each(['previous_period', 'previous_year'] as const)('%s: figures, comparison and boxes all stay on November, under both providers', async (compareRange) => {
      rollsDuring = during
      const prior = iso(deriveCompareRange(`custom:${NOVEMBER}`, compareRange))
      const tree = await draw({ compareRange })
      expect(new Date()).toEqual(AFTER)

      // Insights and Recommendations.
      expect(found(tree, 'AeoTabBox').map((p) => [p.kind, p.period])).toEqual([['insights', NOV], ['recommendations', NOV]])

      const sections = found(tree, 'ProviderSection')
      expect(sections.map((p) => p.provider)).toEqual(['peec', 'profound'])
      for (const props of sections) {
        // Analysis, under each of the five sections.
        const [body] = found(report.ProviderSection(props as never), 'OverviewBody')
        const boxFor = body.boxFor as (id: OverviewSectionId) => ReactElement<Props>
        for (const id of ['01', '02', '03', '04', '05'] as const) expect(boxFor(id).props.period, id).toEqual(NOV)
        // Sections 02 to 05 fetch for themselves, after all of the above.
        const ctx = { ...props, modelActive: false, models: null } as never
        for (const fetchSection of sectionFetches) await fetchSection(ctx).catch(() => null)
        expect(periodWindows(props.dateRange as string, compareRange)).toEqual({
          period: { start: '2026-11-01', end: '2026-11-30' },
          comparePeriod: { start: prior!.slice(0, 10), end: prior!.slice(11) },
        })
      }

      // Every call, from the main pulls to the last section, covers November or the period it is compared with.
      const who = new Set(calls.map((c) => c.who))
      expect([...who].sort()).toEqual([
        'cited peec', 'cited profound', 'ga4', 'models peec', 'models profound', 'peec', 'profound', 'sentiment',
        'topics peec', 'topics profound', 'visibility peec', 'visibility profound',
      ])
      for (const c of calls) {
        if (c.prior === undefined) expect([NOVEMBER, prior], c.who).toContain(c.main)
        else expect(c, c.who).toEqual({ who: c.who, main: NOVEMBER, prior })
      }
    })
  })

  it('no range in the URL is the same rolling window', async () => {
    rollsDuring = 'peec'
    const tree = await draw({ dateRange: undefined })
    expect(found(tree, 'AeoTabBox').map((p) => p.period)).toEqual([NOV, NOV])
    expect(found(tree, 'ProviderSection').map((p) => iso(parseDateRange(p.dateRange as string)))).toEqual([NOVEMBER, NOVEMBER])
  })

  it('a December start month: a render that began on November stays the old view, with no boxes', async () => {
    designFrom = '2026-12'
    rollsDuring = 'client row'
    const tree = await draw()
    expect(found(tree, 'AeoTabBox')).toEqual([])
    expect(found(tree, 'SharedPartsHeader')).toEqual([{ viewKey: 'peec-ai', clientSlug: 'acme', beforeMonth: '2026-12' }])
    expect(found(tree, 'ProviderSection').map((p) => p.boxMonth)).toEqual([null, null])
  })

  it('a fixed range is the same either side of midnight', async () => {
    rollsDuring = 'peec'
    const tree = await draw({ dateRange: `custom:${NOVEMBER}` })
    expect(found(tree, 'AeoTabBox').map((p) => p.period)).toEqual([NOV, NOV])
    expect(found(tree, 'ProviderSection').map((p) => p.dateRange)).toEqual(Array(2).fill(`custom:${NOVEMBER}`))
  })
})

it('an old view passes the range on as it came, so it keeps sharing its cached pulls', async () => {
  designFrom = '2027-01'
  const tree = await draw()
  expect(found(tree, 'ProviderSection').map((p) => p.dateRange)).toEqual(['last_30_days', 'last_30_days'])
})
