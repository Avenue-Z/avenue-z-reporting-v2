// Every request Content Impact makes, started at once and each made once per page. Sections await only the fields they
// show. Server-only. Call it only for a client with a Peec project (content-impact.tsx checks that first).
import { auth } from '@/auth'
import { getPeecOverview, type PeecOverview, type TopDomain } from '@/lib/peec/client'
import { getUrlCitations, getOwnedUrlCitations, type UrlCitation } from '@/lib/peec/url-citations'
import { planOwnedCitations } from '@/lib/peec/owned-citations-plan'
import { getCoverageProjection, EMPTY_COVERAGE_PROJECTION, type CoverageProjection } from '@/lib/peec/coverage-projection'
import type { BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'
import { getContentCalendarData } from '@/lib/content-calendar/client'
import type { ContentCalendarData } from '@/lib/content-calendar/types'
import { toCalendarPages, type CalendarPage } from '@/lib/content-calendar/pages'
import { ga4Query, parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import type { GA4ReportResult, GA4Row } from '@/lib/ga4/types'
import { getFirstVisitDates, timingAnchors, timingUniverse, ORGANIC_SEARCH_CHANNEL, type FirstVisits } from '@/lib/ga4/first-visit'
import { getClientBySlug } from '@/lib/db/queries'
import { hasLeadEvents, leadEventFilter } from '@/lib/ga4/lead-events'
import type { Ga4Config } from '@/lib/db/schema'
import { isClientVisible } from '@/lib/report-sections/mutations'
import { loadBotVsHumanScatter } from '../bot-vs-human-scatter-data'
import { PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID } from '../prompt-gaps'
import type { ReportAudience } from '../ctx'

/** A request that never rejects: its result says whether it answered. */
export type Settled<T> = Promise<PromiseSettledResult<T>>

/** What a settled request answered, or null when it failed. */
export const valueOf = <T>(result: PromiseSettledResult<T>): T | null => (result.status === 'fulfilled' ? result.value : null)

/** A settled GA4 request's rows. Null when it failed or was never made: -- is reserved for that, 0 stays 0. */
export const rowsOf = (result: PromiseSettledResult<GA4ReportResult | null>): GA4Row[] | null => valueOf(result)?.rows ?? null

type Dates = { startDate: string; endDate: string }

/** Prior fields are fulfilled with null, [] or the empty coverage when no comparison is picked. */
export type ContentImpactRequests = {
  mainDates: Dates
  mainIso: string
  /** Null when no comparison is picked. */
  compareDates: Dates | null
  compareIso: string | null

  overview: Settled<PeecOverview>
  /** Null when the client has no content calendar. */
  calendar: Settled<ContentCalendarData | null>
  calendarPages: Settled<CalendarPage[]>
  perPath: Settled<GA4ReportResult>
  perPathPrior: Settled<GA4ReportResult | null>
  pathSource: Settled<GA4ReportResult>
  pathSourcePrior: Settled<GA4ReportResult | null>
  pathChannel: Settled<GA4ReportResult | null>
  pathChannelPrior: Settled<GA4ReportResult | null>
  traffic: Settled<GA4ReportResult | null>
  trafficPrior: Settled<GA4ReportResult | null>
  /** Organic Search users and key events. Prior is null when no comparison is picked. */
  organicEngagement: Settled<GA4ReportResult>
  organicEngagementPrior: Settled<GA4ReportResult | null>
  /** Organic Search lead-event counts. Null when the client has no lead-event allowlist (key events count instead). */
  organicLeads: Settled<GA4ReportResult | null>
  organicLeadsPrior: Settled<GA4ReportResult | null>
  urlCitations: Settled<UrlCitation[]>
  urlCitationsPrior: Settled<UrlCitation[]>
  ownedCitations: Settled<Awaited<ReturnType<typeof planOwnedCitations>>>
  coverage: Settled<CoverageProjection>
  coveragePrior: Settled<CoverageProjection>
  /** The previous period's coverage for Prompt gaps. Null when coveragePrior already is that period, or gaps aren't shown. */
  coverageGapsPrior: Settled<CoverageProjection | null>
  /** Null when no new published page has a date to measure from. */
  firstVisits: Settled<FirstVisits | null>
  /** Null when the crawler section is hidden from the client the page is for. */
  scatter: Settled<BotVsHumanScatterView | null>
  clientRow: Settled<Awaited<ReturnType<typeof getClientBySlug>>>
  session: Settled<Awaited<ReturnType<typeof readSession>>>
}

// auth() is overloaded, so its type is read through this call.
const readSession = () => auth()

/** Settles a request as soon as it is made, so a failure nobody has read yet can't reject unhandled, and logs it once. */
function settle<T>(request: Promise<T>, failure?: string): Settled<T> {
  return Promise.allSettled([request]).then(([result]) => {
    if (failure && result.status === 'rejected') console.error(failure, result.reason)
    return result
  })
}

const ORGANIC_FILTER = {
  filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT' as const, value: ORGANIC_SEARCH_CHANNEL, caseSensitive: true } },
}

export function ownDomainsOf(p: PeecOverview | null): TopDomain[] {
  return (p?.topDomains ?? []).filter(d => d.type === 'Own')
}

/** D-18: the host bare calendar paths resolve against; null when Peec lists no Own domain. */
function primaryOwnedDomainOf(p: PeecOverview | null): string | null {
  return (ownDomainsOf(p)[0]?.domain ?? '')
    .trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') || null
}

export function startContentImpact({ clientSlug, dateRange, fixedRange, compareRange, audience, skipCrawlers = false }: {
  clientSlug: string
  /** The range as the page was given it: a preset by its name, or none for Last 30 Days. */
  dateRange?: string
  /** New view only: the dates `dateRange` stood for when the page started, which every request then uses. */
  fixedRange?: string
  compareRange?: string
  audience: ReportAudience
  /** The page leaves the crawler section out, so its visits are not fetched. */
  skipCrawlers?: boolean
}): ContentImpactRequests {
  // On an old view some requests take the range as given, a preset by its name, and others its ISO dates. Keep each as it
  // is: the overview is cached under the preset's name and shared with the Overview tab. The new view gives them all its
  // fixed dates, which the new Overview shares the same way.
  const named = dateRange ?? 'last_30_days'
  const range = fixedRange ?? named
  const mainDates = parseDateRange(range)
  const mainIso = `${mainDates.startDate},${mainDates.endDate}`

  // FB-034: prior data is fetched only when the reader turned a comparison on in the date picker, so deltas show
  // "when you have a comparison period turned on", not always.
  // FB-035 hotfix: compareRange is a magic string like 'previous_period', which parseDateRange does NOT handle: it
  // falls through to its default (last 30 days), making prior == main and every delta 0. Use deriveCompareRange.
  const compareDates = compareRange ? deriveCompareRange(range, compareRange) : null
  const compareIso = compareDates ? `${compareDates.startDate},${compareDates.endDate}` : null
  const previousPeriodDates = deriveCompareRange(range, 'previous_period')

  // C1(d): requests that depend on the Peec overview or the calendar start as soon as those answer.
  const overviewP = getPeecOverview(clientSlug, range)  // multi-client: uses peecCustomerProjectId from config; honors the page date range
  // §D: AI crawler visits (Profound) vs. human GA4 sessions per page, same days on both axes.
  const scatterP = skipCrawlers ? Promise.resolve(null) : loadBotVsHumanScatter(clientSlug, mainDates.startDate, mainDates.endDate)
  const calendarP = getContentCalendarData(clientSlug)        // null when contentCalendarSheetId not configured
  const clientRowP = getClientBySlug(clientSlug)              // React.cache-memoized; prompt-gaps visibility + decline threshold + GA4 connected
  const overviewOrNullP = overviewP.catch(() => null)
  // Merged content table (D-5): owned hosts only exist once Peec's overview resolves.
  const ownedCitationsP = overviewOrNullP.then((p) => planOwnedCitations({
    clientSlug,
    ownedHosts: ownDomainsOf(p).map(d => d.domain),
    dateRange: named,  // compared only for a range named last_30_days, whatever dates the same days have
    compareDates,
    fetcher: getOwnedUrlCitations,
    onError: (which, reason) => console.error(`[content-impact] Owned URL citations ${which} error:`, reason),
  }))
  // D-18: bare calendar paths resolve against the primary owned domain, so pages wait for both.
  const calendarPagesP = Promise.all([calendarP, overviewOrNullP])
    .then(([cal, p]) => toCalendarPages(cal?.rows ?? [], primaryOwnedDomainOf(p)))
  // §C (D-1, D-9): first visits for the New published pages, from publish date to today.
  const today = new Date().toISOString().slice(0, 10)
  const firstVisitsP = calendarPagesP.then((pages) => {
    const anchors = timingAnchors(timingUniverse(pages))
    return anchors.length > 0 ? getFirstVisitDates(clientSlug, anchors, today) : null
  })
  // D-16 prompt gaps always compare to the previous period: the comparison's own walk when that's what is picked,
  // else one more. A client viewer with the block off never sees gaps, so the extra walk is skipped for them.
  const coverageGapsPriorP = compareRange !== 'previous_period' && previousPeriodDates
    ? clientRowP.catch(() => null).then((row) =>
        audience === 'internal' || isClientVisible(row?.reportSectionConfig, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID)
          ? getCoverageProjection(clientSlug, previousPeriodDates)
          : null)
    : Promise.resolve(null)

  // Organic Users / Key Events: the client's lead-event allowlist decides which key-event query runs, so it waits for the row.
  // A client row that can't be read counts as no allowlist, and the tile falls back to GA4's keyEvents.
  const ga4ConfigP: Promise<Ga4Config | null> = clientRowP.then((row) => (hasLeadEvents(row?.ga4Config) ? (row?.ga4Config ?? null) : null), () => null)
  const organicEngagementQuery = (dateRange: string) => ga4Query({
    clientSlug,
    dateRange,
    metrics: ['activeUsers', 'keyEvents'],
    dimensions: ['sessionDefaultChannelGroup'],
    limit: 10,
    dimensionFilter: ORGANIC_FILTER,
  })
  const organicLeadsQuery = (dateRange: string) => ga4ConfigP.then((config) => config
    ? ga4Query({
        clientSlug,
        dateRange,
        metrics: ['eventCount'],
        dimensions: ['sessionDefaultChannelGroup', 'eventName'],
        limit: 1000,
        dimensionFilter: { andGroup: { expressions: [ORGANIC_FILTER, leadEventFilter(config)!] } },
      })
    : null)

  return {
    mainDates,
    mainIso,
    compareDates,
    compareIso,

    overview: settle(overviewP, '[content-impact] Peec error:'),
    calendar: settle(calendarP, '[content-impact] Content calendar error:'),
    calendarPages: settle(calendarPagesP),  // fails only with the calendar, which is logged above
    // Page-level sessions for Section B -- requires ga4PropertyId
    perPath: settle(ga4Query({
      clientSlug,
      dateRange: range,
      metrics: ['sessions', 'activeUsers', 'screenPageViews', 'engagementRate'],
      dimensions: ['pagePath'],
      limit: 1000,
    }), '[content-impact] GA4 error:'),
    // FB-035 §B prior-period per-path full-metrics (Engagement Rate prior)
    perPathPrior: settle(clientSlug && compareIso
      ? ga4Query({
          clientSlug,
          dateRange: compareIso,
          metrics: ['sessions', 'activeUsers', 'screenPageViews', 'engagementRate'],
          dimensions: ['pagePath'],
          limit: 1000,
        })
      : Promise.resolve(null), '[content-impact] GA4 per-path prior error:'),
    // §B per-path AI-referred sessions (all engines)
    pathSource: settle(ga4Query({
      clientSlug,
      dateRange: range,
      metrics: ['sessions'],
      dimensions: ['pagePath', 'sessionSource'],
      limit: 2000,
    }), '[content-impact] GA4 path/source error:'),
    // FB-035 §B prior-period per-path × source (AI Referral Traffic per-page prior)
    pathSourcePrior: settle(clientSlug && compareIso
      ? ga4Query({
          clientSlug,
          dateRange: compareIso,
          metrics: ['sessions'],
          dimensions: ['pagePath', 'sessionSource'],
          limit: 2000,
        })
      : Promise.resolve(null), '[content-impact] GA4 AI per-path prior error:'),
    // FB-035 §B current-period per-path × channel-group (Organic Sessions per page, current)
    pathChannel: settle(clientSlug
      ? ga4Query({
          clientSlug,
          dateRange: mainIso,
          metrics: ['sessions'],
          dimensions: ['pagePath', 'sessionDefaultChannelGroup'],
          limit: 2000,
        })
      : Promise.resolve(null), '[content-impact] GA4 channel-group main error:'),
    // FB-035 §B prior-period per-path × channel-group (Organic Sessions per page, prior)
    pathChannelPrior: settle(clientSlug && compareIso
      ? ga4Query({
          clientSlug,
          dateRange: compareIso,
          metrics: ['sessions'],
          dimensions: ['pagePath', 'sessionDefaultChannelGroup'],
          limit: 2000,
        })
      : Promise.resolve(null), '[content-impact] GA4 channel-group prior error:'),
    // FB-034: sessionSource × sessionDefaultChannelGroup for §A KPI cards.
    // Single shape, run for both main + prior so we can compute AI Referral
    // Traffic and Organic Traffic + their deltas off two queries instead of
    // four. limit 1000 because (source × channel-group) cardinality is small.
    traffic: settle(clientSlug
      ? ga4Query({
          clientSlug,
          dateRange: mainIso,
          metrics: ['sessions'],
          dimensions: ['sessionSource', 'sessionDefaultChannelGroup'],
          limit: 1000,
        })
      : Promise.resolve(null), '[content-impact] GA4 §A traffic main error:'),
    trafficPrior: settle(clientSlug && compareIso
      ? ga4Query({
          clientSlug,
          dateRange: compareIso,
          metrics: ['sessions'],
          dimensions: ['sessionSource', 'sessionDefaultChannelGroup'],
          limit: 1000,
        })
      : Promise.resolve(null), '[content-impact] GA4 §A traffic prior error:'),
    organicEngagement: settle(organicEngagementQuery(mainIso), '[content-impact] GA4 organic engagement main error:'),
    organicEngagementPrior: settle(compareIso ? organicEngagementQuery(compareIso) : Promise.resolve(null), '[content-impact] GA4 organic engagement prior error:'),
    organicLeads: settle(organicLeadsQuery(mainIso), '[content-impact] GA4 organic leads main error:'),
    organicLeadsPrior: settle(compareIso ? organicLeadsQuery(compareIso) : Promise.resolve(null), '[content-impact] GA4 organic leads prior error:'),
    urlCitations: settle(getUrlCitations(clientSlug), '[content-impact] URL citations error:'),
    // FB-035 §B prior-period url-citations (Citation Share delta + AI Citations prior)
    urlCitationsPrior: settle(compareDates
      ? getUrlCitations(clientSlug, { startDate: compareDates.startDate, endDate: compareDates.endDate })
      : Promise.resolve<UrlCitation[]>([]), '[content-impact] URL citations prior error:'),
    ownedCitations: settle(ownedCitationsP),  // logs each failed period itself
    // CI-1: the selected date range, so the Prompt Coverage value itself moves with the page date picker.
    coverage: settle(
      getCoverageProjection(clientSlug, { startDate: mainDates.startDate, endDate: mainDates.endDate }),
      '[content-impact] Coverage error:',
    ),
    // FB-035 §B prior-period coverage (Prompt Coverage delta)
    coveragePrior: settle(compareDates
      ? getCoverageProjection(clientSlug, { startDate: compareDates.startDate, endDate: compareDates.endDate })
      : Promise.resolve(EMPTY_COVERAGE_PROJECTION), '[content-impact] Coverage prior error:'),
    coverageGapsPrior: settle(coverageGapsPriorP, '[content-impact] Prompt gaps prior error:'),
    firstVisits: settle(firstVisitsP, '[content-impact] GA4 §C timing error:'),
    scatter: settle(scatterP),  // never rejects: it logs its own failures
    clientRow: settle(clientRowP),
    session: settle(readSession()),  // INTERNAL_ADMIN gets the Prompt gaps switch
  }
}
