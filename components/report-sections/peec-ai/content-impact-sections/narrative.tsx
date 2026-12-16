// FB-033: the Executive Synopsis card (AI-generated, Glean-backed) and what it is told. Drawn only when SHOW_AI_NARRATIVE
// is on. It waits for its own inputs, so with the flag off none of this runs.
import type { TopDomain } from '@/lib/peec/client'
import type { ContentImpactSynopsisContext } from '@/lib/peec/content-impact-synopsis'
import { EMPTY_COVERAGE_PROJECTION } from '@/lib/peec/coverage-projection'
import { filterCompetitorDomains, isBrandAbsent } from '@/lib/peec/competitor-tables'
import { sumByModel, filterDomainRowsByModel } from '@/lib/peec/by-model'
import type { AEOModel } from '@/lib/peec/models'
import { ContentImpactSynopsis } from '../content-impact-synopsis'
import { aiReferral, citationShare, organic, promptCoverage } from './derive'
import { ownDomainsOf, rowsOf, valueOf, type ContentImpactRequests } from './requests'

export async function NarrativeSection({ requests, clientSlug, dateRange, models }: {
  requests: ContentImpactRequests
  clientSlug: string
  dateRange?: string
  models?: AEOModel[] | null
}) {
  const [peecResult, coverageResult, coveragePriorResult, trafficResult, trafficPriorResult, urlCitationsResult] = await Promise.all([
    requests.overview, requests.coverage, requests.coveragePrior, requests.traffic, requests.trafficPrior, requests.urlCitations,
  ])
  const peecData = valueOf(peecResult)
  const urlCitations = valueOf(urlCitationsResult) ?? []
  const ownDomains        = ownDomainsOf(peecData)
  const competitorDomains = (peecData?.topDomains ?? []).filter(d => d.type === 'Competitor')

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

  // Every value here is the one the KPI tiles show (derive.ts), so the synopsis and the
  // tiles can never disagree on a numeric claim.
  const { citationSharePct, citationSharePctDelta, yourBrandCitations, totalCitationsAllDomains } = citationShare(peecData)
  const { promptCoveragePct } = promptCoverage({
    peecData,
    coverage: valueOf(coverageResult) ?? EMPTY_COVERAGE_PROJECTION,
    coveragePrior: valueOf(coveragePriorResult) ?? EMPTY_COVERAGE_PROJECTION,
    models,
  })
  const { aiReferralTraffic, aiReferralTrafficDelta } = aiReferral(rowsOf(trafficResult), rowsOf(trafficPriorResult))
  const { organicTraffic, organicTrafficDelta } = organic(rowsOf(trafficResult), rowsOf(trafficPriorResult))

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

  // Brand-absent URLs: cited URLs that do NOT mention your brand and DO mention at least one competitor brand.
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

  return <ContentImpactSynopsis clientSlug={clientSlug} dateRange={dateRange} context={synopsisContext} />
}
