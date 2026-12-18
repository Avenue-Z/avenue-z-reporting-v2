// What each Content Impact request answers for an invented client, "Harbor" (harbor.example). Every name and figure here
// is made up. Each answer depends on the arguments, the period above all, so a swapped argument changes the page.
import type { PeecOverview } from '@/lib/peec/client'
import type { CoverageProjection, OtherSite } from '@/lib/peec/coverage-projection'
import type { OwnedUrlCitations, UrlCitation } from '@/lib/peec/url-citations'
import type { BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'
import type { ContentCalendarData, ContentCalendarRow } from '@/lib/content-calendar/types'
import type { FirstVisits, TimingAnchor } from '@/lib/ga4/first-visit'
import type { GA4QueryParams, GA4ReportResult, GA4Row } from '@/lib/ga4/types'
import { resolveDateRange } from '@/lib/date-range'
import { urlJoinKey } from '@/lib/url'
import { FIXTURE_PEEC_CTX } from '../../parts/__fixtures__/peec-ctx'

export const SLUG = 'harbor'
export const TODAY = '2026-09-15'
export const AUGUST = 'custom:2026-08-01,2026-08-31'

type Window = { startDate: string; endDate: string }

/** Index into every triple of figures below: [the report's period, the period before it, the same period last year]. */
const PERIODS: Record<string, 0 | 1 | 2> = {
  '2026-08-01,2026-08-31': 0,
  '2026-07-01,2026-07-31': 1,
  '2025-08-01,2025-08-31': 2,
  // last_30_days on TODAY, and the 30 days before
  '2026-08-16,2026-09-14': 0,
  '2026-07-17,2026-08-15': 1,
}
function periodOf({ startDate, endDate }: Window): 0 | 1 | 2 {
  const period = PERIODS[`${startDate},${endDate}`]
  if (period === undefined) throw new Error(`harbor: no answer for ${startDate} to ${endDate}`)
  return period
}

export const clientRow = {
  slug: SLUG,
  peecCustomerProjectId: 'harbor-project',
  ga4PropertyId: 'harbor-property' as string | null,
  // Prompt gaps is off for clients, and only a fall of 1.5 ranks or more counts as declining (the default is 1).
  reportSectionConfig: { 'peec-ai:content-impact': { thresholds: { 'prompt-gaps.decline': 1.5 } } },
}

/** The same client with a start month (`YYYY-MM`): a range whose last day is in it, or later, draws the new view. */
export const clientFrom = (designFrom: string) =>
  ({ ...clientRow, reportSectionConfig: { ...clientRow.reportSectionConfig, 'peec-ai': { designFrom } } })

/** The same client with commentary on for this tab. */
export const withCommentary = (client: typeof clientRow) => {
  const tab = 'peec-ai:content-impact' as const
  const config = client.reportSectionConfig
  return { ...client, id: 'harbor-id', reportSectionConfig: { ...config, [tab]: { ...config[tab], sharedParts: [{ id: 'commentary', version: 1 }] } } }
}

/** The same client with Prompt gaps open to its own people. */
export const withGapsOpen = (client: typeof clientRow) => {
  const tab = 'peec-ai:content-impact' as const
  const config = client.reportSectionConfig
  return { ...client, reportSectionConfig: { ...config, [tab]: { ...config[tab], clientVisible: ['prompt-gaps'] } } }
}

/** The same client with the AI crawler section hidden from its own people. */
export const withCrawlersHidden = (client: typeof clientRow) => {
  const tab = 'peec-ai:content-impact' as const
  const config = client.reportSectionConfig
  return { ...client, reportSectionConfig: { ...config, [tab]: { ...config[tab], clientHidden: ['crawlers'] } } }
}

// ── Peec ─────────────────────────────────────────────────────────────────────

const domain = (name: string, type: string, citationCount: number, priorCitationCount: number) => ({
  domain: name, type, citationCount, priorCitationCount,
  retrieved: 40, retrievedDelta: 2, citationRate: 12, citationRateDelta: 1,
})

const prompt = (
  id: string, text: string, group: string,
  positionByModel: PeecOverview['trackedPrompts'][number]['positionByModel'] = {},
  priorPositionByModel: PeecOverview['trackedPrompts'][number]['priorPositionByModel'] = {},
): PeecOverview['trackedPrompts'][number] => ({
  id, text, group, positionByModel, priorPositionByModel,
  topicSource: 'provider', sources: ['ChatGPT'], visibility: 50, sov: 20, position: 3,
})

export const PROMPTS = [
  prompt('p1', 'how do tide tables work', 'Learning', { ChatGPT: 1, Perplexity: 2 }, { ChatGPT: 3, Perplexity: 3 }),
  prompt('p2', 'best boat repair near me', 'Services'),
  prompt('p3', 'which knot holds best', 'Learning', { ChatGPT: 4 }, { ChatGPT: 2 }),
  prompt('p4', 'how to moor in wind', 'Learning', { ChatGPT: 5, Gemini: 4 }, { ChatGPT: 2, Gemini: 3 }),
  prompt('p5', 'how often to service an anchor', '', { Perplexity: 3.2 }, { Perplexity: 2 }),
  prompt('p6', 'boat repair prices compared', 'Services'),
]

export function overview(_slug: string, dateRange: string): PeecOverview {
  if (periodOf(resolveDateRange(dateRange)) !== 0) throw new Error('harbor: the overview is read for the report period only')
  return {
    ...(FIXTURE_PEEC_CTX.data as PeecOverview),
    topDomains: [
      domain('www.harbor.example', 'Own', 74, 59),
      domain('rival-marine.example', 'Competitor', 61, 70),
      domain('blog.harbor.example', 'Own', 9, 4),
      domain('boating-news.example', 'Editorial', 44, 40),
      domain('second-rival.example', 'Competitor', 18, 11),
    ],
    trackedPrompts: PROMPTS,
    totalCitations: 400,
    yourBrandCitations: 83,
    totalCitationsPrior: 350,
    yourBrandCitationsPrior: 63,
    domainCitationsByModel: {
      'www.harbor.example': { ChatGPT: 40, Perplexity: 24, Gemini: 10 },
      'blog.harbor.example': { Perplexity: 9 },
      'rival-marine.example': { ChatGPT: 30, Gemini: 31 },
    },
  }
}

const site = (url: string, citationCount: number, namesCompetitor: boolean): OtherSite =>
  ({ url, urlKey: urlJoinKey(url)!, citationCount, namesCompetitor })

/** Prompt ids citing owned pages in each period, per AI model and per page. */
const OWNED_PROMPTS: { byDomain: Record<string, Record<string, string[]>>; byUrl: Record<string, string[]> }[] = [
  {
    byDomain: { 'harbor.example': { ChatGPT: ['p1', 'p4'], Gemini: ['p4'], Perplexity: ['p1'] }, 'blog.harbor.example': { Perplexity: ['p5'] } },
    byUrl: { 'harbor.example/guides/tide-tables': ['p1', 'p4'], 'harbor.example/guides/knots': ['p4'], 'blog.harbor.example/anchor-care': ['p5'] },
  },
  {
    byDomain: { 'harbor.example': { ChatGPT: ['p1', 'p3', 'p4'], Perplexity: ['p1'] }, 'blog.harbor.example': { Perplexity: ['p5'] } },
    byUrl: { 'harbor.example/guides/tide-tables': ['p1'], 'harbor.example/guides/knots': ['p1', 'p3'], 'blog.harbor.example/anchor-care': ['p5'] },
  },
  {
    byDomain: { 'harbor.example': { ChatGPT: ['p2'], Gemini: ['p2'] }, 'blog.harbor.example': {} },
    byUrl: { 'harbor.example/guides/knots': ['p2'] },
  },
]

export function coverage(_slug: string, window: Window): CoverageProjection {
  const { byDomain, byUrl } = OWNED_PROMPTS[periodOf(window)]
  const unique = (ids: string[]) => [...new Set(ids)]
  const ownedByModel: Record<string, string[]> = {}
  for (const models of Object.values(byDomain)) {
    for (const [model, ids] of Object.entries(models)) ownedByModel[model] = unique([...(ownedByModel[model] ?? []), ...ids])
  }
  return {
    promptIdsByDomain: {
      ...Object.fromEntries(Object.entries(byDomain).map(([host, models]) => [host, unique(Object.values(models).flat())])),
      'rival-marine.example': ['p2', 'p6'],
    },
    promptIdsByDomainByModel: byDomain,
    promptIdsByUrlKey: byUrl,
    tagIdsByDomain: { 'harbor.example': ['t1'] },
    tagIdsByUrlKey: {},
    tagNameById: { t1: 'Learning' },
    complete: true,
    duplicateRows: 0,
    ownedPromptIds: unique(Object.values(ownedByModel).flat()),
    ownedPromptIdsByModel: ownedByModel,
    otherSitesByPrompt: {
      p2: { urls: [site('https://rival-marine.example/repair', 21, true), site('https://boating-news.example/yards', 9, false)], more: 0 },
      p6: { urls: [site('https://second-rival.example/prices', 7, true)], more: 4 },
    },
  }
}

/** [url, title, citations in each period (null: not cited), competitors named]. */
const CITED: [string, string | null, [number | null, number | null, number | null], string[]][] = [
  ['https://www.harbor.example/guides/tide-tables', 'Tide tables', [40, 25, 10], []],
  ['https://www.harbor.example/guides/knots/', 'Knots', [22, 30, 12], []],
  ['https://www.harbor.example/about', 'About Harbor', [12, 4, 6], []],
  ['https://blog.harbor.example/anchor-care', null, [9, 4, 2], []],
  ['https://rival-marine.example/repair', 'Repairs', [61, 70, 33], ['Rival Marine']],
  ['https://boating-news.example/yards', 'Yards reviewed', [44, null, 40], ['Rival Marine', 'Second Rival']],
  ['https://second-rival.example/prices', 'Prices', [null, 18, 5], ['Second Rival']],
]
function citedRows(period: 0 | 1 | 2): UrlCitation[] {
  return CITED.flatMap(([url, title, counts, competitorBrandNames]) => {
    const citationCount = counts[period]
    const mentionsYourBrand = competitorBrandNames.length === 0
    return citationCount === null ? [] : [{
      url, title, citationCount, competitorBrandNames, mentionsYourBrand,
      urlKey: urlJoinKey(url)!,
      domain: new URL(url).hostname.replace(/^www\./, ''),
      classification: null, citationRate: 1, citationAvg: 1.5, engines: ['ChatGPT'], mentionedBrandIds: [],
    }]
  })
}

/** No window means Peec's own last 30 days. */
export function urlCitations(_slug: string, window?: Window): UrlCitation[] {
  return citedRows(window ? periodOf(window) : 0)
}

export function ownedCitations(_slug: string, hosts: string[], window?: Window): OwnedUrlCitations {
  const period = window ? periodOf(window) : 0
  const owned = new Set(hosts.map((host) => host.replace(/^www\./, '')))
  return { rows: citedRows(period).filter((c) => owned.has(c.domain)), totalCitationCount: [500, 420, 310][period], complete: true }
}

// ── Content calendar ─────────────────────────────────────────────────────────

const planned = (
  topic: string, url: string | null, contentAction: ContentCalendarRow['contentAction'], publishDate: string | null, status = 'Published',
): ContentCalendarRow => ({
  topic, url, contentAction, publishDate, status,
  contentType: 'Guide', updateDate: null, matchStatus: 'unknown', aiCitations: null, aiBotVisits: null,
})

const CALENDAR = [
  planned('Tide tables explained', 'https://www.harbor.example/guides/tide-tables/', 'new', '2026-06-10'),
  planned('Ten knots', 'https://harbor.example/guides/knots', 'new', '2026-02-02'),
  planned('Ten knots, refreshed', 'https://harbor.example/guides/knots/', 'optimized', '2026-05-04'),
  planned('Boat repair', 'https://harbor.example/services/repair', 'optimized', '2026-07-01'),
  planned('Mooring in wind', '/guides/mooring', 'new', '2026-07-20'), // a bare path: needs the owned domain from Peec
  planned('Rigging', 'https://harbor.example/guides/rigging', 'new', '2026-10-01', 'Planned'),
  planned('Anchor care', 'https://blog.harbor.example/anchor-care', 'other', '2026-03-03'),
  planned('Winter storage', null, 'new', null, 'Planned'),
]

export function calendar(): ContentCalendarData {
  return { rows: CALENDAR, plannedCount: 8, liveCount: 6, newCount: 5, optimizedCount: 2, unmatchedCount: 3 }
}

// ── GA4 ──────────────────────────────────────────────────────────────────────

type Figures<T> = [now: T | null, before: T | null, lastYear: T | null]

/** Sessions and engagement rate per page. GA4 keeps a path with and without its trailing slash apart. Null: no row. */
const PAGES: [string, Figures<[number, number]>][] = [
  ['/guides/tide-tables', [[300, 0.62], [210, 0.5], [90, 0.4]]],
  ['/guides/tide-tables/', [[100, 0.42], [70, 0.7], [30, 0.2]]],
  ['/guides/knots', [[180, 0.55], [240, 0.61], [150, 0.35]]],
  ['/guides/mooring', [[75, 0.71], null, null]],
  ['/services/repair', [[420, 0.33], [390, 0.31], [510, 0.45]]],
  ['/anchor-care', [[64, 0.48], [80, 0.52], [12, 0.25]]],
  ['/about', [[55, 0.2], [50, 0.25], [61, 0.3]]],
]

const PAGE_SOURCES: [string, string, Figures<number>][] = [
  ['/guides/tide-tables', 'chatgpt.com', [34, 20, 5]],
  ['/guides/tide-tables/', 'perplexity.ai', [11, 6, 2]],
  ['/guides/tide-tables', 'google', [200, 150, 70]],
  ['/guides/knots', 'chatgpt.com', [12, 19, 8]],
  ['/guides/mooring', 'claude.ai', [7, null, null]],
  ['/services/repair', 'google', [300, 280, 400]],
  ['/anchor-care', 'perplexity.ai', [null, 5, 1]],
  ['/about', 'chatgpt.com', [3, 4, 9]],
]

const PAGE_CHANNELS: [string, string, Figures<number>][] = [
  ['/guides/tide-tables', 'Organic Search', [190, 140, 66]],
  ['/guides/tide-tables/', 'Organic Search', [41, 22, 10]],
  ['/guides/tide-tables', 'Referral', [60, 40, 9]],
  ['/guides/knots', 'Organic Search', [101, 160, 88]],
  ['/guides/mooring', 'Organic Search', [38, null, null]],
  ['/services/repair', 'Organic Search', [290, 270, 377]],
  ['/anchor-care', 'Email', [50, 61, 7]],
  ['/about', 'Organic Search', [null, 13, 21]],
]

const SOURCE_CHANNELS: [string, string, Figures<number>][] = [
  ['google', 'Organic Search', [1310, 1120, 1460]],
  ['bing', 'Organic Search', [90, 101, 77]],
  ['google', 'Paid Search', [222, 180, 205]],
  ['chatgpt.com', 'Referral', [61, 47, 22]],
  ['perplexity.ai', 'Organic Search', [17, 11, 3]],
  ['newsletter', 'Email', [140, 133, 98]],
]

/** Organic Search users and key events, per period. */
const ORGANIC_USERS: Figures<number> = [980, 870, 1010]
const ORGANIC_KEY_EVENTS: Figures<number> = [41, 33, 38]

const HOST_SOURCES: [string, string, Figures<number>][] = [
  ['www.harbor.example', 'chatgpt.com', [58, 44, 21]],
  ['blog.harbor.example', 'google', [64, 80, 12]],
]

function table(rows: [string, string, Figures<number>][], a: string, b: string, period: 0 | 1 | 2): GA4Row[] {
  return rows.flatMap(([first, second, sessions]) =>
    sessions[period] === null ? [] : [{ [a]: first, [b]: second, sessions: sessions[period] }])
}

export function ga4({ dateRange, dimensions = [], metrics }: GA4QueryParams): GA4ReportResult {
  const window = resolveDateRange(dateRange)
  const period = periodOf(window)
  const shape = dimensions.join(' x ')
  const answers: Record<string, () => GA4Row[]> = {
    pagePath: () => PAGES.flatMap(([pagePath, figures]) => {
      const f = figures[period]
      return f ? [{ pagePath, sessions: f[0], activeUsers: f[0], screenPageViews: f[0] * 2, engagementRate: f[1] }] : []
    }),
    'pagePath x sessionSource': () => table(PAGE_SOURCES, 'pagePath', 'sessionSource', period),
    'pagePath x sessionDefaultChannelGroup': () => table(PAGE_CHANNELS, 'pagePath', 'sessionDefaultChannelGroup', period),
    'sessionSource x sessionDefaultChannelGroup': () => table(SOURCE_CHANNELS, 'sessionSource', 'sessionDefaultChannelGroup', period),
    sessionDefaultChannelGroup: () => [{ sessionDefaultChannelGroup: 'Organic Search', activeUsers: ORGANIC_USERS[period], keyEvents: ORGANIC_KEY_EVENTS[period] }],
    'sessionDefaultChannelGroup x eventName': () => [{ sessionDefaultChannelGroup: 'Organic Search', eventName: 'form_submit', eventCount: ORGANIC_KEY_EVENTS[period] }],
    'hostName x sessionSource': () => table(HOST_SOURCES, 'hostName', 'sessionSource', period),
  }
  if (!answers[shape]) throw new Error(`harbor: no answer for ${shape}`)
  const rows = answers[shape]()
  return { rows, rowCount: rows.length, metadata: { ...window, metrics, dimensions } }
}

/** Days with a visit from search, and from an AI answer, per page. */
const VISITS: Record<string, { search: string[]; ai: string[] }> = {
  '/guides/tide-tables': { search: ['2026-06-01', '2026-06-13'], ai: ['2026-06-19'] },
  '/guides/knots': { search: ['2026-02-07'], ai: ['2026-03-01'] },
  '/guides/mooring': { search: ['2026-08-02'], ai: [TODAY] }, // only counted when the fetch runs up to today
}

export function firstVisits(_slug: string, anchors: TimingAnchor[], endDate: string): FirstVisits {
  const first = (days: string[] | undefined, from: string) => days?.find((day) => day >= from && day <= endDate) ?? null
  return {
    complete: true,
    byAnchor: Object.fromEntries(anchors.map(({ path, publishDate }) => [`${path} ${publishDate}`, {
      firstSearch: first(VISITS[path]?.search, publishDate),
      firstAi: first(VISITS[path]?.ai, publishDate),
    }])),
  }
}

// ── Crawler visits against human visits ──────────────────────────────────────

export function scatter(_slug: string, startDate: string, endDate: string): BotVsHumanScatterView {
  if (periodOf({ startDate, endDate }) !== 0) throw new Error('harbor: the scatter is read for the report period only')
  return {
    data: {
      points: [
        { path: '/guides/tide-tables', bots: 210, humans: 355, quadrant: 'high-bot-high-human' },
        { path: '/guides/knots', bots: 18, humans: 168, quadrant: 'low-bot-high-human' },
        { path: '/about', bots: 95, humans: 52, quadrant: 'high-bot-low-human' },
      ],
      medianBot: 95, medianHuman: 168, totalPages: 3, anyBots: true, anyHumans: true,
    },
    crawlerState: 'ok',
    crawlerFrom: startDate,
    crawlerTo: null,
    humansError: false,
    clientDomain: 'harbor.example',
  }
}
