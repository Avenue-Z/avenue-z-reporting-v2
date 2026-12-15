import { Suspense } from 'react'
import { FileText, Clock, TrendingUp, TrendingDown } from 'lucide-react'
import { SectionHeader } from './section-header'
import { PeecOnlyTabNotice } from './peec-only-notice'
import { ContentImpactSynopsis } from './content-impact-synopsis'
import type { ContentImpactSynopsisContext } from '@/lib/peec/content-impact-synopsis'
import { cn } from '@/lib/utils'
import type { TopDomain } from '@/lib/peec/client'
import { ownedPromptCoveragePctForModels } from '@/lib/peec/url-citations'
import { OWNED_UNAVAILABLE } from '@/lib/peec/owned-citations-plan'
import { EMPTY_COVERAGE_PROJECTION, coverageAvailable as isCoverageUsable } from '@/lib/peec/coverage-projection'
import { buildContentPerformanceRows, engagementRateByPath, normPath } from '@/lib/peec/content-performance-rows'
import { urlJoinKey } from '@/lib/url'
import type { AEOModel } from '@/lib/peec/models'
import { sumByModel, filterDomainRowsByModel } from '@/lib/peec/by-model'
import { isAiSource, lacksPeecProject, SHOW_AI_NARRATIVE } from '@/lib/constants'
import {
  timingUniverse, summariseTiming, timingStatus, EMPTY_TIMING, TIMING_EMPTY_COPY,
} from '@/lib/ga4/first-visit'
import { formatDaysToFirst } from '@/lib/ga4/format-speed'
import type { BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'
import BotVsHumanScatter from '@/components/report-sections/peec-ai/bot-vs-human-scatter'
import type { SlopeChartInput } from '@/lib/peec/slope-chart'
import SlopeChart from '@/components/report-sections/peec-ai/slope-chart'
import type { ReportAudience } from './ctx'
import { ContentPerformanceTable } from './content-performance-table'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { aeoNewView, aeoStartMonth } from '@/lib/report-sections/aeo-design-from'
import { getClientBySlug } from '@/lib/db/queries'
import { filterCompetitorDomains, isBrandAbsent } from '@/lib/peec/competitor-tables'
import { computePromptGaps, DEFAULT_DECLINE_THRESHOLD } from '@/lib/peec/prompt-gaps'
import { isClientVisible } from '@/lib/report-sections/mutations'
import { PromptGapsBlock, gatedPromptGaps, canToggleClientVisibility, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID } from './prompt-gaps'
import { startContentImpact, ownDomainsOf } from './content-impact-sections/requests'

// ---------------------------------------------------------------------------
// Content Impact Tracker
// PRD Sections A-J -- full spec implementation
//
// Live data (always):     Peec AI (brand visibility, citations, editorial domains)
// Live data (per-client): Content Calendar Google Sheet (when contentCalendarSheetId set)
// Pending per-client:     GA4 page-level sessions, GSC
//
// Content calendar unlocks Sections A (KPI counts), B (content performance
// table), D (new vs optimized lift), and Section J (richer recommendations).
// ---------------------------------------------------------------------------

// ─── UI atoms ─────────────────────────────────────────────────────────────────

function SectionCard({
  title,
  description,
  chart = false,
  children,
}: {
  title: string
  description?: string
  /** A card holding a chart: one unbreakable block in the PDF export. */
  chart?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-white/[0.06] bg-bg-surface p-6" {...(chart ? { 'data-export-block': '' } : {})}>
      {/* In the PDF export the title stays on the page of what follows it. */}
      <div data-export-keep-with-next="">
        <h3 className="text-sm font-bold text-white">{title}</h3>
        {description && <p className="mt-1 text-xs text-text-muted">{description}</p>}
      </div>
      {children}
    </div>
  )
}

function KpiCard({
  label,
  value,
  hint,
  live,
  delta,
  invertDelta,
  deltaMode = 'pct',
}: {
  label: string
  value: string
  hint: string
  live?: boolean
  delta?: number
  invertDelta?: boolean
  /** 'pp' = percentage-point change (absolute); 'pct' = relative percent change. Default: 'pct'. */
  deltaMode?: 'pp' | 'pct'
}) {
  const positive = invertDelta ? (delta != null && delta <= 0) : (delta != null && delta >= 0)
  const deltaSuffix = deltaMode === 'pp' ? 'pp' : '%'
  return (
    <div className="rounded-xl border border-white/[0.08] bg-bg-surface p-4">
      <p className="text-xs font-bold uppercase tracking-widest text-text-muted">{label}</p>
      <p className={cn('mt-2 text-2xl font-bold tabular-nums', live ? 'text-white' : 'text-white/20')}>
        {value}
      </p>
      {delta !== undefined && (
        <p className={cn('mt-1 text-sm font-bold', positive ? 'text-[#60FF80]' : 'text-[#FF4444]')}>
          {positive ? '↑' : '↓'} {Math.abs(delta).toFixed(1)}{deltaSuffix} vs previous period
        </p>
      )}
      <p className="mt-1 text-xs text-text-muted">{hint}</p>
    </div>
  )
}

// ─── Main async RSC ──────────────────────────────────────────────────────────

const SCATTER_UNAVAILABLE: BotVsHumanScatterView = {
  data: { points: [], medianBot: 0, medianHuman: 0, totalPages: 0, anyBots: false, anyHumans: false },
  crawlerState: 'error',
  crawlerFrom: null,
  crawlerTo: null,
  humansError: false,
  clientDomain: '',
}

/** Section C's four cards. In the PDF export the Fastest and Slowest URLs, which are the answer, print in full (the theme
 *  un-truncates inside data-export-wrap) and break anywhere, since a URL has no spaces; live they stay one truncated line. */
export function TimeToFirstCards({ medFirstSearch, medFirstAi, fastestAi, slowestAi, fastestAiUrl, slowestAiUrl }: {
  medFirstSearch: number | null
  medFirstAi: number | null
  fastestAi: number | null
  slowestAi: number | null
  fastestAiUrl: string | null
  slowestAiUrl: string | null
}) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-export-block="" data-export-wrap="">
      {[
        { icon: Clock, label: 'Median days to first search visit',     color: '#39A0FF', val: medFirstSearch, sourceUrl: null as string | null },
        { icon: Clock, label: 'Median days to first AI-referred visit', color: '#60FDFF', val: medFirstAi, sourceUrl: null as string | null },
        { icon: TrendingUp,   label: 'Fastest to first AI-referred visit',  color: '#60FF80', val: fastestAi, sourceUrl: fastestAiUrl },
        { icon: TrendingDown, label: 'Slowest to first AI-referred visit',  color: '#FF4444', val: slowestAi, sourceUrl: slowestAiUrl },
      ].map(({ icon: Icon, label, color, val, sourceUrl }) => (
        <div key={label} className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-4">
          <Icon className="h-4 w-4" style={{ color }} />
          <span className="text-[11px] font-semibold text-text-muted">{label}</span>
          <span className={cn('text-lg font-bold', val !== null ? 'text-white' : 'text-white/20')}>
            {formatDaysToFirst(val)}
          </span>
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block max-w-full truncate wrap-anywhere text-[10px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline"
              title={sourceUrl}
            >
              {sourceUrl}
            </a>
          )}
        </div>
      ))}
    </div>
  )
}

export async function ContentImpactReport({
  clientSlug,
  dateRange,
  compareRange,
  models,
  audience,
}: {
  clientSlug: string
  dateRange?: string
  compareRange?: string
  models?: AEOModel[] | null
  /** Who the report is for. Required so every caller states it; gates the internal-only prompt gaps block. */
  audience: ReportAudience
}) {
  // A client with no Peec project has no data for this tab; render nothing that could fetch.
  const clientRow = await getClientBySlug(clientSlug)
  if (lacksPeecProject(clientRow ?? {})) return <PeecOnlyTabNotice />
  // An old view leaves out the commentary written for the new one (spec 6.2); the same range the tab draws by.
  const oldViewStart = aeoNewView(clientRow, dateRange) ? null : aeoStartMonth(clientRow)

  // Every request starts here, at once; each result says whether it answered, and a failure is already logged.
  const requests = startContentImpact({ clientSlug, dateRange, compareRange, audience })
  const { compareDates, compareIso } = requests
  const [
    peecResult,
    calendarResult,
    ga4Result,
    urlCitationsResult,
    coverageResult,
    ga4AiPathResult,
    ga4TrafficMainResult,
    ga4TrafficPriorResult,
    urlCitationsPriorResult,
    coveragePriorResult,
    ga4PerPathPriorResult,
    ga4AiPathPriorResult,
    ga4ChannelMainResult,
    ga4ChannelPriorResult,
    scatterResult,
    clientRowResult,
    sessionResult,
    coverageGapsPriorResult,
    ownedCitationsResult,
    calendarPagesResult,
    firstVisitsResult,
  ] = await Promise.all([
    requests.overview,
    requests.calendar,
    requests.perPath,
    requests.urlCitations,
    requests.coverage,
    requests.pathSource,
    requests.traffic,
    requests.trafficPrior,
    requests.urlCitationsPrior,
    requests.coveragePrior,
    requests.perPathPrior,
    requests.pathSourcePrior,
    requests.pathChannel,
    requests.pathChannelPrior,
    requests.scatter,
    requests.clientRow,
    requests.session,
    requests.coverageGapsPrior,
    requests.ownedCitations,
    requests.calendarPages,
    requests.firstVisits,
  ])

  const peecData     = peecResult.status     === 'fulfilled' ? peecResult.value     : null
  const calendarData = calendarResult.status === 'fulfilled' ? calendarResult.value : null
  const ga4Rows      = ga4Result.status      === 'fulfilled' ? ga4Result.value.rows : null
  const urlCitations = urlCitationsResult.status === 'fulfilled' ? urlCitationsResult.value : []
  const coverage     = coverageResult.status === 'fulfilled'
    ? coverageResult.value
    : EMPTY_COVERAGE_PROJECTION
  // null when the query rejected (GA4 unconfigured / property not shared): -- is reserved for that, 0 stays 0.
  const ga4AiPathRows = ga4AiPathResult.status === 'fulfilled' ? ga4AiPathResult.value.rows : null

  // FB-034: §A KPI source rows. null = query rejected or no compareRange;
  // each derived KPI uses its own ok-check (aiPriorAvailable, organicPriorAvailable)
  // to distinguish "no prior available" from "real zero".
  const ga4TrafficMainRows = ga4TrafficMainResult.status === 'fulfilled' && ga4TrafficMainResult.value
    ? ga4TrafficMainResult.value.rows
    : null
  const ga4TrafficPriorRows = ga4TrafficPriorResult.status === 'fulfilled' && ga4TrafficPriorResult.value
    ? ga4TrafficPriorResult.value.rows
    : null

  // FB-035 §B prior-period url-citations rows. Empty array = no compareIso; null deltas handled downstream.
  const urlCitationsPrior = urlCitationsPriorResult.status === 'fulfilled' ? urlCitationsPriorResult.value : []
  // FB-035 §B prior-period coverage. Empty shape = no compareIso.
  const coveragePrior = coveragePriorResult.status === 'fulfilled'
    ? coveragePriorResult.value
    : EMPTY_COVERAGE_PROJECTION
  // FB-035 §B prior-period per-path full-metrics (used for Engagement Rate prior).
  const ga4PerPathPriorRows = ga4PerPathPriorResult.status === 'fulfilled' && ga4PerPathPriorResult.value
    ? ga4PerPathPriorResult.value.rows
    : null
  // FB-035 §B prior-period per-path × source (used for AI Referral Traffic per-page prior).
  const ga4AiPathPriorRows = ga4AiPathPriorResult.status === 'fulfilled' && ga4AiPathPriorResult.value
    ? ga4AiPathPriorResult.value.rows
    : null
  // FB-035 §B current-period per-path × channel-group (used for Organic Sessions per page current).
  const ga4ChannelMainRows = ga4ChannelMainResult.status === 'fulfilled' && ga4ChannelMainResult.value
    ? ga4ChannelMainResult.value.rows
    : null
  // FB-035 §B prior-period per-path × channel-group (used for Organic Sessions per page prior).
  const ga4ChannelPriorRows = ga4ChannelPriorResult.status === 'fulfilled' && ga4ChannelPriorResult.value
    ? ga4ChannelPriorResult.value.rows
    : null

  // ── Derived metrics ────────────────────────────────────────────────────────
  const ownDomains        = ownDomainsOf(peecData)
  const competitorDomains = (peecData?.topDomains ?? []).filter(d => d.type === 'Competitor')

  // planOwnedCitations never rejects (it settles each fetch itself); the fallback is belt and braces.
  const { owned: ownedCitations, ownedPrior: ownedCitationsPrior } = ownedCitationsResult.status === 'fulfilled'
    ? ownedCitationsResult.value
    : { owned: OWNED_UNAVAILABLE, ownedPrior: compareDates ? OWNED_UNAVAILABLE : null }

  // ── AI Citations KPI: filtered by selected models when active ───────────────
  // When a model filter is active, sum domainCitationsByModel across selected
  // models for all domains. When no filter, use the pre-aggregated total for the
  // selected date range.
  const totalCitations = models != null && peecData?.domainCitationsByModel
    ? Object.keys(peecData.domainCitationsByModel).reduce(
        (acc, domain) => acc + sumByModel(peecData!.domainCitationsByModel, domain, models),
        0,
      )
    : (peecData?.totalCitations ?? 0)

  // ── Model-filtered domain lists ──────────────────────────────────────────────
  // For Peec citation tables: when a model filter is active, recompute citationCount
  // from per-model data and apply through filterDomainRowsByModel. Falls back to
  // unfiltered domain list when no filter is set.
  const filteredOwnDomains: TopDomain[] = peecData?.domainCitationsByModel
    ? filterDomainRowsByModel(
        ownDomains,
        peecData.domainCitationsByModel,
        models ?? null,
      )
    : ownDomains

  const filteredCompetitorDomains: TopDomain[] = filterCompetitorDomains(
    competitorDomains, peecData?.domainCitationsByModel, models ?? null,
  )

  // Prompt coverage and theme coverage per domain (PRD Section H).
  // Derived from per-URL citation data (prompt_id / tag_id dimensions) joined by
  // host — not trackedPrompts[].sources, which are AI-engine ids, never domains.
  // coverageAvailable distinguishes a known 0 (domain cited by no prompt/theme)
  // from missing data (fetch failed / unconfigured / demo) → only the former
  // shows 0; the latter stays --. An incomplete walk (D-21) is missing data too (M3).
  const totalTrackedPrompts = peecData?.trackedPrompts.length ?? 0
  const coverageAvailable = isCoverageUsable(coverage)
  const coveragePriorAvailable = isCoverageUsable(coveragePrior)

  // §B · AI-referred sessions per page path (all engines). A path GA4 tracks
  // shows its real count (0 if none); a path GA4 doesn't cover stays -- (null).
  const aiPathOk = ga4AiPathRows !== null
  const aiRefByPath = new Map<string, number>()
  if (aiPathOk) {
    for (const r of ga4AiPathRows!) {
      if (!isAiSource(r.sessionSource)) continue
      const p = normPath(String(r.pagePath ?? ''))
      aiRefByPath.set(p, (aiRefByPath.get(p) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const ga4PathSet = new Set((ga4Rows ?? []).map(r => normPath(String(r.pagePath ?? ''))))
  const aiReferredForPath = (path: string | null): number | null => {
    if (!aiPathOk || !path) return null
    const np = normPath(path)
    if (!ga4PathSet.has(np)) return null
    return aiRefByPath.get(np) ?? 0
  }

  // ── §C · time-to-first search visit / AI-referred visit (D-1, D-9) ───────────
  // Universe and channel rules live in lib/ga4/first-visit.ts; the fetch starts in
  // requests.ts, chained off the calendar. Cards are -- unless every input is usable.
  const calendarPages = calendarPagesResult.status === 'fulfilled' ? calendarPagesResult.value : []
  const timingPages = timingUniverse(calendarPages)
  const firstVisits = firstVisitsResult.status === 'fulfilled' ? firstVisitsResult.value : null
  const timingState = timingStatus({
    // A failed client lookup isn't "not connected": let the fetch result decide.
    ga4Connected: clientRowResult.status === 'fulfilled' ? !!clientRowResult.value?.ga4PropertyId : true,
    calendarFailed: calendarResult.status === 'rejected',
    universeSize: timingPages.length,
    result: firstVisits,
  })
  const timing = timingState === 'ok' && firstVisits ? summariseTiming(timingPages, firstVisits.byAnchor) : EMPTY_TIMING

  // ── §D · Bot vs Human scatter (FB-037) ───────────────────────────────────────
  // Built in bot-vs-human-scatter-data.ts, which never rejects; the fallback is defensive.
  const scatter = scatterResult.status === 'fulfilled' ? scatterResult.value : SCATTER_UNAVAILABLE

  // ── §E · Slope chart inputs (FB-038) ─────────────────────────────────────────
  // Build per-path / per-url maps for all 3 metrics x 2 periods. All source
  // vars (ga4AiPathRows, ga4AiPathPriorRows, ga4ChannelMainRows,
  // ga4ChannelPriorRows, urlCitations, urlCitationsPrior) come from FB-035 and
  // are already in scope. The chart itself is compare-period gated; when
  // compareIso is null the prior arrays are empty and the component shows its
  // empty state.

  // AI Referral Traffic per page: sessions where isAiSource(sessionSource), per pagePath.
  const slopeAiReferralByPath = new Map<string, [number, number]>()
  const accAiCurrent = new Map<string, number>()
  if (ga4AiPathRows) {
    for (const r of ga4AiPathRows) {
      if (!isAiSource(r.sessionSource)) continue
      const k = urlJoinKey(String(r.pagePath ?? ''))
      if (!k) continue
      accAiCurrent.set(k, (accAiCurrent.get(k) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const accAiPrior = new Map<string, number>()
  if (ga4AiPathPriorRows) {
    for (const r of ga4AiPathPriorRows) {
      if (!isAiSource(r.sessionSource)) continue
      const k = urlJoinKey(String(r.pagePath ?? ''))
      if (!k) continue
      accAiPrior.set(k, (accAiPrior.get(k) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  for (const k of new Set<string>([...accAiCurrent.keys(), ...accAiPrior.keys()])) {
    slopeAiReferralByPath.set(k, [accAiPrior.get(k) ?? 0, accAiCurrent.get(k) ?? 0])
  }

  // Organic Search Traffic per page: sessions where channel === 'Organic Search'.
  const slopeOrganicByPath = new Map<string, [number, number]>()
  const accOrgCurrent = new Map<string, number>()
  if (ga4ChannelMainRows) {
    for (const r of ga4ChannelMainRows) {
      if (String(r.sessionDefaultChannelGroup ?? '') !== 'Organic Search') continue
      const k = urlJoinKey(String(r.pagePath ?? ''))
      if (!k) continue
      accOrgCurrent.set(k, (accOrgCurrent.get(k) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const accOrgPrior = new Map<string, number>()
  if (ga4ChannelPriorRows) {
    for (const r of ga4ChannelPriorRows) {
      if (String(r.sessionDefaultChannelGroup ?? '') !== 'Organic Search') continue
      const k = urlJoinKey(String(r.pagePath ?? ''))
      if (!k) continue
      accOrgPrior.set(k, (accOrgPrior.get(k) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  for (const k of new Set<string>([...accOrgCurrent.keys(), ...accOrgPrior.keys()])) {
    slopeOrganicByPath.set(k, [accOrgPrior.get(k) ?? 0, accOrgCurrent.get(k) ?? 0])
  }

  // Citation Share per URL: (urlCitationCount / periodTotalCitations) * 100,
  // per period independently. Period total = sum of urlCitations citationCount.
  const slopeCitationShareByUrlKey = new Map<string, { prior: number; current: number; url: string }>()
  const totalCurrentCitations = urlCitations.reduce((s, c) => s + (Number(c.citationCount) || 0), 0)
  const totalPriorCitations   = urlCitationsPrior.reduce((s, c) => s + (Number(c.citationCount) || 0), 0)
  const currentByUrlKey = new Map<string, { count: number; url: string }>()
  for (const c of urlCitations) {
    if (!c.urlKey) continue
    currentByUrlKey.set(c.urlKey, { count: Number(c.citationCount) || 0, url: c.url })
  }
  const priorByUrlKey = new Map<string, { count: number; url: string }>()
  for (const c of urlCitationsPrior) {
    if (!c.urlKey) continue
    priorByUrlKey.set(c.urlKey, { count: Number(c.citationCount) || 0, url: c.url })
  }
  for (const k of new Set<string>([...currentByUrlKey.keys(), ...priorByUrlKey.keys()])) {
    const cur = currentByUrlKey.get(k)
    const pri = priorByUrlKey.get(k)
    const currentShare = (cur && totalCurrentCitations > 0) ? (cur.count / totalCurrentCitations) * 100 : 0
    const priorShare   = (pri && totalPriorCitations > 0)   ? (pri.count / totalPriorCitations)   * 100 : 0
    const url = cur?.url ?? pri?.url ?? k
    slopeCitationShareByUrlKey.set(k, { prior: priorShare, current: currentShare, url })
  }

  const slopeInput: SlopeChartInput = {
    aiReferralByPath:      slopeAiReferralByPath,
    organicByPath:         slopeOrganicByPath,
    citationShareByUrlKey: slopeCitationShareByUrlKey,
  }
  const slopeCompareActive = compareIso !== null

  // ── FB-034 · §A Snapshot KPI derivations (Tina's 4 new metrics) ─────────────

  // Helper: sessions sum across rows filtered by predicate. Returns null only
  // when rows itself is null (query rejected); 0 means "real zero".
  const sumSessions = (
    rows: typeof ga4TrafficMainRows,
    pred: (r: { sessionSource?: unknown; sessionDefaultChannelGroup?: unknown }) => boolean,
  ): number | null => {
    if (rows === null) return null
    return rows.filter(pred).reduce((s, r) => s + (Number(r.sessions) || 0), 0)
  }

  const isAiRow = (r: { sessionSource?: unknown }) =>
    isAiSource(String(r.sessionSource ?? ''))
  const isOrganicRow = (r: { sessionDefaultChannelGroup?: unknown }) =>
    String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search'

  // KPI 1: Citation Share. Mirror Overview's definition (peec-ai/index.tsx:188).
  // Numerator: peecData.yourBrandCitations. Denominator: peecData.totalCitations.
  // Prior values come from peecData.yourBrandCitationsPrior + .totalCitationsPrior.
  const totalCitationsAllDomains = peecData?.totalCitations ?? 0
  const yourBrandCitations = peecData?.yourBrandCitations ?? 0
  const citationSharePct = totalCitationsAllDomains > 0
    ? (yourBrandCitations / totalCitationsAllDomains) * 100
    : null
  const yourBrandCitationsPrior = peecData?.yourBrandCitationsPrior ?? null
  const totalCitationsPrior = peecData?.totalCitationsPrior ?? null
  const citationSharePctPrior =
    yourBrandCitationsPrior != null && totalCitationsPrior != null && totalCitationsPrior > 0
      ? (yourBrandCitationsPrior / totalCitationsPrior) * 100
      : null
  const citationSharePctDelta =
    citationSharePct != null && citationSharePctPrior != null
      ? citationSharePct - citationSharePctPrior
      : null

  // KPI 2: Prompt Coverage. Percent of tracked prompts citing any owned domain
  // (union of prompt IDs across owned domains). Prior period uses the same
  // definition over coveragePrior (FB-035 added the dateRange parameter to
  // getDomainCoverage), enabling the period-over-period delta below.
  // CI-1: both current and prior now go through the model-aware helper so
  // the value (not just its delta) reacts to the selected AI model filter.
  // With models null/empty this is identical to ownedPromptCoveragePct.
  const ownedDomainNames = ownDomains.map(d => d.domain)
  const promptCoveragePct = ownedPromptCoveragePctForModels(
    coverage, ownedDomainNames, totalTrackedPrompts, models ?? null, coverageAvailable,
  )
  const promptCoveragePctPrior = ownedPromptCoveragePctForModels(
    coveragePrior, ownedDomainNames, totalTrackedPrompts, models ?? null, coveragePriorAvailable,
  )
  const promptCoveragePctDelta =
    promptCoveragePct != null && promptCoveragePctPrior != null
      ? promptCoveragePct - promptCoveragePctPrior
      : null

  // KPI 3: AI Referral Traffic. Sessions from AI sources, from the sessionSource ×
  // sessionDefaultChannelGroup query so prior-period is available in one
  // place. Delta = ((current - prior) / prior) * 100 when prior > 0.
  const aiReferralTraffic = sumSessions(ga4TrafficMainRows, isAiRow)
  const aiReferralTrafficPrior = sumSessions(ga4TrafficPriorRows, isAiRow)
  const aiReferralTrafficDelta =
    aiReferralTraffic != null && aiReferralTrafficPrior != null && aiReferralTrafficPrior > 0
      ? ((aiReferralTraffic - aiReferralTrafficPrior) / aiReferralTrafficPrior) * 100
      : null

  // KPI 4: Organic Traffic. GA4's "Organic Search" channel grouping,
  // includes Google, Bing, etc. organic search but excludes paid search,
  // direct, referral, AI sources. Delta same as AI Referral Traffic.
  const organicTraffic = sumSessions(ga4TrafficMainRows, isOrganicRow)
  const organicTrafficPrior = sumSessions(ga4TrafficPriorRows, isOrganicRow)
  const organicTrafficDelta =
    organicTraffic != null && organicTrafficPrior != null && organicTrafficPrior > 0
      ? ((organicTraffic - organicTrafficPrior) / organicTrafficPrior) * 100
      : null

  // Booleans for the delta-rendering gate. Tina's literal ask was deltas
  // show "when you have a comparison period turned on", which means
  // explicit toggle via the date picker. We gate ALL deltas (including
  // Peec-driven Citation Share, which would otherwise show unconditionally
  // because Peec returns prior values regardless of compareRange) on the
  // user having explicitly turned on a comparison period (compareIso non-null).
  // Truth-grounded: no fake "+0%" and no delta when the user did not opt in.
  const compareActive = compareIso !== null
  const aiPriorAvailable = compareActive && aiReferralTrafficPrior !== null
  const organicPriorAvailable = compareActive && organicTrafficPrior !== null
  const citationSharePriorAvailable = compareActive && citationSharePctPrior !== null
  const promptCoveragePriorAvailable = compareActive && promptCoveragePctPrior !== null

  // ── FB-035 · §B Watched Pages: per-row metrics × current/prior + deltas ─────


  // Per-path AI sessions (prior). Mirror the current-period builder ga4AiPathRows
  // logic (content-impact.tsx around line 459-467) but against prior rows.
  const aiPathPriorOk = ga4AiPathPriorRows !== null
  const aiRefByPathPrior = new Map<string, number>()
  if (aiPathPriorOk) {
    for (const r of ga4AiPathPriorRows!) {
      if (!isAiSource(String(r.sessionSource ?? ''))) continue
      const p = normPath(String(r.pagePath ?? ''))
      aiRefByPathPrior.set(p, (aiRefByPathPrior.get(p) ?? 0) + (Number(r.sessions) || 0))
    }
  }
  const ga4PriorPathSet = new Set((ga4PerPathPriorRows ?? []).map((r) => normPath(String(r.pagePath ?? ''))))
  const aiReferredForPathPrior = (path: string | null): number | null => {
    if (!aiPathPriorOk || !path) return null
    const np = normPath(path)
    if (!ga4PriorPathSet.has(np)) return null
    return aiRefByPathPrior.get(np) ?? 0
  }

  // Per-path organic sessions (current). channel-group dimension; sum where group === 'Organic Search'.
  const channelMainOk = ga4ChannelMainRows !== null
  const organicByPath = new Map<string, number>()
  const ga4ChannelPathSet = new Set<string>()
  if (channelMainOk) {
    for (const r of ga4ChannelMainRows!) {
      const p = normPath(String(r.pagePath ?? ''))
      if (p) ga4ChannelPathSet.add(p)
      if (String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search') {
        organicByPath.set(p, (organicByPath.get(p) ?? 0) + (Number(r.sessions) || 0))
      }
    }
  }
  const organicForPath = (path: string | null): number | null => {
    if (!channelMainOk || !path) return null
    const np = normPath(path)
    if (!ga4ChannelPathSet.has(np)) return null
    return organicByPath.get(np) ?? 0
  }

  // Per-path organic sessions (prior).
  const channelPriorOk = ga4ChannelPriorRows !== null
  const organicByPathPrior = new Map<string, number>()
  const ga4ChannelPriorPathSet = new Set<string>()
  if (channelPriorOk) {
    for (const r of ga4ChannelPriorRows!) {
      const p = normPath(String(r.pagePath ?? ''))
      if (p) ga4ChannelPriorPathSet.add(p)
      if (String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search') {
        organicByPathPrior.set(p, (organicByPathPrior.get(p) ?? 0) + (Number(r.sessions) || 0))
      }
    }
  }
  const organicForPathPrior = (path: string | null): number | null => {
    if (!channelPriorOk || !path) return null
    const np = normPath(path)
    if (!ga4ChannelPriorPathSet.has(np)) return null
    return organicByPathPrior.get(np) ?? 0
  }

  // Per-path engagement rate, session-weighted across a path's trailing-slash
  // variants (D-17). null when GA4 was not queried successfully.
  const erRows = (rows: import('@/lib/ga4/types').GA4Row[]) =>
    rows.map(r => ({ pagePath: r.pagePath, sessions: r.sessions, engagementRate: r.engagementRate }))
  const erByPath = ga4Rows ? engagementRateByPath(erRows(ga4Rows)) : null
  const erByPathPrior = ga4PerPathPriorRows ? engagementRateByPath(erRows(ga4PerPathPriorRows)) : null

  // A rejected coverage walk must render --, not 0%: EMPTY is "complete", so flag it incomplete.
  const rowsCoverage = coverageResult.status === 'fulfilled'
    ? coverage
    : { ...EMPTY_COVERAGE_PROJECTION, complete: false }
  const rowsCoveragePrior = compareIso && coveragePriorResult.status === 'fulfilled' ? coveragePrior : null
  const contentPerformanceRows = buildContentPerformanceRows({
    pages: calendarPages,
    owned: ownedCitations,
    ownedPrior: ownedCitationsPrior,
    coverage: rowsCoverage,
    coveragePrior: rowsCoveragePrior,
    totalTrackedPrompts,
    current: (path) => ({
      aiReferred: aiReferredForPath(path),
      organic: organicForPath(path),
      engagementRate: erByPath ? erByPath.get(normPath(path)) ?? null : null,
    }),
    prior: compareIso
      ? (path) => ({
          aiReferred: aiReferredForPathPrior(path),
          organic: organicForPathPrior(path),
          engagementRate: erByPathPrior ? erByPathPrior.get(normPath(path)) ?? null : null,
        })
      : null,
  })

  // ── FB-033 · Build context for the Executive Synopsis card ─────────────────
  // Every value here mirrors the exact expression the §A KPI cards render
  // (content-impact.tsx §A KPI strip below), so the synopsis and the KPI
  // strip can never disagree on a numeric claim.
  //
  // topBrandAbsentCompetitorUrls + brandAbsentCompetitorUrlCount mirror the
  // §H.2 live derivation: a "brand-absent" URL is a cited URL that does NOT
  // mention your brand and DOES mention at least one competitor brand. We
  // reuse the same filter §H.2 uses (urlCitations.filter(c => !c.mentionsYourBrand
  // && c.competitorBrandNames.length > 0)) so the count + items can never
  // disagree with the §H.2 table further down the page.

  // Top 3 owned domains by AI citation count (real integer counts, FB-051).
  const topOwnedForSynopsis = filteredOwnDomains
    .slice()
    .sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 3)
    .map(d => ({ domain: d.domain, citationCount: d.citationCount ?? 0 }))

  // Top 3 competitor domains by AI citation count.
  const topCompetitorForSynopsis = filteredCompetitorDomains
    .slice()
    .sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 3)
    .map(d => ({ domain: d.domain, citationCount: d.citationCount ?? 0 }))

  // Brand-absent URLs, mirror §H.2 live filter exactly.
  const brandAbsentUrlsForSynopsis = urlCitations.filter(isBrandAbsent)
  const topBrandAbsentForSynopsis = brandAbsentUrlsForSynopsis
    .slice()
    .sort((a, b) => b.citationCount - a.citationCount)
    .slice(0, 3)
    .map(c => ({ url: c.url, host: c.domain, citationCount: c.citationCount }))

  const synopsisContext: ContentImpactSynopsisContext = {
    // FB-034 §A KPI values, same expressions the KPI cards render.
    citationSharePct,
    citationSharePctDelta,
    promptCoveragePct,
    aiReferralTraffic,
    aiReferralTrafficDelta,
    organicTraffic,
    organicTrafficDelta,
    // Supporting context, prose grounding + validator inputs.
    totalAiCitations: totalCitations,
    yourBrandCitations,
    totalCitationsAllDomains,
    ownedDomainsCited: filteredOwnDomains.length,
    // Top-items lists (unchanged from FB-033).
    topOwnedDomainsByCitations: topOwnedForSynopsis,
    topCompetitorDomainsByCitations: topCompetitorForSynopsis,
    topBrandAbsentCompetitorUrls: topBrandAbsentForSynopsis,
    brandAbsentCompetitorUrlCount: brandAbsentUrlsForSynopsis.length,
  }

  // ── Prompt gaps (internal by default, D-4) ────────────────────────────────
  // For a client viewer with the block off, nothing is computed, so no prompt text
  // can reach the page or any client component.
  const gapsConfig = clientRowResult.status === 'fulfilled' ? clientRowResult.value?.reportSectionConfig : null
  const gapsClientVisible = isClientVisible(gapsConfig, PROMPT_GAPS_VIEW_KEY, PROMPT_GAPS_BLOCK_ID)
  const gapsSession = sessionResult.status === 'fulfilled' ? sessionResult.value : null
  const canToggleGaps = canToggleClientVisibility(audience, gapsSession?.user?.role)
  const promptGaps = gatedPromptGaps({ audience, clientVisible: gapsClientVisible, hasPeecData: !!peecData }, () => {
    const gapsPrevious = compareRange === 'previous_period'
      ? (coveragePriorResult.status === 'fulfilled' ? coveragePriorResult.value : null)
      : (coverageGapsPriorResult.status === 'fulfilled' ? coverageGapsPriorResult.value : null)
    if (coverageResult.status !== 'fulfilled' || !gapsPrevious || !peecData) {
      return { ok: false, reason: 'unavailable' }
    }
    return computePromptGaps({
      prompts: peecData.trackedPrompts,
      coverage: coverageResult.value,
      coveragePrevious: gapsPrevious,
      models: models && models.length > 0 ? models : null,
      declineThreshold: gapsConfig?.[PROMPT_GAPS_VIEW_KEY]?.thresholds?.['prompt-gaps.decline'] ?? DEFAULT_DECLINE_THRESHOLD,
    })
  })

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-6">

      <SharedPartsHeader viewKey="peec-ai:content-impact" clientSlug={clientSlug} {...(oldViewStart ? { beforeMonth: oldViewStart } : {})} />

      <SectionHeader
        icon={FileText}
        title="How is content performing across AI and human channels?"
        subtitle="Which content assets earn LLM citations, where content investments translate into AI visibility, and what the content team should build next."
      />

      {/* ── FB-033 · Executive Synopsis (AI-generated, Glean-backed) ────────── */}
      {SHOW_AI_NARRATIVE && (
        <Suspense
          fallback={
            <section className="rounded-xl border border-white/[0.08] bg-bg-surface p-6" data-export-pending="">
              <div className="mb-4 h-4 w-40 animate-pulse rounded bg-white/10" />
              <div className="space-y-2">
                <div className="h-3 w-full animate-pulse rounded bg-white/10" />
                <div className="h-3 w-11/12 animate-pulse rounded bg-white/10" />
                <div className="h-3 w-10/12 animate-pulse rounded bg-white/10" />
              </div>
            </section>
          }
        >
          <ContentImpactSynopsis
            clientSlug={clientSlug}
            dateRange={dateRange}
            context={synopsisContext}
          />
        </Suspense>
      )}

      {/* ── Section A: KPI Strip (FB-034, Tina's 4 new metrics) ─────────── */}
      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">How is content performing at a glance?</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-export-block="">
          {/* KPI 1 · Citation Share */}
          <KpiCard
            label="Citation Share"
            hint={`Owned share of total AI citations${models ? ' · filtered to selected AI models' : ''}`}
            value={
              citationSharePct !== null ? `${citationSharePct.toFixed(1)}%`
                : 'None'
            }
            live={citationSharePct !== null}
            delta={
              citationSharePriorAvailable && citationSharePctDelta !== null ? citationSharePctDelta
                : undefined
            }
            deltaMode="pp"
          />
          {/* KPI 2 · Prompt Coverage. Delta (pp) shows when a compare period is on. */}
          <KpiCard
            label="Prompt Coverage"
            hint="Tracked prompts citing owned domains"
            value={
              promptCoveragePct !== null ? `${promptCoveragePct}%`
                : 'None'
            }
            live={promptCoveragePct !== null}
            delta={
              promptCoveragePriorAvailable && promptCoveragePctDelta !== null ? promptCoveragePctDelta
                : undefined
            }
            deltaMode="pp"
          />
          {/* KPI 3 · AI Referral Traffic */}
          <KpiCard
            label="AI Referral Traffic"
            hint={`GA4 sessions from AI sources${models ? ' · across all AI engines' : ''}`}
            value={
              aiReferralTraffic !== null ? aiReferralTraffic.toLocaleString()
                : 'None'
            }
            live={aiReferralTraffic !== null}
            delta={
              aiPriorAvailable && aiReferralTrafficDelta !== null ? aiReferralTrafficDelta
                : undefined
            }
          />
          {/* KPI 4 · Organic Traffic */}
          <KpiCard
            label="Organic Traffic"
            hint="GA4 Organic Search channel sessions"
            value={
              organicTraffic !== null ? organicTraffic.toLocaleString()
                : 'None'
            }
            live={organicTraffic !== null}
            delta={
              organicPriorAvailable && organicTrafficDelta !== null ? organicTrafficDelta
                : undefined
            }
          />
        </div>
      </div>

      {/* ── Content performance: merged Avenue Z / all-cited table (replaces §B + §F) ── */}
      <ContentPerformanceTable
        rows={contentPerformanceRows}
        ga4Connected={!!ga4Rows}
        calendarConnected={!!calendarData}
      />

      {/* ── Section C: Time to first search / AI-referred visit ─────────────────── */}
      <SectionCard
        title="How quickly does new content get found?"
        description="For new content: days from publish date to the first visit by a person arriving from search, and from an AI answer (ChatGPT, Perplexity, Gemini…). Crawler visits don't count. Measured from publish date to today, whatever range is selected."
      >
        <TimeToFirstCards {...timing} />
        {timingState !== 'ok' && (
          <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-white/[0.08]">
            <p className="text-xs text-text-muted">{TIMING_EMPTY_COPY[timingState]}</p>
          </div>
        )}
      </SectionCard>

      {/* ── Section E: Ranked slope chart (FB-038) ─────────────────────────── */}
      <SectionCard
        chart
        title="Which pages are gaining or losing momentum?"
      >
        <SlopeChart input={slopeInput} compareActive={slopeCompareActive} />
      </SectionCard>

      {/* ── Section D: Bot vs Human scatter (FB-037) ───────────────────────── */}
      <SectionCard
        chart
        title="AI crawler visits vs. human visits, by page"
        description="See which pages are being crawled most by AI systems and how that compares with the human traffic those pages generate. Crawler visits come from Profound and count AI assistant, training and agent bots, not search-engine indexing. Human visits are GA4 sessions, excluding visits referred by AI tools. Follows the selected date range."
      >
        <BotVsHumanScatter {...scatter} />
      </SectionCard>

      {promptGaps && (
        <PromptGapsBlock
          result={promptGaps}
          audience={audience}
          clientVisible={gapsClientVisible}
          canToggle={canToggleGaps}
          clientSlug={clientSlug}
        />
      )}

    </div>
  )
}
