import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CommentaryEntry } from '@/lib/commentary/types'
import type { CommentaryViewKey } from '@/lib/commentary/views'
import { FIXTURE_PEEC_CTX } from './parts/__fixtures__/peec-ctx'
import { streamPage } from './content-impact-sections/__fixtures__/stream'

// overview-rollover.test.tsx, for Content Impact: Last 30 Days, opened on 1 December just before midnight UTC, with midnight
// passing while the client row is being fetched, before any request starts. One render of the new view has one set of dates.

const BEFORE = new Date('2026-12-01T23:59:58Z') // Last 30 Days = 1 to 30 November
const AFTER = new Date('2026-12-02T00:00:05Z') // ... = 2 November to 1 December
const NOVEMBER = '2026-11-01,2026-11-30'
const OCTOBER = '2026-10-02,2026-10-31' // the 30 days before
const LAST_YEAR = '2025-11-01,2025-11-30'

let designFrom: string | undefined
/** Every request that takes dates, with the dates exactly as it was given them. */
let calls: [who: string, range: string | undefined][] = []
type Window = { startDate: string; endDate: string }
const iso = (w?: Window) => w && `${w.startDate},${w.endDate}`
/** Approved commentary for November and for December, which say so, in every box of the tab. */
const TAB = 'peec-ai:content-impact'
const written = (viewKey: string) => (['11-01,11-30', '12-01,12-31'] as const).map((days): CommentaryEntry => {
  const [periodStart, periodEnd] = days.split(',').map((day) => `2026-${day}`)
  return {
    id: `${viewKey} ${periodStart}`, viewKey: viewKey as CommentaryViewKey, bodyHtml: `<p>Text ending ${periodEnd}.</p>`, periodStart, periodEnd, status: 'approved',
    updatedBy: 'a@harbor.example', updatedAt: `${periodEnd}T00:00:00.000Z`, approvedBy: 'a@harbor.example', approvedAt: `${periodEnd}T00:00:00.000Z`,
    deletedAt: null, deletedBy: null,
  }
})
/** It only records: the sections need no data to draw. */
const recorded = (who: string, range?: string) => {
  calls.push([who, range])
  throw new Error('recorded')
}

vi.mock('@/lib/constants', async (orig) => ({ ...(await orig<object>()), SHOW_AI_NARRATIVE: true }))
vi.mock('@/auth', () => ({ auth: vi.fn(async () => null) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => {
    await Promise.resolve()
    vi.setSystemTime(AFTER)
    return {
      id: 'c1', slug: 'harbor', peecCustomerProjectId: 'p', ga4PropertyId: 'g',
      reportSectionConfig: { 'peec-ai': designFrom ? { designFrom } : {}, [TAB]: { sharedParts: [{ id: 'commentary', version: 1 }] } },
    }
  }),
  getCommentaryForView: async (_id: string, viewKey: string) => written(viewKey),
  getCommentaryForViewPrefix: async (_id: string, prefix: string) => ['kpis', 'content', 'discovery', 'momentum', 'crawlers'].flatMap((id) => written(prefix + id)),
}))
vi.mock('@/lib/peec/client', async (orig) => ({
  ...(await orig<object>()),
  getPeecOverview: async (_slug: string, range?: string) => {
    calls.push(['overview', range])
    return { ...FIXTURE_PEEC_CTX.data, topDomains: [{ domain: 'harbor.example', type: 'Own', citationCount: 1 }] }
  },
}))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: async (q: { dateRange: string }) => recorded('ga4', q.dateRange) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()),
  getUrlCitations: async (_slug: string, window?: Window) => recorded('url citations', iso(window)),
  getOwnedUrlCitations: async (_slug: string, _hosts: string[], window?: Window) => recorded('owned citations', iso(window)),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: async (_slug: string, window: Window) => recorded('coverage', iso(window)) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: async () => null }))
vi.mock('./bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: async (_slug: string, startDate: string, endDate: string) => recorded('scatter', iso({ startDate, endDate })) }))
vi.mock('@/lib/peec/content-impact-synopsis', () => ({
  getContentImpactSynopsis: async (_slug: string, range: string) => {
    calls.push(['synopsis', range])
    return { synopsis: '', actions: [] }
  },
}))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: vi.fn() }))
vi.mock('@/app/actions/commentary', () => ({}))

let ContentImpactReport: typeof import('./content-impact').ContentImpactReport
beforeAll(async () => {
  ;({ ContentImpactReport } = await import('./content-impact'))
}, 90_000)

const realTz = process.env.TZ
beforeEach(() => {
  // Presets turn over at midnight in the machine's zone, and the servers run on UTC: without this the window never moves
  // on a laptop in New York, and every case below passes whatever the code does.
  process.env.TZ = 'UTC'
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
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

const draw = async (dateRange: string | undefined, compareRange: string) => {
  const page = <ContentImpactReport clientSlug="harbor" audience="internal" dateRange={dateRange} compareRange={compareRange} />
  const root = await streamPage(<TooltipProvider>{page}</TooltipProvider>).settled()
  expect(new Date()).toEqual(AFTER)
  return root
}
const asked = (who: string) => calls.filter(([name]) => name === who).map(([, range]) => range).sort()

it.each([
  ['last_30_days', 'previous_period', OCTOBER],
  [undefined, 'previous_period', OCTOBER],
  ['last_30_days', 'previous_year', LAST_YEAR],
])('the new view, %s against %s: every request keeps the dates the page started with', async (dateRange, compareRange, prior) => {
  await draw(dateRange, compareRange)
  const fixed = `custom:${NOVEMBER}`
  expect(asked('overview')).toEqual([fixed])
  expect(asked('synopsis')).toEqual([fixed])
  expect(asked('ga4')).toEqual([...Array(5).fill(prior), ...Array(3).fill(NOVEMBER), fixed, fixed])
  expect(asked('coverage')).toEqual(compareRange === 'previous_period' ? [OCTOBER, NOVEMBER] : [LAST_YEAR, OCTOBER, NOVEMBER])
  expect(asked('scatter')).toEqual([NOVEMBER])
  // Given no dates, these two cover Peec's own last 30 days whatever the page shows; the comparison is the page's.
  expect(asked('url citations')).toEqual([prior, undefined])
  expect(asked('owned citations')).toEqual([prior, undefined])
})

it.each(['last_30_days', undefined])('the new view, %s: all seven commentary boxes are for November, the month of those dates', async (dateRange) => {
  const root = await draw(dateRange, 'previous_period')
  expect(root.textContent!.match(/Text ending [\d-]+/g)).toEqual(Array(7).fill('Text ending 2026-11-30'))
})

it('a December start month: a render that began on November stays the old view', async () => {
  designFrom = '2026-12'
  await draw('last_30_days', 'previous_period')
  expect(asked('overview')).toEqual(['last_30_days'])
})

it.each(['last_30_days', undefined])('an old view passes %s on by its name, so it keeps sharing its cached pulls', async (dateRange) => {
  designFrom = undefined
  await draw(dateRange, 'previous_period')
  expect(asked('overview')).toEqual(['last_30_days'])
  expect(asked('synopsis')).toEqual(['last_30_days'])
  expect(asked('ga4').filter((range) => range === 'last_30_days')).toHaveLength(2)
})
