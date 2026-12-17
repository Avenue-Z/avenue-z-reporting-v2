import { Suspense } from 'react'
import { notFound, redirect } from 'next/navigation'
import { getClientBySlug } from '@/lib/db/queries'
import { paidV2DeepLink } from '@/components/report-sections/paid-media/v2/route'
import { REPORT_NAMES, resolveOrganicSubsection, type OrganicView } from '@/lib/constants'
import type { DashChannel } from '@/lib/organic-social/metrics'
import { Header } from '@/components/layout/header'
import { ReportErrorBoundary } from '@/components/report-sections/error-boundary'
import { ExecSummary } from '@/components/report-sections/exec-summary'
import { ExecutiveOverviewReport } from '@/components/report-sections/executive-overview'
import { GA4Report } from '@/components/report-sections/ga4'
import { MetaAdsReport } from '@/components/report-sections/meta-ads'
import { PaidSearchReport } from '@/components/report-sections/paid-search'
import { EmailMarketingReport } from '@/components/report-sections/email-marketing'
import { BlendedPerformanceReport } from '@/components/report-sections/blended-performance'
import { LinkedInAdsReport } from '@/components/report-sections/linkedin-ads'
import { SnapchatAdsReport } from '@/components/report-sections/snapchat-ads'
import { TikTokAdsReport } from '@/components/report-sections/tiktok-ads'
import { ShopifyPerformanceReport } from '@/components/report-sections/shopify-performance'
import { HubSpotPerformanceReport } from '@/components/report-sections/hubspot-performance'
import { InboundFunnelReport } from '@/components/report-sections/inbound-funnel'
import { RedditAdsReport } from '@/components/report-sections/reddit-ads'
import { BingAdsReport } from '@/components/report-sections/bing-ads'
import { OrganicSocialReport } from '@/components/report-sections/organic-social'
import { ReportDateRange } from './report-date-range'
import { hasReportingMonths } from '@/lib/organic-social/reporting-months'
import { OrganicRangeControl } from '@/components/report-sections/organic-social/range-control'
import { requireStaff } from '@/lib/auth/page-access'
import { parseSlPreview } from '@/lib/organic-social/social-listening/params'

function ReportSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-lg border border-white/[0.06] bg-bg-surface"
          />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-lg border border-white/[0.06] bg-bg-surface" />
    </div>
  )
}

function getReportSection(reportSlug: string, clientSlug: string, dateRange: string, compareRange: string | null, organicChannel: DashChannel | null, organicView: OrganicView = null, slPreview = false) {
  switch (reportSlug) {
    case 'exec-summary':
      return <ExecSummary clientSlug={clientSlug} />
    case 'executive-overview':
      return <ExecutiveOverviewReport clientSlug={clientSlug} />
    case 'ga4':
      return <GA4Report clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'meta-ads':
      return <MetaAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'google-ads':
      return <PaidSearchReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'email-marketing':
      return <EmailMarketingReport clientSlug={clientSlug} />
    case 'blended-performance':
      return <BlendedPerformanceReport clientSlug={clientSlug} />
    case 'linkedin-ads':
      return <LinkedInAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'snapchat-ads':
      return <SnapchatAdsReport clientSlug={clientSlug} />
    case 'tiktok-ads':
      return <TikTokAdsReport clientSlug={clientSlug} />
    case 'shopify-performance':
      return <ShopifyPerformanceReport clientSlug={clientSlug} />
    case 'hubspot-performance':
      return <HubSpotPerformanceReport clientSlug={clientSlug} />
    case 'inbound-funnel':
      return <InboundFunnelReport clientSlug={clientSlug} />
    case 'reddit-ads':
      return <RedditAdsReport clientSlug={clientSlug} />
    case 'bing-ads':
      return <BingAdsReport clientSlug={clientSlug} />
    case 'organic-social':
      // A deep-link renders this client's landing tab, the same one the SPA route's
      // ?subsection= param resolves to when it is absent (Spec 1 §5.2). Hard-coding Overview
      // here rendered a tab a client that hides Overview cannot navigate to. The health sweep
      // and cache warmer fetch this route's portal twin, not this one (Paul's review of PR 255).
      return <OrganicSocialReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} channel={organicChannel} view={organicView} {...(slPreview ? { slPreview: true } : {})} />
    default:
      return null
  }
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientSlug: string; reportSlug: string }>
  searchParams: Promise<{ dateRange?: string; compareRange?: string; slview?: string }>
}) {
  const { clientSlug, reportSlug } = await params
  await requireStaff()
  const { dateRange: dateRangeParam, compareRange: compareRangeParam, slview: slViewParam } = await searchParams
  // Staff's "Preview as client" on an Organic Social tab (the last look fixes, L5), as the SPA route reads it.
  const slPreview = parseSlPreview(slViewParam)
  const client = await getClientBySlug(clientSlug)
  if (!client) notFound()

  if (!client.enabledReports.includes(reportSlug as typeof client.enabledReports[number])) {
    notFound()
  }

  // A client on the new Paid Media pages never sees the old paid components here: this route has no way to carry a
  // subsection, so it hands over to the SPA route with the same ranges.
  const paidTarget = paidV2DeepLink(client, 'internal', reportSlug)
  if (paidTarget === 'not-found') notFound()
  if (paidTarget) {
    const sp = new URLSearchParams({ section: 'paid-media' })
    if (paidTarget.subsection) sp.set('subsection', paidTarget.subsection)
    if (dateRangeParam)    sp.set('dateRange', dateRangeParam)
    if (compareRangeParam) sp.set('compareRange', compareRangeParam)
    redirect(`/dashboard/${clientSlug}/reports?${sp.toString()}`)
  }

  const organicEntry = resolveOrganicSubsection(client, null)
  const organicChannel = organicEntry.channel
  // Organic Social titles itself from the tab it lands on, the same rule as the SPA route's
  // `pageTitle` (reports/page.tsx): Overview keeps the report name, a platform tab uses its label.
  // The error boundary below reuses it, as the SPA's does. deep-link-parity.test.tsx holds the two
  // routes together, so neither can drift from the other.
  const reportName =
    reportSlug === 'organic-social' && (organicChannel != null || organicEntry.view != null)
      ? organicEntry.label
      : (REPORT_NAMES[reportSlug] ?? reportSlug)
  const dateRange = dateRangeParam ?? 'last_30_days'
  const compareRange = compareRangeParam ?? null

  return (
    <>
      <Header title={reportName} subtitle={client.name}>
        {/* executive-overview resolves its own fixed range internally (no compareRange
            support), so the picker here would be a dead control for that slug only. */}
        {reportSlug !== 'executive-overview' && (
          <Suspense fallback={null}>
            {reportSlug === 'organic-social' && hasReportingMonths(client)
              ? <OrganicRangeControl client={client} requested={dateRangeParam} {...(organicEntry.view === 'social-listening' ? { socialListening: true } : {})} />
              : <ReportDateRange value={dateRange} compareValue={compareRange} />}
          </Suspense>
        )}
      </Header>

      <div className="divider-full mb-8" />

      <ReportErrorBoundary sectionName={reportName}>
        {/* A preview gets its own key, so its per-view chart state starts fresh (as the SPA route's key does); without one
            the tree is exactly as before. */}
        {slPreview
          ? <Suspense key="preview" fallback={<ReportSkeleton />}>
            {getReportSection(reportSlug, clientSlug, dateRange, compareRange, organicChannel, organicEntry.view ?? null, slPreview)}
          </Suspense>
          : <Suspense fallback={<ReportSkeleton />}>
            {getReportSection(reportSlug, clientSlug, dateRange, compareRange, organicChannel, organicEntry.view ?? null, slPreview)}
          </Suspense>}
      </ReportErrorBoundary>
    </>
  )
}
