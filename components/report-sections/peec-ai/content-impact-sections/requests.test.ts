import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EMPTY_COVERAGE_PROJECTION } from '@/lib/peec/coverage-projection'
import type { GA4QueryParams } from '@/lib/ga4/types'
import * as harbor from './__fixtures__/harbor'

const {
  getPeecOverview, getContentCalendarData, getUrlCitations, getOwnedUrlCitations, getCoverageProjection, ga4Query,
  getFirstVisitDates, loadBotVsHumanScatter, getClientBySlug, auth,
} = vi.hoisted(() => ({
  getPeecOverview: vi.fn(),
  getContentCalendarData: vi.fn(),
  getUrlCitations: vi.fn(),
  getOwnedUrlCitations: vi.fn(),
  getCoverageProjection: vi.fn(),
  ga4Query: vi.fn(),
  getFirstVisitDates: vi.fn(),
  loadBotVsHumanScatter: vi.fn(),
  getClientBySlug: vi.fn(),
  auth: vi.fn(),
}))
const fetchers = {
  getPeecOverview, getContentCalendarData, getUrlCitations, getOwnedUrlCitations, getCoverageProjection, ga4Query,
  getFirstVisitDates, loadBotVsHumanScatter, getClientBySlug, auth,
}

// vi.fn handles the rejection of every promise it returns, which would hide an unhandled one, so the module gets its own.
const own = vi.hoisted(() => (fetcher: (...args: unknown[]) => unknown) => async (...args: unknown[]) => fetcher(...args))

vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: own(getPeecOverview) }))
vi.mock('@/lib/content-calendar/client', () => ({ getContentCalendarData: own(getContentCalendarData) }))
vi.mock('@/lib/peec/url-citations', async (orig) => ({
  ...(await orig<object>()), getUrlCitations: own(getUrlCitations), getOwnedUrlCitations: own(getOwnedUrlCitations),
}))
vi.mock('@/lib/peec/coverage-projection', async (orig) => ({ ...(await orig<object>()), getCoverageProjection: own(getCoverageProjection) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: own(ga4Query) }))
vi.mock('@/lib/ga4/first-visit', async (orig) => ({ ...(await orig<object>()), getFirstVisitDates: own(getFirstVisitDates) }))
vi.mock('../bot-vs-human-scatter-data', () => ({ loadBotVsHumanScatter: own(loadBotVsHumanScatter) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: own(getClientBySlug) }))
vi.mock('@/auth', () => ({ auth: own(auth) }))

import { startContentImpact, type ContentImpactRequests } from './requests'

const { SLUG, AUGUST, TODAY } = harbor
const MAIN = { startDate: '2026-08-01', endDate: '2026-08-31' }
const JULY = { startDate: '2026-07-01', endDate: '2026-07-31' }
const LAST_YEAR = { startDate: '2025-08-01', endDate: '2025-08-31' }
const iso = (window: typeof MAIN) => `${window.startDate},${window.endDate}`

const PER_PATH = { clientSlug: SLUG, metrics: ['sessions', 'activeUsers', 'screenPageViews', 'engagementRate'], dimensions: ['pagePath'], limit: 1000 }
const PATH_SOURCE = { clientSlug: SLUG, metrics: ['sessions'], dimensions: ['pagePath', 'sessionSource'], limit: 2000 }
const PATH_CHANNEL = { clientSlug: SLUG, metrics: ['sessions'], dimensions: ['pagePath', 'sessionDefaultChannelGroup'], limit: 2000 }
const TRAFFIC = { clientSlug: SLUG, metrics: ['sessions'], dimensions: ['sessionSource', 'sessionDefaultChannelGroup'], limit: 1000 }

const ORGANIC_FILTER = { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: 'Organic Search', caseSensitive: true } } }
const ORGANIC_ENGAGEMENT = { clientSlug: SLUG, metrics: ['activeUsers', 'keyEvents'], dimensions: ['sessionDefaultChannelGroup'], limit: 10, dimensionFilter: ORGANIC_FILTER }
const ORGANIC_LEADS = {
  clientSlug: SLUG, metrics: ['eventCount'], dimensions: ['sessionDefaultChannelGroup', 'eventName'], limit: 1000,
  dimensionFilter: { andGroup: { expressions: [ORGANIC_FILTER, { filter: { fieldName: 'eventName', inListFilter: { values: ['form_submit', 'call_click'] } } }] } },
}
const withAllowlist = { ...harbor.clientRow, ga4Config: { leadEvents: [{ name: 'Form', sourceEvents: ['form_submit'] }, { name: 'Call', sourceEvents: ['call_click', 'form_submit'] }] } }

const FIELDS = [
  'overview', 'calendar', 'calendarPages', 'perPath', 'perPathPrior', 'pathSource', 'pathSourcePrior', 'pathChannel',
  'pathChannelPrior', 'traffic', 'trafficPrior', 'organicEngagement', 'organicEngagementPrior', 'organicLeads', 'organicLeadsPrior', 'urlCitations', 'urlCitationsPrior', 'ownedCitations', 'coverage',
  'coveragePrior', 'coverageGapsPrior', 'firstVisits', 'scatter', 'clientRow', 'session',
] as const satisfies (keyof ContentImpactRequests)[]
const all = (requests: ContentImpactRequests) => Promise.all(FIELDS.map((field) => requests[field]))

/** Same calls, whatever their order. */
const sameCalls = (mock: ReturnType<typeof vi.fn>, calls: unknown[][]) => {
  expect(mock).toHaveBeenCalledTimes(calls.length)
  for (const call of calls) expect(mock).toHaveBeenCalledWith(...call)
}

let errorLog: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00Z`) })
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const fetcher of Object.values(fetchers)) fetcher.mockReset()
  getPeecOverview.mockImplementation(async (...a: Parameters<typeof harbor.overview>) => harbor.overview(...a))
  getContentCalendarData.mockImplementation(async () => harbor.calendar())
  getUrlCitations.mockImplementation(async (...a: Parameters<typeof harbor.urlCitations>) => harbor.urlCitations(...a))
  getOwnedUrlCitations.mockImplementation(async (...a: Parameters<typeof harbor.ownedCitations>) => harbor.ownedCitations(...a))
  getCoverageProjection.mockImplementation(async (...a: Parameters<typeof harbor.coverage>) => harbor.coverage(...a))
  ga4Query.mockImplementation(async (params: GA4QueryParams) => harbor.ga4(params))
  getFirstVisitDates.mockImplementation(async (...a: Parameters<typeof harbor.firstVisits>) => harbor.firstVisits(...a))
  loadBotVsHumanScatter.mockImplementation(async (...a: Parameters<typeof harbor.scatter>) => harbor.scatter(...a))
  getClientBySlug.mockImplementation(async () => harbor.clientRow)
  auth.mockImplementation(async () => ({ user: { role: 'INTERNAL_ADMIN' } }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('what is asked for', () => {
  it('no comparison: each request once, and no prior one except the prompt gaps walk', async () => {
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, audience: 'internal' })
    await all(requests)

    // The range as the page was given it where it is passed on by name, ISO dates elsewhere.
    sameCalls(getPeecOverview, [[SLUG, AUGUST]])
    sameCalls(ga4Query, [
      [{ ...PER_PATH, dateRange: AUGUST }], [{ ...PATH_SOURCE, dateRange: AUGUST }],
      [{ ...TRAFFIC, dateRange: iso(MAIN) }], [{ ...PATH_CHANNEL, dateRange: iso(MAIN) }],
      [{ ...ORGANIC_ENGAGEMENT, dateRange: iso(MAIN) }],
    ])
    sameCalls(getContentCalendarData, [[SLUG]])
    sameCalls(getUrlCitations, [[SLUG]])
    sameCalls(getOwnedUrlCitations, [[SLUG, ['blog.harbor.example', 'www.harbor.example']]])
    sameCalls(getCoverageProjection, [[SLUG, MAIN], [SLUG, JULY]])
    sameCalls(getFirstVisitDates, [[SLUG, [
      { path: '/guides/knots', publishDate: '2026-02-02' },
      { path: '/guides/mooring', publishDate: '2026-07-20' },
      { path: '/guides/tide-tables', publishDate: '2026-06-10' },
    ], TODAY]])
    sameCalls(loadBotVsHumanScatter, [[SLUG, MAIN.startDate, MAIN.endDate]])
    sameCalls(getClientBySlug, [[SLUG]])
    sameCalls(auth, [[]])

    expect(requests).toMatchObject({ mainDates: MAIN, mainIso: iso(MAIN), compareDates: null, compareIso: null })
    for (const field of ['perPathPrior', 'pathSourcePrior', 'pathChannelPrior', 'trafficPrior', 'organicEngagementPrior', 'organicLeads', 'organicLeadsPrior'] as const) {
      expect(await requests[field], field).toEqual({ status: 'fulfilled', value: null })
    }
    expect(await requests.urlCitationsPrior).toEqual({ status: 'fulfilled', value: [] })
    expect(await requests.coveragePrior).toEqual({ status: 'fulfilled', value: EMPTY_COVERAGE_PROJECTION })
    expect(errorLog).not.toHaveBeenCalled()
  })

  it('with a comparison: each prior request once too, on the comparison dates', async () => {
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'internal' })
    await all(requests)
    sameCalls(ga4Query, [
      [{ ...PER_PATH, dateRange: AUGUST }], [{ ...PATH_SOURCE, dateRange: AUGUST }],
      [{ ...TRAFFIC, dateRange: iso(MAIN) }], [{ ...PATH_CHANNEL, dateRange: iso(MAIN) }],
      [{ ...ORGANIC_ENGAGEMENT, dateRange: iso(MAIN) }],
      ...[PER_PATH, PATH_SOURCE, TRAFFIC, PATH_CHANNEL, ORGANIC_ENGAGEMENT].map((shape) => [{ ...shape, dateRange: iso(LAST_YEAR) }]),
    ])
    sameCalls(getUrlCitations, [[SLUG], [SLUG, LAST_YEAR]])
    sameCalls(getCoverageProjection, [[SLUG, MAIN], [SLUG, LAST_YEAR], [SLUG, JULY]])
    expect(getOwnedUrlCitations).toHaveBeenCalledTimes(1) // owned citations are compared for last_30_days only
    expect(requests).toMatchObject({ compareDates: LAST_YEAR, compareIso: iso(LAST_YEAR) })
  })

  it('no range given: last_30_days, kept by name where it is today', async () => {
    const requests = startContentImpact({ clientSlug: SLUG, compareRange: 'previous_period', audience: 'internal' })
    await all(requests)
    const [main, before] = [{ startDate: '2026-08-16', endDate: '2026-09-14' }, { startDate: '2026-07-17', endDate: '2026-08-15' }]
    expect(requests).toMatchObject({ mainDates: main, compareDates: before })
    sameCalls(getPeecOverview, [[SLUG, 'last_30_days']])
    expect(ga4Query.mock.calls.map(([params]) => params.dateRange).sort()).toEqual([
      ...Array(5).fill(iso(before)), ...Array(3).fill(iso(main)), 'last_30_days', 'last_30_days',
    ])
    const hosts = ['blog.harbor.example', 'www.harbor.example']
    sameCalls(getOwnedUrlCitations, [[SLUG, hosts], [SLUG, hosts, before]])
  })

  // The new view fixes its dates when the page starts, so a render that midnight passes through has one set of them.
  it.each([undefined, 'last_30_days'])('fixed dates for %s: every request uses them, and owned citations are still compared', async (dateRange) => {
    const [main, before] = [{ startDate: '2026-08-16', endDate: '2026-09-14' }, { startDate: '2026-07-17', endDate: '2026-08-15' }]
    const fixedRange = `custom:${iso(main)}`
    vi.setSystemTime(new Date('2026-09-16T00:00:05Z')) // the day after: the preset's own dates have moved
    const requests = startContentImpact({ clientSlug: SLUG, dateRange, fixedRange, compareRange: 'previous_period', audience: 'internal' })
    await all(requests)
    expect(requests).toMatchObject({ mainDates: main, compareDates: before })
    sameCalls(getPeecOverview, [[SLUG, fixedRange]])
    expect(ga4Query.mock.calls.map(([params]) => params.dateRange).sort()).toEqual([
      ...Array(5).fill(iso(before)), ...Array(3).fill(iso(main)), fixedRange, fixedRange,
    ])
    const hosts = ['blog.harbor.example', 'www.harbor.example']
    sameCalls(getOwnedUrlCitations, [[SLUG, hosts], [SLUG, hosts, before]])
    expect((await requests.ownedCitations)).toMatchObject({ status: 'fulfilled', value: { ownedPrior: harbor.ownedCitations(SLUG, hosts, before) } })
  })

  it('the same dates picked by hand: owned citations are not compared, as ever', async () => {
    const picked = 'custom:2026-08-16,2026-09-14'
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: picked, fixedRange: picked, compareRange: 'previous_period', audience: 'internal' })
    await all(requests)
    expect(getOwnedUrlCitations).toHaveBeenCalledTimes(1)
    expect(await requests.ownedCitations).toMatchObject({ value: { ownedPrior: null } })
  })

  it('starts every request at once, not one after another', () => {
    startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'internal' })
    for (const [name, fetcher] of Object.entries(fetchers)) {
      // These two need the overview or the calendar first.
      const waits = name === 'getOwnedUrlCitations' || name === 'getFirstVisitDates'
      expect(fetcher.mock.calls.length > 0, name).toBe(!waits)
    }
  })
})

describe('the organic users and key events queries', () => {
  it('a client with a lead-event allowlist: the allowlist query runs too, on both periods', async () => {
    getClientBySlug.mockImplementation(async () => withAllowlist)
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'internal' })
    await all(requests)
    const leadCalls = ga4Query.mock.calls.filter(([params]) => params.metrics.includes('eventCount'))
    expect(leadCalls.map(([params]) => params).sort((a, b) => a.dateRange.localeCompare(b.dateRange))).toEqual([
      { ...ORGANIC_LEADS, dateRange: iso(LAST_YEAR) }, { ...ORGANIC_LEADS, dateRange: iso(MAIN) },
    ])
    expect((await requests.organicLeads).status).toBe('fulfilled')
  })

  it('an unreadable client row counts as no allowlist, and the other tiles are unaffected', async () => {
    getClientBySlug.mockRejectedValue(new Error('the database is down'))
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, audience: 'internal' })
    expect(await requests.organicLeads).toEqual({ status: 'fulfilled', value: null })
    expect((await requests.organicEngagement).status).toBe('fulfilled')
    expect((await requests.traffic).status).toBe('fulfilled')
  })

  it('a failed organic query rejects only its own request', async () => {
    ga4Query.mockImplementation(async (params: GA4QueryParams) => {
      if (params.metrics.includes('activeUsers') && params.dimensions?.length === 1 && params.dimensions[0] === 'sessionDefaultChannelGroup') throw new Error('organic is down')
      return harbor.ga4(params)
    })
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, audience: 'internal' })
    await all(requests)
    expect((await requests.organicEngagement).status).toBe('rejected')
    expect((await requests.traffic).status).toBe('fulfilled')
  })
})

describe('the prompt gaps comparison walk', () => {
  const switchedOn = { ...harbor.clientRow, reportSectionConfig: { 'peec-ai:content-impact': { clientVisible: ['prompt-gaps'] } } }

  it.each([
    ['staff, previous period: the comparison already fetched it', 'internal', 'previous_period', harbor.clientRow, 0],
    ['staff, last year', 'internal', 'previous_year', harbor.clientRow, 1],
    ['a client with the block off, no comparison', 'client', undefined, harbor.clientRow, 0],
    ['a client with the block off, last year', 'client', 'previous_year', harbor.clientRow, 0],
    ['a client with the block on', 'client', undefined, switchedOn, 1],
  ] as const)('%s', async (_name, audience, compareRange, row, walks) => {
    getClientBySlug.mockImplementation(async () => row)
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange, audience })
    await all(requests)
    const july = getCoverageProjection.mock.calls.filter(([, window]) => window.startDate === JULY.startDate)
    expect(july).toHaveLength(compareRange === 'previous_period' ? 1 : walks)
    expect(await requests.coverageGapsPrior).toEqual({ status: 'fulfilled', value: walks ? harbor.coverage(SLUG, JULY) : null })
  })
})

describe('a request that fails', () => {
  /** Every fetcher rejects, each with an error naming the request. */
  const failAll = () => {
    const reasons = new Map<string, Error>()
    for (const [name, fetcher] of Object.entries(fetchers)) {
      if (name === 'getClientBySlug') continue // the tab reads the client before it starts anything
      fetcher.mockImplementation(async (...args: unknown[]) => {
        const query = args[0] as GA4QueryParams | undefined
        const what = name === 'ga4Query' ? `${query?.dimensions?.join(' x ')} ${query?.dateRange}` : [name, ...args.slice(1).map((a) => JSON.stringify(a))].join(' ')
        const error = new Error(what)
        reasons.set(what, error)
        throw error
      })
    }
    return reasons
  }

  it('is a rejected result, and is logged once with its own error however many sections read it', async () => {
    const reasons = failAll()
    const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'internal' })
    await Promise.all([all(requests), all(requests), all(requests)])

    const rejected = await Promise.all(FIELDS.map(async (field) => [field, (await requests[field]).status === 'rejected'] as const))
    // planOwnedCitations settles its own fetches, the client row answers, and with no allowlist there is no lead query to fail.
    expect(rejected.filter(([, is]) => !is).map(([field]) => field)).toEqual(['organicLeads', 'organicLeadsPrior', 'ownedCitations', 'clientRow'])

    const lines = errorLog.mock.calls.map(([line, reason]: unknown[]) => [line, (reason as Error).message])
    expect(lines.sort()).toEqual([
      ['[content-impact] Peec error:', `getPeecOverview "${AUGUST}"`],
      ['[content-impact] Content calendar error:', 'getContentCalendarData'],
      ['[content-impact] GA4 error:', `pagePath ${AUGUST}`],
      ['[content-impact] GA4 path/source error:', `pagePath x sessionSource ${AUGUST}`],
      ['[content-impact] URL citations error:', 'getUrlCitations'],
      ['[content-impact] Coverage error:', `getCoverageProjection ${JSON.stringify(MAIN)}`],
      ['[content-impact] GA4 §A traffic main error:', `sessionSource x sessionDefaultChannelGroup ${iso(MAIN)}`],
      ['[content-impact] GA4 §A traffic prior error:', `sessionSource x sessionDefaultChannelGroup ${iso(LAST_YEAR)}`],
      ['[content-impact] URL citations prior error:', `getUrlCitations ${JSON.stringify(LAST_YEAR)}`],
      ['[content-impact] Coverage prior error:', `getCoverageProjection ${JSON.stringify(LAST_YEAR)}`],
      ['[content-impact] Prompt gaps prior error:', `getCoverageProjection ${JSON.stringify(JULY)}`],
      ['[content-impact] GA4 organic engagement main error:', `sessionDefaultChannelGroup ${iso(MAIN)}`],
      ['[content-impact] GA4 organic engagement prior error:', `sessionDefaultChannelGroup ${iso(LAST_YEAR)}`],
      ['[content-impact] GA4 per-path prior error:', `pagePath ${iso(LAST_YEAR)}`],
      ['[content-impact] GA4 AI per-path prior error:', `pagePath x sessionSource ${iso(LAST_YEAR)}`],
      ['[content-impact] GA4 channel-group main error:', `pagePath x sessionDefaultChannelGroup ${iso(MAIN)}`],
      ['[content-impact] GA4 channel-group prior error:', `pagePath x sessionDefaultChannelGroup ${iso(LAST_YEAR)}`],
      // The first visits wait for the calendar, so its failure is theirs too, as it has always been logged.
      ['[content-impact] GA4 §C timing error:', 'getContentCalendarData'],
    ].sort())
    for (const [, reason] of errorLog.mock.calls) expect(reason).toBe(reasons.get((reason as Error).message))
  })

  it('owned citations: each failed period is logged, and reads as unavailable', async () => {
    const down = new Error('owned citations are down')
    getOwnedUrlCitations.mockRejectedValue(down)
    const requests = startContentImpact({ clientSlug: SLUG, compareRange: 'previous_period', audience: 'internal' })
    const missing = { rows: [], totalCitationCount: 0, complete: false }
    expect(await requests.ownedCitations).toEqual({ status: 'fulfilled', value: { owned: missing, ownedPrior: missing } })
    await all(requests)
    expect(errorLog.mock.calls).toEqual([
      ['[content-impact] Owned URL citations current error:', down],
      ['[content-impact] Owned URL citations prior error:', down],
    ])
  })

  it('never rejects unhandled, even when nothing ever reads the results', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      failAll()
      startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'internal' })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(errorLog).toHaveBeenCalledTimes(18) // they did all fail
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  // The tab reads the client row first, so this is a second read failing after the first one answered.
  it('nor does the client row, which the prompt gaps walk reads too', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      getClientBySlug.mockRejectedValue(new Error('the database is down'))
      const requests = startContentImpact({ clientSlug: SLUG, dateRange: AUGUST, compareRange: 'previous_year', audience: 'client' })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(unhandled).not.toHaveBeenCalled()
      expect((await requests.clientRow).status).toBe('rejected')
      expect(await requests.coverageGapsPrior).toEqual({ status: 'fulfilled', value: null }) // not known to be allowed: no walk
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})
