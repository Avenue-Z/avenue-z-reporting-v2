// The four headline numbers of Content Impact, read by both the KPI tiles and the AI narrative, so the two can never
// disagree on a number. Each change is against the comparison period, and null when either side is missing.
import type { PeecOverview } from '@/lib/peec/client'
import { ownedPromptCoveragePctForModels } from '@/lib/peec/url-citations'
import { coverageAvailable as isCoverageUsable, type CoverageProjection } from '@/lib/peec/coverage-projection'
import type { AEOModel } from '@/lib/peec/models'
import type { GA4Row } from '@/lib/ga4/types'
import { isAiSource } from '@/lib/constants'
import { sumLeadEventConversions } from '@/lib/ga4/lead-events'
import { ownDomainsOf } from './requests'

/** KPI 1: Citation Share. Mirror Overview's definition (peec-ai/index.tsx).
 *  Numerator: peecData.yourBrandCitations. Denominator: peecData.totalCitations.
 *  Prior values come from peecData.yourBrandCitationsPrior + .totalCitationsPrior. */
export function citationShare(peecData: PeecOverview | null) {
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
  return { citationSharePct, citationSharePctDelta, yourBrandCitations, totalCitationsAllDomains }
}

/** KPI 2: Prompt Coverage. Percent of tracked prompts citing any owned domain
 *  (union of prompt IDs across owned domains). Prior period uses the same
 *  definition over coveragePrior.
 *  CI-1: both current and prior go through the model-aware helper so
 *  the value (not just its delta) reacts to the selected AI model filter.
 *  With models null/empty this is identical to ownedPromptCoveragePct. */
export function promptCoverage({ peecData, coverage, coveragePrior, models }: {
  peecData: PeecOverview | null
  coverage: CoverageProjection
  coveragePrior: CoverageProjection
  models?: AEOModel[] | null
}) {
  const ownDomains = ownDomainsOf(peecData)
  const totalTrackedPrompts = peecData?.trackedPrompts.length ?? 0
  // coverageAvailable distinguishes a known 0 from missing data (fetch failed / unconfigured / demo): only the former
  // shows 0. An incomplete walk (D-21) is missing data too (M3).
  const coverageAvailable = isCoverageUsable(coverage)
  const coveragePriorAvailable = isCoverageUsable(coveragePrior)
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
  return { promptCoveragePct, promptCoveragePctDelta }
}

// Helper: sessions sum across rows filtered by predicate. Returns null only
// when rows itself is null (query rejected); 0 means "real zero".
const sumSessions = (
  rows: GA4Row[] | null,
  pred: (r: GA4Row) => boolean,
): number | null => {
  if (rows === null) return null
  return rows.filter(pred).reduce((s, r) => s + (Number(r.sessions) || 0), 0)
}

const isAiRow = (r: GA4Row) =>
  isAiSource(String(r.sessionSource ?? ''))
const isOrganicRow = (r: GA4Row) =>
  String(r.sessionDefaultChannelGroup ?? '') === 'Organic Search'

/** KPI 3: AI Referral Traffic. Sessions from AI sources, from the sessionSource ×
 *  sessionDefaultChannelGroup query so prior-period is available in one
 *  place. Delta = ((current - prior) / prior) * 100 when prior > 0. */
export function aiReferral(ga4TrafficMainRows: GA4Row[] | null, ga4TrafficPriorRows: GA4Row[] | null) {
  const aiReferralTraffic = sumSessions(ga4TrafficMainRows, isAiRow)
  const aiReferralTrafficPrior = sumSessions(ga4TrafficPriorRows, isAiRow)
  const aiReferralTrafficDelta =
    aiReferralTraffic != null && aiReferralTrafficPrior != null && aiReferralTrafficPrior > 0
      ? ((aiReferralTraffic - aiReferralTrafficPrior) / aiReferralTrafficPrior) * 100
      : null
  return { aiReferralTraffic, aiReferralTrafficDelta }
}

/** KPI 4: Organic Traffic. GA4's "Organic Search" channel grouping,
 *  includes Google, Bing, etc. organic search but excludes paid search,
 *  direct, referral, AI sources. Delta same as AI Referral Traffic. */
export function organic(ga4TrafficMainRows: GA4Row[] | null, ga4TrafficPriorRows: GA4Row[] | null) {
  const organicTraffic = sumSessions(ga4TrafficMainRows, isOrganicRow)
  const organicTrafficPrior = sumSessions(ga4TrafficPriorRows, isOrganicRow)
  const organicTrafficDelta =
    organicTraffic != null && organicTrafficPrior != null && organicTrafficPrior > 0
      ? ((organicTraffic - organicTrafficPrior) / organicTrafficPrior) * 100
      : null
  return { organicTraffic, organicTrafficDelta }
}

/** A GA4 cell as a number. Null when it is missing, blank or not a number: a bad cell must not read as 0. */
const cellNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Sums one metric over the Organic Search rows. Null when rows is null or any such cell is malformed; no such row is 0. */
function sumOrganic(rows: GA4Row[] | null, metric: 'activeUsers' | 'keyEvents'): number | null {
  if (rows === null) return null
  let sum = 0
  for (const r of rows.filter(isOrganicRow)) {
    const n = cellNumber(r[metric])
    if (n === null) return null
    sum += n
  }
  return sum
}

const percentChange = (current: number | null, prior: number | null) =>
  current !== null && prior !== null && prior > 0 ? ((current - prior) / prior) * 100 : null

/** KPIs 5 and 6: Organic Users and Organic Key Events, both for Organic Search sessions only.
 *  `main` / `prior` come from the activeUsers + keyEvents query. `leads` is null when the client has no lead-event
 *  allowlist (key events are then GA4's keyEvents); with an allowlist its summed eventCount counts instead, the same
 *  rule as the Overview's AI search leads, and a failed lead query (null rows) leaves key events unknown. */
export function organicEngagement(
  main: GA4Row[] | null,
  prior: GA4Row[] | null,
  leads: { main: GA4Row[] | null; prior: GA4Row[] | null } | null,
) {
  const users = sumOrganic(main, 'activeUsers')
  const usersPrior = sumOrganic(prior, 'activeUsers')
  const keyEvents = leads ? sumLeadEventConversions(leads.main) : sumOrganic(main, 'keyEvents')
  const keyEventsPrior = leads ? sumLeadEventConversions(leads.prior) : sumOrganic(prior, 'keyEvents')
  return {
    users,
    usersDelta: percentChange(users, usersPrior),
    keyEvents,
    keyEventsDelta: percentChange(keyEvents, keyEventsPrior),
  }
}
