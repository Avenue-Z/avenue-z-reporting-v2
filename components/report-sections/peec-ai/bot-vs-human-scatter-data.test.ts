// Pins the §D wiring Thomas broke four ways at once with every test still green (#683):
// GA4 range = crawler days, the AI-referrer filter, the GA4 failure state, and the
// link domain. Plus: each failure is logged with the client.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const getProfoundCrawlerVisits = vi.fn()
const ga4Query = vi.fn()
vi.mock('@/lib/profound/crawler-visits', () => ({ getProfoundCrawlerVisits: (...a: unknown[]) => getProfoundCrawlerVisits(...a) }))
vi.mock('@/lib/ga4/client', () => ({ ga4Query: (...a: unknown[]) => ga4Query(...a) }))

import { GA4_SCATTER_LIMIT, loadBotVsHumanScatter, SCATTER_MAX_POINTS } from './bot-vs-human-scatter-data'
import { humanSessionsFilter } from '@/lib/peec/bot-vs-human-scatter'

const crawlerOk = { status: 'ok', domain: 'profound-site.com', byPath: { '/a': 5, '/b': 1 }, from: '2026-11-10', to: '2026-12-01' }
const ga4Rows = (rows: { pagePath: string; sessions: number }[], rowCount = rows.length) => ({ rows, rowCount })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); getProfoundCrawlerVisits.mockReset(); ga4Query.mockReset() })

test('the GA4 human axis covers the crawler days, filters AI referrers, and joins by page', async () => {
  getProfoundCrawlerVisits.mockResolvedValue(crawlerOk)
  ga4Query.mockResolvedValue(ga4Rows([{ pagePath: '/a/', sessions: 3 }, { pagePath: '/B', sessions: 9 }]))
  const out = await loadBotVsHumanScatter('acme', '2026-11-08', '2026-12-07')

  expect(getProfoundCrawlerVisits).toHaveBeenCalledWith('acme', '2026-11-08', '2026-12-07')
  expect(ga4Query).toHaveBeenCalledWith({
    clientSlug: 'acme',
    dateRange: '2026-11-10,2026-12-01', // the crawler's days, not the page range
    metrics: ['sessions'],
    dimensions: ['pagePath'],
    dimensionFilter: humanSessionsFilter(),
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    limit: GA4_SCATTER_LIMIT,
  })
  expect(out.data.points.map(({ path, bots, humans }) => ({ path, bots, humans })).sort((x, y) => x.path.localeCompare(y.path)))
    .toEqual([{ path: '/a', bots: 5, humans: 3 }, { path: '/b', bots: 1, humans: 9 }])
  expect(out).toMatchObject({ crawlerState: 'ok', crawlerFrom: '2026-11-10', crawlerTo: '2026-12-01', humansError: false })
  expect(out.clientDomain).toBe('profound-site.com') // the site the crawler data was read for
  expect(SCATTER_MAX_POINTS).toBe(1000)
})

test('a GA4 failure is the GA4 error state, logged with the client', async () => {
  getProfoundCrawlerVisits.mockResolvedValue(crawlerOk)
  ga4Query.mockRejectedValue(new Error('GA4 not configured for client acme'))
  const out = await loadBotVsHumanScatter('acme', '2026-11-08', '2026-12-07')
  expect(out).toMatchObject({ crawlerState: 'ok', humansError: true })
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('acme: §D GA4'), expect.any(Error))
})

test('a Profound failure is the crawler error state, logged once with the client, and skips GA4', async () => {
  getProfoundCrawlerVisits.mockRejectedValue(new Error('The operation was aborted due to timeout'))
  const out = await loadBotVsHumanScatter('acme', '2026-11-08', '2026-12-07')
  expect(out).toMatchObject({ crawlerState: 'error', humansError: false, clientDomain: '' })
  expect(console.error).toHaveBeenCalledTimes(1)
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('acme: §D Profound'), expect.any(Error))
  expect(ga4Query).not.toHaveBeenCalled()
})

test.each([
  [{ status: 'not-connected' }, 'not-connected'],
  [{ status: 'no-data' }, 'no-data'],
  [{ status: 'not-tracked-yet', trackedFrom: '2027-01-01' }, 'not-tracked-yet'],
  [{ status: 'stopped', trackedTo: '2026-10-15' }, 'stopped'],
])('Profound %o means no GA4 query and state %s', async (crawler, state) => {
  getProfoundCrawlerVisits.mockResolvedValue(crawler)
  const out = await loadBotVsHumanScatter('acme', '2026-11-08', '2026-12-07')
  expect(out.crawlerState).toBe(state)
  expect(ga4Query).not.toHaveBeenCalled()
})

test('GA4 hitting its page limit is logged', async () => {
  getProfoundCrawlerVisits.mockResolvedValue(crawlerOk)
  ga4Query.mockResolvedValue(ga4Rows([{ pagePath: '/a', sessions: 3 }], 12_000))
  await loadBotVsHumanScatter('acme', '2026-11-08', '2026-12-07')
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('kept 1 of 12000 pages'))
})
