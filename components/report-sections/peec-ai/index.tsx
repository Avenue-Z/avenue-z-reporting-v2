import { getPeecOverview } from '@/lib/peec/client'
import type { PeecOverview } from '@/lib/peec/client'
import { getProfoundOverview } from '@/lib/profound/client'
import { getProfoundSentimentKpi } from '@/lib/profound/sentiment-kpi'
import type { ProfoundOverview } from '@/lib/profound/client'
import { ProviderTabs, type AeoProvider } from './provider-tabs'
import { fetchAiKpiWindow, type Ga4KpiState } from '@/lib/ga4/ai-kpis'
import { readSavedKpis } from '@/lib/report-sections/aeo-kpis'
import { KPI_CATALOG, effectiveKpis } from './v2/kpi-catalog'
import type { KpiInputs, TrackedState } from './ctx'
import { ga4Query, parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import type { GA4Row } from '@/lib/ga4/types'
import { isAiSource, aiSourceModel } from '@/lib/constants'
import type { ReportAudience } from './ctx'
import type { AEOModel } from '@/lib/peec/models'
import { getClientBySlug } from '@/lib/db/queries'
import { Fragment, Suspense, use } from 'react'
import type { ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { SectionHeader } from './section-header'
import { buildPeecCtx } from './ctx'
import { resolveSection } from '@/lib/report-sections/resolve'
import { lookup, mergeRegistries } from '@/lib/report-sections/registry'
import { PEEC_PARTS } from './parts/registry'
import { BESPOKE_PARTS } from './parts/bespoke/registry'
import { PEEC_TEMPLATE } from './template'
import { peecWrapsAsBlock } from './parts/export-layout'
import type { SectionOverride } from '@/lib/report-sections/types'
import { OVERVIEW_SECTION_BOX, V2_PART_SECTIONS, isV2Layout, groupParts, sectionsPresent, type OverviewSectionId } from './v2/sections'
import { overviewCompare, fetchCompareMode, type AeoCompare } from './v2/compare'
import { getVisibilityV2 } from '@/lib/aeo/v2/visibility'
import { PEEC_V2_DEADLINE_MS } from '@/lib/peec/visibility-v2'
import { OverviewBody } from './v2/overview-body'
import { AeoPage } from './design/frames'
import { resolveAeoOverviewLayout } from './v2/layout'
import { aeoPageMonth, aeoStartMonth } from '@/lib/report-sections/aeo-design-from'
import { AeoSectionBox, AeoTabBox, type AeoBoxViewer } from './commentary/boxes'
import { OverviewSectionNav } from './v2/section-nav'
import { DeltasSwitch } from './v2/deltas-switch'
import { kpiStripHidden, kpiStripWaitsOnRank } from './parts/kpi-cards.v2'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { LoadFailed } from '@/components/report-sections/executive-overview/no-data'

// --- Per-provider section (shared markup; renders via parts registry) ---

type Overview = PeecOverview | ProfoundOverview

const registry = mergeRegistries(PEEC_PARTS, BESPOKE_PARTS)

/** Who the commentary boxes are for: the page's audience, as on Content Impact. Anything but `internal` is a client's page,
 *  where no draft is sent whoever opens it. */
const boxViewer = (audience: ReportAudience): AeoBoxViewer => (audience === 'internal' ? 'team' : 'client')

export function ProviderSection({
  data,
  provider,
  models = null,
  aiTraffic,
  clientSlug,
  dateRange,
  template,
  override,
  audience,
  compare,
  showDeltas,
  kpi,
  boxMonth = null,
}: {
  data: Overview
  provider: AeoProvider
  models?: AEOModel[] | null
  aiTraffic: AIReferralKPI
  clientSlug?: string
  dateRange?: string
  template: typeof PEEC_TEMPLATE
  override: SectionOverride | undefined
  audience: ReportAudience
  compare: AeoCompare
  showDeltas: boolean
  kpi?: KpiInputs
  /** The new view's month (`YYYY-MM`): each section gets its commentary box. Null in an old view: no boxes. */
  boxMonth?: string | null
}) {
  const ctx = buildPeecCtx({ data, provider, models: models ?? null, aiTraffic, clientSlug, dateRange, audience, compare, showDeltas, kpi })
  // A client whose only Snapshot KPI is the pending rank: whether section 01 (and its nav entry) shows depends on it, so
  // this provider's section waits for it rather than showing a heading over nothing (#656 review). Other providers and the
  // rest of the page still stream; the wait is bounded by the rank tile's own limit (rankTileWaitMs).
  const waitOn = kpiStripWaitsOnRank(ctx)
  if (waitOn && kpi) {
    const props = { data, provider, models, aiTraffic, clientSlug, dateRange, template, override, audience, compare, showDeltas, boxMonth }
    return (
      <Suspense fallback={<div className="h-72 animate-pulse rounded-lg bg-white/[0.03]" aria-busy="true" data-export-pending="" data-kpi-pending="section" />}>
        <SettledProviderSection pending={waitOn} kpi={kpi} {...props} />
      </Suspense>
    )
  }
  const resolvedAll = resolveSection(template, override)
  // The layout (v1 or v2) is decided from every part. A client whose Snapshot KPI strip would be empty only loses
  // section 01 and its nav entry; the page stays v2.
  const resolved = resolvedAll.filter((r) => !(r.id === 'kpi-cards' && r.version === 2 && kpiStripHidden(ctx)))

  const renderPart = (r: (typeof resolved)[number]): ReactNode => {
    const impl = lookup(registry, r.id, r.version)
    // A part with no export form of its own is one unbreakable block in the PDF export (parts/export-layout.ts).
    return impl ? <div key={`${r.id}@${r.version}`} {...(peecWrapsAsBlock(r.id, r.version) ? { 'data-export-block': '' } : {})}>{impl.render(ctx, r)}</div> : null
  }

  if (isV2Layout(resolvedAll, V2_PART_SECTIONS)) {
    const groups = groupParts(resolved, V2_PART_SECTIONS)
    const boxFor = clientSlug && boxMonth
      ? (id: OverviewSectionId) => <AeoSectionBox clientSlug={clientSlug} tab="peec-ai" section={OVERVIEW_SECTION_BOX[id]} period={{ kind: 'month', month: boxMonth }} viewer={boxViewer(audience)} />
      : undefined
    return (
      <div className="space-y-6">
        <div className="flex justify-end">
          <Suspense fallback={null}>
            <DeltasSwitch showDeltas={showDeltas} disabled={compare === 'none'} />
          </Suspense>
        </div>
        <div className="lg:grid lg:grid-cols-[180px_1fr] lg:gap-8">
          <Suspense fallback={null}>
            <OverviewSectionNav sections={sectionsPresent(groups)} />
          </Suspense>
          <OverviewBody groups={groups} renderPart={renderPart} boxFor={boxFor} />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <SectionHeader
        icon={Sparkles}
        title="How visible is the brand across AI answer engines?"
      />
      {resolved.map(renderPart)}
    </div>
  )
}

function SettledProviderSection({ pending, kpi, ...props }: Parameters<typeof ProviderSection>[0] & { pending: Promise<TrackedState>; kpi: KpiInputs }) {
  return <ProviderSection {...props} kpi={{ ...kpi, tracked: use(pending) }} />
}

/** How long the rank tile waits for the tracked brands before it shows its unavailable state, when nothing else in the
 *  layout awaits that pull (rankTileWaitMs). Inside the PDF export's 40 s ready budget (lib/export/render-pdf.ts,
 *  READY_TIMEOUT_MS), so a hung pull still lets that layout export, without the tile. The pull itself is not cut short:
 *  it fills the cache for the next view. */
export const RANK_TILE_WAIT_MS = 30_000

/**
 * How long the rank tile waits, from the resolved layout (#656 review, Thomas's second pass). Section 02's brand table and
 * trend chart (brand-rankings@2, visibility-chart@2) and section 04's topic matrix await the same getVisibilityV2 pull,
 * and the PDF export waits for every part. With one of them in the layout, giving up at 30 s cannot get the PDF out
 * sooner; it only drops the rank (or all of section 01 for a client whose only KPI is the rank) from a PDF that does
 * come out. So the tile follows the pull, up to the Peec pull's own deadline. Profound's pull has no deadline yet
 * (#658), so for Profound this is the tile's only cap. With none of them, the tile keeps the 30 s limit.
 */
export function rankTileWaitMs(layout: readonly { id: string; version: number }[]): number {
  const sharesPull = layout.some(
    (r) => ((r.id === 'brand-rankings' || r.id === 'visibility-chart') && r.version === 2) || r.id === 'topic-matrix',
  )
  return sharesPull ? PEEC_V2_DEADLINE_MS : RANK_TILE_WAIT_MS
}

// --- Main report ---

export async function PeecAIReport({
  clientSlug,
  dateRange: requestedRange,
  models = null,
  audience,
  compareRange,
  deltas,
}: { clientSlug?: string; dateRange?: string; models?: AEOModel[] | null; audience: ReportAudience; compareRange?: string | null; deltas?: string | null }) {
  // A preset such as Last 30 Days moves at midnight UTC, and everything below waits on fetches. So it becomes fixed dates
  // once, before the first wait, and the new view's figures, comparison and commentary boxes all use those (#789 review).
  const requested = parseDateRange(requestedRange ?? 'last_30_days')
  const fixedRange = `custom:${requested.startDate},${requested.endDate}`
  const config = clientSlug ? await getClientBySlug(clientSlug) : null
  // Template + override first: whether the layout is v2 decides which compare window the fetchers use. The page's range
  // decides old or new view (the start month rule), as it does for the picker on the report pages.
  const { template, override, isV2, newView } = await resolveAeoOverviewLayout(config, fixedRange)
  // An old view keeps the range as it came: Content Impact shares its cached Peec pull, and that cache is keyed on it.
  const dateRange = newView ? fixedRange : requestedRange
  const { compare, showDeltas, fetchMode } = overviewCompare(isV2, compareRange, deltas)
  const resolvedLayout = resolveSection(template, override)
  const peecConfigured = !!config?.peecCustomerProjectId
  const profoundConfigured = !!config?.profoundCategoryId

  // GA4 AI Referral Traffic for the Overview KPI strip. Same pattern as
  // PR Influence: fetch sessions by sessionSource for the current and prior
  // period, then sum the AI-sourced rows via isAiSource(). Skipped entirely
  // when GA4 is not configured for the client.
  const ga4Configured = !!config?.ga4PropertyId
  const mainRange = dateRange ?? 'last_30_days'
  const mainDates = parseDateRange(mainRange)
  const compareDates = deriveCompareRange(mainRange, fetchMode)
  const mainIso = `${mainDates.startDate},${mainDates.endDate}`
  const compareIso = compareDates ? `${compareDates.startDate},${compareDates.endDate}` : null

  // Snapshot KPIs (v2 only). Every input to these gates is known here, so the GA4 and Profound KPI fetches start
  // now and run alongside the main fetches below; they are settled after it. v1 layouts make no extra request.
  // With compare 'none' every delta is hidden, so the prior windows are not fetched; with a model filter the
  // Profound sentiment tile shows "--", so it is not fetched at all.
  // The KPI choice lives under 'peec-ai' in both views: the new view's override ('peec-ai:v2') has none.
  const saved = readSavedKpis(config?.reportSectionConfig?.['peec-ai']?.kpis, clientSlug ?? '')
  const hasKpiStrip = resolvedLayout.some((r) => r.id === 'kpi-cards' && r.version === 2)
  const wantsGa4Kpi = saved === null || saved.some((id) => KPI_CATALOG[id].source === 'ga4')
  const kpiPriorIso = compare === 'none' ? null : compareIso
  const ga4KpiFetch =
    hasKpiStrip && ga4Configured && clientSlug && wantsGa4Kpi
      ? Promise.allSettled([
          fetchAiKpiWindow(clientSlug, mainIso, config?.ga4Config),
          kpiPriorIso ? fetchAiKpiWindow(clientSlug, kpiPriorIso, config?.ga4Config) : Promise.resolve(null),
        ])
      : null
  const wantsSentiment = effectiveKpis(saved, { ga4Connected: ga4Configured, provider: 'profound' }).includes('sentiment')
  const sentimentFetch =
    hasKpiStrip && profoundConfigured && clientSlug && wantsSentiment && !models
      ? Promise.allSettled([
          getProfoundSentimentKpi(clientSlug, mainIso),
          kpiPriorIso ? getProfoundSentimentKpi(clientSlug, kpiPriorIso) : Promise.resolve(null),
        ])
      : null

  // The rank tile reads the tracked-brand results section 02 shows (PR #642 review, round 5), with section 02's exact
  // arguments, so the two share one request (getVisibilityV2 is per-render cached). Not fetched under a model filter, where
  // the tile is blank. Never awaited here (#652): the pending fetch goes to the tile, which waits behind its own Suspense
  // boundary, so a slow tracked-brand pull holds only that tile (and a client's KPI grid), for at most waitMs (#656
  // review). Settled, so a failure is never an unhandled rejection.
  const waitMs = rankTileWaitMs(resolvedLayout)
  const trackedFetch = (provider: AeoProvider, configured: boolean): Promise<TrackedState> | null => {
    const wanted = effectiveKpis(saved, { ga4Connected: ga4Configured, provider }).includes('visibility-rank')
    if (!(hasKpiStrip && configured && clientSlug && wanted && !models)) return null
    let timer: ReturnType<typeof setTimeout> | undefined
    const settled = getVisibilityV2(provider, clientSlug, mainRange, fetchCompareMode(compare)).then(
      (data): TrackedState => ({ status: 'ok', data }),
      (e: unknown): TrackedState => {
        const name = e instanceof Error ? e.name : 'unknown'
        console.error(`[aeo-kpis] ${provider} tracked brands failed slug=${clientSlug} range=${mainRange} error=${name}`)
        return { status: 'error' }
      },
    ).finally(() => clearTimeout(timer))
    const waited = new Promise<TrackedState>((resolve) => {
      timer = setTimeout(() => {
        console.error(`[aeo-kpis] ${provider} tracked brands not in after ${waitMs}ms slug=${clientSlug} range=${mainRange}`)
        resolve({ status: 'error' })
      }, waitMs)
    })
    return Promise.race([settled, waited])
  }
  const peecTracked = trackedFetch('peec', peecConfigured)
  const profoundTracked = trackedFetch('profound', profoundConfigured)

  // Only previous_year passes compareMode. Every other case (v1, and v2 on Previous Period or No Comparison) makes the
  // two-argument call on purpose, so its cache key (JSON.stringify(args)) is the one v1 has always used.
  const [peecRes, profoundRes, aiNowRes, aiPriorRes] = await Promise.allSettled([
    peecConfigured ? (fetchMode === 'previous_year' ? getPeecOverview(clientSlug, dateRange, fetchMode) : getPeecOverview(clientSlug, dateRange)) : Promise.resolve(null),
    profoundConfigured ? (fetchMode === 'previous_year' ? getProfoundOverview(clientSlug, dateRange, fetchMode) : getProfoundOverview(clientSlug, dateRange)) : Promise.resolve(null),
    ga4Configured && clientSlug
      ? ga4Query({ clientSlug, dateRange: mainIso, metrics: ['sessions'], dimensions: ['sessionSource'], limit: 150 })
      : Promise.resolve(null),
    ga4Configured && clientSlug && compareIso
      ? ga4Query({ clientSlug, dateRange: compareIso, metrics: ['sessions'], dimensions: ['sessionSource'], limit: 150 })
      : Promise.resolve(null),
  ])

  const peecData     = peecRes.status     === 'fulfilled' ? peecRes.value     : null
  const profoundData = profoundRes.status === 'fulfilled' ? profoundRes.value : null
  // A configured provider whose overview rejected (a vendor outage, a 429 burst) is logged here, with the client, so a
  // blank or one-provider page can be traced to the failing vendor.
  for (const [provider, res] of [['peec', peecRes], ['profound', profoundRes]] as const) {
    if (res.status === 'rejected') {
      const name = res.reason instanceof Error ? `${res.reason.name}: ${res.reason.message}` : 'unknown'
      console.error(`[aeo] ${provider} overview failed slug=${clientSlug} range=${dateRange ?? 'last_30_days'} error=${name}`)
    }
  }

  const matchesAiFilter = (source: unknown): boolean => {
    if (!models) return isAiSource(source)
    const m = aiSourceModel(source)
    return m != null && models.includes(m)
  }
  const sumAiSessions = (rows: GA4Row[] | undefined | null) =>
    (rows ?? [])
      .filter((r) => matchesAiFilter(r.sessionSource))
      .reduce((sum, r) => sum + ((r.sessions as number) ?? 0), 0)

  const aiNowOk    = aiNowRes.status === 'fulfilled'
  const aiPriorOk  = aiPriorRes.status === 'fulfilled'
  const aiNowRows  = aiNowRes.status   === 'fulfilled' ? (aiNowRes.value?.rows   ?? []) : []
  const aiPriorRows = aiPriorRes.status === 'fulfilled' ? (aiPriorRes.value?.rows ?? []) : []
  const aiTraffic: AIReferralKPI = {
    available: aiNowOk,
    sessions:        sumAiSessions(aiNowRows),
    sessionsPrior:   aiPriorOk ? sumAiSessions(aiPriorRows) : null,
  }

  let ga4Kpi: Ga4KpiState = { status: 'not-configured' }
  if (ga4KpiFetch && clientSlug) {
    const [nowRes, priorRes] = await ga4KpiFetch
    if (nowRes.status === 'fulfilled') {
      ga4Kpi = { status: 'ok', now: nowRes.value, prior: priorRes.status === 'fulfilled' ? priorRes.value : null }
    } else {
      ga4Kpi = { status: 'error' }
      const name = nowRes.reason instanceof Error ? nowRes.reason.name : 'unknown'
      console.error(`[aeo-kpis] ga4 failed slug=${clientSlug} window=${mainIso} error=${name}`)
    }
    if (priorRes.status === 'rejected') {
      const name = priorRes.reason instanceof Error ? priorRes.reason.name : 'unknown'
      console.error(`[aeo-kpis] ga4 failed slug=${clientSlug} window=${kpiPriorIso} error=${name}`)
    }
  }
  // A failed side is null on its own.
  let profoundSentiment: KpiInputs['profoundSentiment'] = null
  if (sentimentFetch) {
    const [nowRes, priorRes] = await sentimentFetch
    const settle = (r: PromiseSettledResult<number | null>, window: string | null): number | null => {
      if (r.status === 'fulfilled') return r.value
      const name = r.reason instanceof Error ? r.reason.name : 'unknown'
      console.error(`[aeo-kpis] profound sentiment failed slug=${clientSlug} window=${window} error=${name}`)
      return null
    }
    profoundSentiment = { now: settle(nowRes, mainIso), prior: settle(priorRes, kpiPriorIso) }
  }
  const kpi: KpiInputs = { saved, ga4Connected: ga4Configured, ga4: ga4Kpi, profoundSentiment, tracked: null }

  const availableProviders: AeoProvider[] = []
  if (peecData)     availableProviders.push('peec')
  if (profoundData) availableProviders.push('profound')

  if (availableProviders.length === 0) {
    // "Not configured" only when it is true: a configured provider that failed must not read as a client with no AEO
    // setup (finding 6, docs/qa/profound-overview-named-columns-code-review.md; the 9 Dec 2026 Peec 429 burst).
    if (!peecConfigured && !profoundConfigured) {
      return <p className="text-sm text-text-muted">No AEO provider is configured for this client.</p>
    }
    return <LoadFailed message="Couldn't load AI visibility data. Try again in a few minutes." />
  }

  // The new view's commentary boxes are for the page's month. Null in an old view, which keeps the shared Insights box.
  const boxMonth = newView ? aeoPageMonth(dateRange) : null

  const sections: Partial<Record<AeoProvider, React.ReactNode>> = {}
  if (peecData)     sections.peec     = <ProviderSection data={peecData}     provider="peec"     models={models} aiTraffic={aiTraffic} clientSlug={clientSlug} dateRange={dateRange} template={template} override={override} audience={audience} compare={compare} showDeltas={showDeltas} kpi={{ ...kpi, tracked: peecTracked }} boxMonth={boxMonth} />
  if (profoundData) sections.profound = <ProviderSection data={profoundData} provider="profound" models={models} aiTraffic={aiTraffic} clientSlug={clientSlug} dateRange={dateRange} template={template} override={override} audience={audience} compare={compare} showDeltas={showDeltas} kpi={{ ...kpi, tracked: profoundTracked }} boxMonth={boxMonth} />
  // A configured provider that failed while the other loaded keeps its tab, with a load-failed card, rather than vanishing
  // as if it were not set up. It goes after the working one, so the default tab (and the PDF export's) has data.
  const failedProviders: AeoProvider[] = []
  if (peecConfigured && !peecData)         failedProviders.push('peec')
  if (profoundConfigured && !profoundData) failedProviders.push('profound')
  for (const p of failedProviders) {
    sections[p] = <LoadFailed message={`Couldn't load ${p === 'peec' ? 'Peec AI' : 'Profound'} data. Try again in a few minutes.`} />
  }

  // An old view leaves out the commentary written for the new one (spec 6.2). No start month: nothing changes.
  const oldViewStart = newView ? null : aeoStartMonth(config)

  // The new Overview sits on the design kit's page, once around both providers; the old one has no frame.
  const Page = isV2 ? AeoPage : Fragment
  return (
    <Page>
      {clientSlug && (boxMonth
        ? <AeoTabBox clientSlug={clientSlug} tab="peec-ai" kind="insights" period={{ kind: 'month', month: boxMonth }} viewer={boxViewer(audience)} />
        : <SharedPartsHeader viewKey="peec-ai" clientSlug={clientSlug} {...(oldViewStart ? { beforeMonth: oldViewStart } : {})} />)}
      <ProviderTabs availableProviders={[...availableProviders, ...failedProviders]} clientSlug={clientSlug ?? 'default'} sections={sections} {...(isV2 ? { look: 'kit' } : {})} />
      {clientSlug && boxMonth && <AeoTabBox clientSlug={clientSlug} tab="peec-ai" kind="recommendations" period={{ kind: 'month', month: boxMonth }} viewer={boxViewer(audience)} />}
    </Page>
  )
}

export type AIReferralKPI = {
  available: boolean
  sessions: number
  sessionsPrior: number | null
}
