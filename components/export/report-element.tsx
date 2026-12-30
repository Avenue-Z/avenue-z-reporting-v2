// The live report component the export page renders for a view, with the props the report pages pass it
// (getReportComponent in app/{portal,dashboard}/[clientSlug]/reports/page.tsx; pinned by report-views.pages.test.tsx).
// Server-only: it imports the report components, so the export route (which only needs resolveExportView) never does.
import type { ReactElement } from 'react'
import type { AEOModel } from '@/lib/peec/models'
import type { ExportView } from '@/lib/export/report-view'
import type { AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { OrganicSocialReport } from '@/components/report-sections/organic-social'
import type { SlToggleChart } from '@/lib/organic-social/social-listening/params'
import type { SlBrandView } from '@/lib/organic-social/social-listening/types'
import type { SlAuthorSort } from '@/lib/organic-social/social-listening/picks'
import { PeecAIReport } from '@/components/report-sections/peec-ai'
import { PRInfluenceReport } from '@/components/report-sections/peec-ai/pr-influence'
import { ContentImpactReport } from '@/components/report-sections/peec-ai/content-impact'
import { TechnicalAuditPage } from '@/components/report-sections/peec-ai/technical-audit'
import { PaidMediaOverviewReport } from '@/components/report-sections/paid-media/overview'
import { PaidSearchReport } from '@/components/report-sections/paid-search'
import { MetaAdsReport } from '@/components/report-sections/meta-ads'
import { LinkedInAdsReport } from '@/components/report-sections/linkedin-ads'
import { ExecutiveOverviewReport } from '@/components/report-sections/executive-overview'

/** The AEO Informed Social tab's Peec limit in the PDF export, inside the export's 40 s ready budget (spec 2026-11-12 section 4). */
export const AEO_EXPORT_DEADLINE_MS = 30_000

export interface ExportViewParams {
  clientSlug: string
  dateRange: string
  compareRange: string | null
  models: AEOModel[] | null
  /** The AEO Informed Social tab's range and min competitors; Month and 2 when absent, as on the page. */
  aeo?: AeoRange
  /** The Technical Audit tab's snapshot date; absent, the latest the requester may see. */
  snapshot?: string
  /** The Social Listening tab's charts set to columns (slcols); every other toggle chart prints its line. */
  slCols?: readonly SlToggleChart[]
  /** The Social Listening authors table's order (slsort); posts when absent. */
  slSort?: SlAuthorSort
  /** The Social Listening tab's Brand view (slbrand); the section prints All results until the view is released. */
  slBrand?: SlBrandView
  /** AEO Overview's `?deltas=` as the page holds it (only `off` means anything). */
  deltas?: string | null
}

export function exportReportElement(view: ExportView, { clientSlug, dateRange, compareRange, models, aeo, snapshot, slCols, slSort, slBrand, deltas }: ExportViewParams): ReactElement {
  switch (view.section) {
    case 'organic-social':
      // Locked months resolve inside OrganicSocialReport from the raw range, as on the page.
      // aeo on the AEO Informed Social tab only, as the report pages pass them (getReportComponent), with the export's own limit:
      // a slow Peec read must print its card rather than leave the export "still loading" (the 40 s ready budget below, as the CRM's 25 s).
      // The Social Listening tab prints the client's view, brand then industry, whichever pill was open (spec 2026-11-19 R2-5). The AEO tab
      // prints the client's view of its graph notes too (feedback 2026-12-01, spec 2026-12-01-aeo-tab-1201-feedback.md section 4.5).
      return <OrganicSocialReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} channel={view.channel} view={view.view}
        {...(view.view === 'aeo-informed' ? { aeo: aeo ?? 'month', aeoDeadlineMs: AEO_EXPORT_DEADLINE_MS, exporting: true } : {})}
        {...(view.view === 'social-listening' ? { exporting: true, ...(slCols?.length ? { slCols } : {}), ...(slSort && slSort !== 'posts' ? { slSort } : {}), ...(slBrand === 'unowned' ? { slBrand } : {}) } : {})} />
    case 'peec-ai':
      if (view.subsectionId === 'pr-influence')    return <PRInfluenceReport clientSlug={clientSlug} dateRange={dateRange} models={models} />
      if (view.subsectionId === 'content-impact')  return <ContentImpactReport audience="client" clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange ?? undefined} models={models} />
      // Always the client view, whoever exports (as Social Listening): published snapshots only, so a draft date prints the
      // latest published one, and no staff-only parts.
      if (view.subsectionId === 'technical-audit') return <TechnicalAuditPage clientSlug={clientSlug} snapshot={snapshot} exporting />
      return <PeecAIReport audience="client" clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} deltas={deltas ?? null} models={models} />
    case 'paid-media':
      if (view.subsectionId === 'meta')        return <MetaAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      if (view.subsectionId === 'linkedin')    return <LinkedInAdsReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      if (view.subsectionId === 'paid-search') return <PaidSearchReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
      // As the portal route; the dashboard route drops compareRange here (a live-page drift, PR 1 review record).
      return <PaidMediaOverviewReport clientSlug={clientSlug} dateRange={dateRange} compareRange={compareRange} />
    case 'executive-overview':
      // It resolves its own windows (last 30 days, year to date, as of today); the page passes it only the slug.
      // A deadline for the CRM fetches, under the 40 s ready budget: Salesforce's own timeout is 60 s, and a slow CRM
      // must print its "Couldn't load" card rather than leave the export "still loading" (Thomas, #354).
      return <ExecutiveOverviewReport clientSlug={clientSlug} crmDeadlineMs={25_000} />
  }
}
