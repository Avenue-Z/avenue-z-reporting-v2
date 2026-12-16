import { Suspense } from 'react'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { REPORT_NAMES, NAV_SLUG_ORDER, SHOW_AI_NARRATIVE, aeoTabDropped, resolveOrganicSubsection, type OrganicView } from '@/lib/constants'
import { StickyReportHeader } from '@/components/layout/sticky-report-header'
import { ExportPdfButton } from '@/components/export-pdf-button'
import { exportPeriodLabel } from '@/lib/export-period'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { GA4Report } from '@/components/report-sections/ga4'
import { ConversionJourneyReport } from '@/components/report-sections/ga4/conversion-journey'
import { GoogleSearchConsoleReport } from '@/components/report-sections/google-search-console'
import { MetaAdsReport } from '@/components/report-sections/meta-ads'
import { PaidSearchReport } from '@/components/report-sections/paid-search'
import { LinkedInAdsReport } from '@/components/report-sections/linkedin-ads'
import { PaidMediaV2Section, paidRouteFor, paidRouteKey, paidV2Title, type PaidRoute } from '@/components/report-sections/paid-media/v2/route'
import { PaidMediaOverviewReport } from '@/components/report-sections/paid-media/overview'
import { HubSpotPerformanceReport } from '@/components/report-sections/hubspot-performance'
import { InboundFunnelReport } from '@/components/report-sections/inbound-funnel'
import { PeecAIReport } from '@/components/report-sections/peec-ai'
import { PRInfluenceReport } from '@/components/report-sections/peec-ai/pr-influence'
import { ContentImpactReport } from '@/components/report-sections/peec-ai/content-impact'
import { TechnicalAuditPage } from '@/components/report-sections/peec-ai/technical-audit'
import { DemandOverviewReport } from '@/components/report-sections/demand-overview'
import { ExecutiveOverviewReport } from '@/components/report-sections/executive-overview'
import { OrganicSocialReport } from '@/components/report-sections/organic-social'
import { AISummariesReport } from '@/components/report-sections/ai-summaries'
import { ReportGeneratorReport } from '@/components/report-sections/report-generator'
import { RequestAReportReport } from '@/components/report-sections/request-a-report'
import type { SummaryPeriod } from '@/components/report-sections/ai-summaries/period-selector'
import { GA4DatePicker } from '@/components/report-sections/ga4/date-picker'
import { resolveAeoOverviewLayout } from '@/components/report-sections/peec-ai/v2/layout'
import { ModelFilter } from '@/components/report-sections/peec-ai/model-filter'
import type { ReportSlug } from '@/lib/db/schema'
import type { DashChannel } from '@/lib/organic-social/metrics'
import { TooltipProvider } from '@/components/ui/tooltip'
import { parseModelsParam, serializeModelsParam } from '@/lib/peec/models'
import { isServerExportSection } from '@/lib/export/sections'
import { exportableAeoGauge, exportableAeoMatrix, exportableAeoTrend } from '@/lib/export/request'
import { resolveExportView } from '@/lib/export/report-view'
import { exportablePages } from '@/lib/export/pages'
import { SectionSkeleton } from './section-skeleton'
import { HealthProbe } from '@/lib/health/probe'
import { hasReportingMonths } from '@/lib/organic-social/reporting-months'
import { lockedRangeFor, logHiddenMonthAttempt, requestClock, socialListeningRangeFor } from '@/lib/organic-social/locked-range'
import { OrganicRangeControl } from '@/components/report-sections/organic-social/range-control'
import { requireStaff } from '@/lib/auth/page-access'
import { parseAeoMin, parseAeoRange, type AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { formatSlCols, formatSlSort, parseSlCols, parseSlPreview, parseSlSort, parseSlTopic, type SlToggleChart } from '@/lib/organic-social/social-listening/params'
import type { SlAuthorSort } from '@/lib/organic-social/social-listening/picks'
import type { SlPill } from '@/lib/organic-social/social-listening/types'

function getReportComponent(
  slug: ReportSlug,
  clientSlug: string,
  dateRange: string,
  compareRange: string | null,
  subsection?: string,
  period?: SummaryPeriod,
  submittedBy?: string,
  models?: import('@/lib/peec/models').AEOModel[] | null,
  channel: DashChannel | null = null,
  view: OrganicView = null,
  // The AEO Informed Social tab's aeo= and aeomin=, handed to the section on that tab only (every other tab's props are unchanged).
  aeo: AeoRange = 'month',
  aeoMin = 2,
  // The Social Listening tab's sl= (its open pill), handed to the section on that tab only.
  sl: SlPill = 'brand',
  slPreview = false,
  // The Social Listening tab's charts set to columns (slcols), handed to the section on that tab only.
  slCols: readonly SlToggleChart[] = [],
  // The authors table's order (slsort, Unit F), handed to the section on that tab only.
  slSort: SlAuthorSort = 'posts',
  // The Technical Audit tab's snapshot= (a snapshot date), handed to that tab only.
  snapshot?: string,
  // AEO Overview's Show deltas switch (`?deltas=`), handed to the AEO section only.
  deltas: string | null = null,
  // The new Paid Media pages' view (set for every client; `v2` says whether it applies), handed to paid-media only.
  paid?: PaidRoute,
) {
  switch (slug) {
    case 'request-a-report':
      return <RequestAReportReport clientSlug={clientSlug} submittedBy={submittedBy} />
    case 'ai-summaries':
      return SHOW_AI_NARRATIVE ? <AISummariesReport clientSlug={clientSlug} period={period} /> : null
    case 'report-generator':
      return <ReportGeneratorReport clientSlug={clientSlug} />
    case 'demand-overview':
      return <DemandOverviewReport clientSlug={clientSlug} />
    case 'executive-overview':
      return <ExecutiveOverviewReport clientSlug={clientSlug} />
    case 'ga4':
      if (subsection === 'conversion-journey') {
        return <ConversionJourneyReport clientSlug={clientSlug} dateRange={dateRange} />
      }
      if (subsection === 'search-console') {
        return <GoogleSearchConsoleReport clientSlug={clientSlug} />
      }
      return <GA4Report clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'google-search-console':
      return <GoogleSearchConsoleReport clientSlug={clientSlug} />
    case 'hubspot-performance':
      return <HubSpotPerformanceReport clientSlug={clientSlug} />
    case 'inbound-funnel':
      return <InboundFunnelReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} subsection={subsection} />
    case 'peec-ai':
      if (subsection === 'pr-influence')    return <PRInfluenceReport clientSlug={clientSlug} dateRange={dateRange} models={models} />
      if (subsection === 'content-impact')  return <ContentImpactReport audience="internal" clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange ?? undefined} models={models} />
      if (subsection === 'technical-audit') return <TechnicalAuditPage clientSlug={clientSlug} snapshot={snapshot} />
      return <PeecAIReport audience="internal" clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} deltas={deltas} models={models} />
    case 'paid-media':
      if (paid?.v2) return <PaidMediaV2Section clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} subsection={subsection} paid={paid} />
      if (subsection === 'meta')        return <MetaAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      if (subsection === 'linkedin')    return <LinkedInAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      if (subsection === 'paid-search') return <PaidSearchReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      return <PaidMediaOverviewReport clientSlug={clientSlug} dateRange={dateRange} />
    case 'organic-social':
      return <OrganicSocialReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} channel={channel} view={view} {...(view === 'aeo-informed' ? { aeo, aeoMin } : {})} {...(view === 'social-listening' ? { sl, ...(slCols.length ? { slCols } : {}), ...(slSort !== 'posts' ? { slSort } : {}) } : {})} {...(slPreview ? { slPreview: true } : {})} />
    default:
      return null
  }
}

const GA4_SUBSECTION_NAMES: Record<string, string> = {
  'conversion-journey': 'Conversion Journey',
  'search-console':     'Search Console',
}

const INBOUND_FUNNEL_SUBSECTION_NAMES: Record<string, string> = {
  'forms':  'Forms',
  'pacing': 'Pacing',
}

const AEO_SUBSECTION_NAMES: Record<string, string> = {
  'pr-influence':    'PR Influence',
  'content-impact':  'Content Impact',
  'technical-audit': 'Technical Performance',
}

const PAID_MEDIA_SUBSECTION_NAMES: Record<string, string> = {
  'paid-search': 'Paid Search',
  'meta':        'Meta Advertising',
  'linkedin':    'LinkedIn Advertising',
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientSlug: string }>
  searchParams: Promise<{ section?: string; subsection?: string; dateRange?: string; compareRange?: string; period?: string; models?: string; health?: string; aeo?: string; aeomin?: string; sl?: string; slview?: string; slcols?: string; slsort?: string; snapshot?: string; deltas?: string; aeoTrend?: string; aeoMatrix?: string; aeoGauge?: string; grain?: string; level?: string; campaign?: string; adset?: string }>
}) {
  const { clientSlug } = await params
  await requireStaff()
  const { section, subsection: subsectionParam, dateRange: dateRangeParam, compareRange: compareRangeParam, period: periodParam, models: modelsParam, health: healthParam, aeo: aeoParam, aeomin: aeoMinParam, sl: slParam, slview: slViewParam, slcols: slColsParam, slsort: slSortParam, snapshot: snapshotParam, deltas: deltasParam, aeoTrend: aeoTrendParam, aeoMatrix: aeoMatrixParam, aeoGauge: aeoGaugeParam, grain: grainParam, level: levelParam, campaign: campaignParam, adset: adsetParam } = await searchParams
  // The AEO Informed Social tab's range and min competitors (spec 2026-11-12 sections 2 and 3): anything unreadable is Month and 2.
  const aeo = parseAeoRange(aeoParam)
  const aeoMin = parseAeoMin(aeoMinParam)
  const sl = parseSlTopic(slParam)
  const slPreview = parseSlPreview(slViewParam)
  // The Social Listening tab's charts set to columns, cleaned (an unknown id is dropped), and the value the page writes back.
  const slCols = parseSlCols(slColsParam)
  const slColsValue = formatSlCols(slCols)
  // The authors table's order (Unit F), kept like slcols and handed to the Social Listening tab only.
  const slSort = parseSlSort(slSortParam)
  const slSortValue = formatSlSort(slSort)
  const client = await getClientBySlug(clientSlug)
  if (!client) notFound()
  // The new Paid Media pages' view params; v2 is false for a client without paid_media_config, so nothing else changes.
  const paid = paidRouteFor(client, 'internal', { grain: grainParam, level: levelParam, campaign: campaignParam, adset: adsetParam })

  // A subsection the client has hidden (e.g. Technical Performance) is not reachable
  // via direct URL — fall back to the section overview.
  const subsection = subsectionParam && (client.hiddenReports?.includes(subsectionParam as ReportSlug) || aeoTabDropped(client, subsectionParam))
    ? undefined
    : subsectionParam

  const session = await auth()
  const submittedBy = session?.user?.email ?? undefined

  // Default landing: open the first enabled report in sidebar (NAV_GROUPS)
  // order so it matches the first visible nav item — not enabledReports[0],
  // which can lead with a legacy/empty slug.
  const defaultSection =
    NAV_SLUG_ORDER.find((s) => client.enabledReports.includes(s as ReportSlug)) ??
    client.enabledReports[0]

  // The sidebar derives its highlighted item from the URL's `section` param, so
  // a bare /reports (no section) renders content but highlights nothing.
  // Redirect to the canonical URL so the page and sidebar share one source of
  // truth — both read the same `section`.
  if (!section && defaultSection) {
    const sp = new URLSearchParams()
    if (dateRangeParam)    sp.set('dateRange', dateRangeParam)
    if (compareRangeParam) sp.set('compareRange', compareRangeParam)
    if (periodParam)       sp.set('period', periodParam)
    if (modelsParam)       sp.set('models', modelsParam)
    if (slPreview)         sp.set('slview', 'client') // staff's preview survives the landing redirect (the last look fixes, L5)
    sp.set('section', defaultSection)
    redirect(`/dashboard/${clientSlug}/reports?${sp.toString()}`)
  }

  const activeSection = (
    client.enabledReports.includes(section as ReportSlug)
      ? section
      : defaultSection
  ) as ReportSlug

  // Organic Social: resolve the platform subsection from the RAW param — the resolver does its own
  // hidden/allowlist filtering and never returns null (unknown/hidden/unconfigured → Overview, §5.1).
  const organicEntry = activeSection === 'organic-social'
    ? resolveOrganicSubsection(client, subsectionParam)
    : null

  const dateRange    = dateRangeParam  ?? 'last_30_days'
  const compareRange = compareRangeParam ?? null
  const models       = parseModelsParam(modelsParam)
  const period       = (['weekly', 'monthly', 'quarterly'].includes(periodParam ?? '')
    ? periodParam
    : 'monthly') as SummaryPeriod

  // Locked months, opted-in clients only (spec 4.5). Resolved BEFORE the health branch, which serves
  // the month in place; the redirect comes after it, so the health sweep never meets a redirect.
  const locked = activeSection === 'organic-social' && hasReportingMonths(client)
    // The Social Listening tab's months start at socialListening.firstMonth when it has one (exactly these months otherwise).
    ? (organicEntry?.view === 'social-listening' ? socialListeningRangeFor : lockedRangeFor)(client, session?.user?.role, dateRangeParam, requestClock())
    : null
  const servedDateRange    = locked?.month?.dateRange ?? dateRange
  const servedCompareRange = locked?.month ? locked.month.compareRange : compareRange
  // AEO Overview: the trend chart's selection for the PDF, when the export accepts it (a hand-edited value prints the default chart).
  const exportAeoTrend = activeSection === 'peec-ai' && !subsection ? exportableAeoTrend(aeoTrendParam) : null
  // AEO Overview: the topic matrix's mode for the PDF, when it is not the default (Competitors).
  const exportAeoMatrix = activeSection === 'peec-ai' && !subsection ? exportableAeoMatrix(aeoMatrixParam) : null
  // AEO Overview: the model gauges' metric for the PDF, when it is not the default (Visibility).
  const exportAeoGauge = activeSection === 'peec-ai' && !subsection ? exportableAeoGauge(aeoGaugeParam) : null

  // Title: subsection name takes precedence, then section name. Organic Social keys the title on
  // the resolved entry's channel (null → "Organic Social"; else the platform label) — no
  // SUBSECTION_NAMES map, which would reintroduce the title/body divergence (Spec 1 §5).
  // A page of the new Paid Media tabs: it has no PDF export in phase 1 (pilot 7.4).
  const paidV2Page = activeSection === 'paid-media' && paid.v2

  const pageTitle =
    (activeSection === 'organic-social' && organicEntry)
      ? (organicEntry.view != null ? organicEntry.label : organicEntry.channel == null ? (REPORT_NAMES['organic-social'] ?? 'Organic Social') : organicEntry.label)
    : (activeSection === 'ga4' && subsection && GA4_SUBSECTION_NAMES[subsection])
      ? GA4_SUBSECTION_NAMES[subsection]
    : (activeSection === 'inbound-funnel' && subsection && INBOUND_FUNNEL_SUBSECTION_NAMES[subsection])
      ? INBOUND_FUNNEL_SUBSECTION_NAMES[subsection]
    : (activeSection === 'peec-ai' && subsection && AEO_SUBSECTION_NAMES[subsection])
      ? AEO_SUBSECTION_NAMES[subsection]
    : (activeSection === 'paid-media')
      // The new pages title themselves as their sidebar tab; every other client exactly as before.
      ? (paid.v2 ? paidV2Title(paid, subsection) : subsection && PAID_MEDIA_SUBSECTION_NAMES[subsection] ? PAID_MEDIA_SUBSECTION_NAMES[subsection] : 'Overview')
    : (REPORT_NAMES[activeSection] ?? activeSection)

  // Health mode is an internal-only probe surface (the cron sweep self-fetches
  // as INTERNAL_ADMIN). Gate it so a client appending ?health=1 never sees the
  // raw beacon JSON instead of their report.
  if (healthParam === '1' && session?.user?.role?.startsWith('INTERNAL_')) {
    const element = getReportComponent(activeSection, clientSlug, servedDateRange, servedCompareRange, subsection, period, submittedBy, models, organicEntry?.channel ?? null, organicEntry?.view ?? null, aeo, aeoMin, sl, slPreview, slCols, slSort, snapshotParam, deltasParam ?? null, paid)
    return (
      <HealthProbe
        surface="dashboard"
        clientSlug={clientSlug}
        section={activeSection}
        element={element ?? <></>}
      />
    )
  }

  if (locked?.month && locked.outcome === 'replaced') {
    if (locked.hiddenMonthAttempt) logHiddenMonthAttempt(clientSlug, dateRangeParam, locked.month.dateRange)
    const sp = new URLSearchParams()
    if (section)         sp.set('section', section)
    if (subsectionParam) sp.set('subsection', subsectionParam)
    if (periodParam)     sp.set('period', periodParam)
    if (modelsParam)     sp.set('models', modelsParam)
    // Kept through the redirect, so a viewer's YTD or min is not reset to the default (Review Focus 1); a default value is left out.
    if (aeo !== 'month') sp.set('aeo', aeo)
    if (aeoMin !== 2)    sp.set('aeomin', String(aeoMin))
    if (sl !== 'brand') sp.set('sl', sl)
    if (slPreview) sp.set('slview', 'client')
    if (slColsValue) sp.set('slcols', slColsValue)
    if (slSortValue) sp.set('slsort', slSortValue)
    if (healthParam)     sp.set('health', healthParam)
    sp.set('dateRange', locked.month.dateRange)
    redirect(`/dashboard/${clientSlug}/reports?${sp.toString()}`)
  }

  // The v2 compare options (the default Previous Period label, an explicit No Comparison) are for a v2 AEO Overview
  // only: a v1 client's header stays exactly as it was (PR 532 review, finding 2). Resolved by the range the report
  // gets, so the start month rule can't pick one view for the header and another for the page.
  const aeoOverviewV2 = activeSection === 'peec-ai' && !subsection && (await resolveAeoOverviewLayout(client, servedDateRange)).isV2

  // The Export PDF stamp states a period only where the page range applies, which is exactly where
  // the header below shows a date picker: Executive Overview, Pacing etc. keep their own window, so a
  // ?dateRange carried over in the URL must not be stamped on them. Mirrors the picker conditions;
  // lib/export-period.pages.test.tsx holds stamp ⇔ picker.
  // The Technical Audit tab is a monthly snapshot chosen by its own select (snapshot=), so it has no date picker and
  // stamps no period (spec 2026-11-23 §4).
  const techAuditTab = activeSection === 'peec-ai' && subsection === 'technical-audit'
  const usesPageRange =
    ((activeSection === 'ga4' || activeSection === 'inbound-funnel') && subsection !== 'pacing' && subsection !== 'search-console') ||
    activeSection === 'paid-media' || activeSection === 'organic-social' ||
    (activeSection === 'peec-ai' && (!subsection || !!AEO_SUBSECTION_NAMES[subsection]) && !techAuditTab)

  return (
    <TooltipProvider delayDuration={150} skipDelayDuration={50}>
      <StickyReportHeader title={pageTitle} subtitle={client.name} logoUrl={client.logoUrl ?? undefined}>
        {((activeSection === 'ga4' || activeSection === 'inbound-funnel') && subsection !== 'pacing' && subsection !== 'search-console') && (
          <Suspense fallback={null}>
            <GA4DatePicker dateRange={dateRange} compareRange={compareRange} />
          </Suspense>
        )}
        {/* The AEO pages (Overview, PR Influence, Content Impact) honor the page
            date range, comparing against the previous period of equal length.
            Technical Audit picks a snapshot instead. */}
        {activeSection === 'peec-ai' && (!subsection || AEO_SUBSECTION_NAMES[subsection]) && !techAuditTab && (
          <Suspense fallback={null}>
            {aeoOverviewV2
              ? <GA4DatePicker dateRange={dateRange} compareRange={compareRange} defaultCompare="previous_period" explicitNone />
              : <GA4DatePicker dateRange={dateRange} compareRange={compareRange} />}
          </Suspense>
        )}
        {activeSection === 'paid-media' && (
          <Suspense fallback={null}>
            <GA4DatePicker dateRange={dateRange} compareRange={compareRange} />
          </Suspense>
        )}
        {activeSection === 'organic-social' && (
          <Suspense fallback={null}>
            {locked
              ? <OrganicRangeControl client={client} requested={dateRangeParam} role={session?.user?.role ?? null} {...(organicEntry?.view === 'social-listening' ? { socialListening: true } : {})} />
              : <GA4DatePicker dateRange={dateRange} compareRange={compareRange} />}
          </Suspense>
        )}
        {activeSection === 'peec-ai' && (!subsection || subsection === 'pr-influence' || subsection === 'content-impact') && (
          <Suspense fallback={null}>
            <ModelFilter selected={models} />
          </Suspense>
        )}
        <ExportPdfButton clientName={client.name} pageTitle={pageTitle} periodLabel={usesPageRange ? exportPeriodLabel(servedDateRange) : null}
          // The new Paid Media pages have no PDF export in phase 1 (pilot 7.4): no server export, and not this page pre-selected.
          {...(!paidV2Page && isServerExportSection(activeSection)
            ? { serverExport: {
                clientSlug,
                section: activeSection,
                // The tab the page resolved, never the raw param: the route accepts only a slug-shaped tab.
                subsection: resolveExportView(client, activeSection, subsectionParam ?? null).subsectionId,
                // The Executive Overview ignores ranges: it posts its fixed ones, so a stale ?compareRange= the request
                // validator refuses can't turn its export into a 400.
                dateRange: activeSection === 'executive-overview' ? 'last_30_days' : servedDateRange,
                compareRange: activeSection === 'executive-overview' ? null : servedCompareRange,
                models: activeSection === 'peec-ai' && models ? serializeModelsParam(models) : null,
                // AEO Overview with Show deltas off: the PDF follows the page (every other body is unchanged).
                ...(activeSection === 'peec-ai' && !subsection && deltasParam === 'off' ? { deltas: 'off' as const } : {}),
                // The trend chart's selection, read back by the chart from the export page's URL.
                ...(exportAeoTrend ? { aeoTrend: exportAeoTrend } : {}),
                // The topic matrix's mode, read back by the matrix from the export page's URL.
                ...(exportAeoMatrix ? { aeoMatrix: exportAeoMatrix } : {}),
                // The model gauges' metric, read back by the gauge grid from the export page's URL.
                ...(exportAeoGauge ? { aeoGauge: exportAeoGauge } : {}),
                // The AEO Informed Social tab's range and min, on that tab only (every other body is unchanged).
                ...(organicEntry?.view === 'aeo-informed' ? { aeo, aeoMin } : {}),
                // The Technical Audit tab's snapshot, on that tab only (the route drops one that isn't a date).
                ...(techAuditTab && snapshotParam ? { snapshot: snapshotParam } : {}),
                ...(organicEntry?.view === 'social-listening' && slColsValue ? { slCols: slColsValue } : {}),
                ...(organicEntry?.view === 'social-listening' && slSort !== 'posts' ? { slSort } : {}),
              } }
            : {})}
          // Bulk export (spec 2026-10-14-bulk-pdf-export-design): the client's exportable pages, this one pre-selected,
          // with the page's raw ranges; lib/export/bulk.ts applies each page's own (B5).
          bulk={{
            pages: exportablePages(client, 'internal'),
            currentKey: !paidV2Page && isServerExportSection(activeSection)
              ? `${activeSection}:${resolveExportView(client, activeSection, subsectionParam ?? null).subsectionId ?? ''}`
              : null,
            clientSlug, dateRange, compareRange,
            models: models ? serializeModelsParam(models) : null,
            fromSection: activeSection,
            lockedMonths: hasReportingMonths(client),
            // Started from the AEO tab: its page in the bulk export takes the same range and min (lib/export/bulk.ts).
            ...(organicEntry?.view === 'aeo-informed' ? { aeo, aeoMin } : {}),
            // Started from the AEO Overview: its page in the bulk export takes the Show deltas switch and the trend selection.
            ...(activeSection === 'peec-ai' && !subsection && deltasParam === 'off' ? { deltas: 'off' as const } : {}),
            ...(exportAeoTrend ? { aeoTrend: exportAeoTrend } : {}),
            ...(exportAeoMatrix ? { aeoMatrix: exportAeoMatrix } : {}),
            ...(exportAeoGauge ? { aeoGauge: exportAeoGauge } : {}),
            // Started from the Technical Audit tab: its page in the bulk export prints the same snapshot.
            ...(techAuditTab && snapshotParam ? { snapshot: snapshotParam } : {}),
            ...(organicEntry?.view === 'social-listening' && slColsValue ? { slCols: slColsValue } : {}),
            ...(organicEntry?.view === 'social-listening' && slSort !== 'posts' ? { slSort } : {}),
          }} />
      </StickyReportHeader>

      <div className="h-8" />

      <ReportErrorBoundary sectionName={pageTitle}>
        {/* Key on section+subsection so switching reports in the sidebar (a
            same-route ?section= change) remounts this boundary and shows the
            skeleton immediately, instead of holding the old section on screen
            for the duration of the new section's server-side data fetch.
            Organic Social keys on the RESOLVED subsection (organicEntry.id), not the
            raw param — a disallowed/bogus subsection degrades to Overview and must key
            identically to a plain Overview visit, or it forces a needless remount
            (PR #174 review). The key also gives each tab and month its own trend chart:
            the chart seeds its legend once per instance (organic-social/trends.tsx). */}
        <Suspense key={`${activeSection}:${activeSection === 'organic-social' ? (organicEntry?.id ?? '') : (subsection ?? '')}:${servedDateRange}:${servedCompareRange ?? ''}:${modelsParam ?? ''}${organicEntry?.view === 'aeo-informed' ? `:aeo=${aeo}:${aeoMin}` : ''}${organicEntry?.view === 'social-listening' ? `:sl=${sl}:${slPreview ? 'client' : 'staff'}` : ''}${activeSection === 'organic-social' && organicEntry?.view !== 'social-listening' && slPreview ? ':pv=client' : ''}${techAuditTab ? `:snapshot=${snapshotParam ?? ''}` : ''}${activeSection === 'paid-media' ? paidRouteKey(paid) : ''}`} fallback={<SectionSkeleton />}>
          {getReportComponent(activeSection, clientSlug, servedDateRange, servedCompareRange, subsection, period, submittedBy, models, organicEntry?.channel ?? null, organicEntry?.view ?? null, aeo, aeoMin, sl, slPreview, slCols, slSort, snapshotParam, deltasParam ?? null, paid)}
        </Suspense>
      </ReportErrorBoundary>
    </TooltipProvider>
  )
}
