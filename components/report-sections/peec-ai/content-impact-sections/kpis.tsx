// The six tiles at the top of Content Impact (FB-034, Tina's 4 new metrics, then Organic Users and Organic Key Events). The numbers are worked out in derive.ts.
import { EMPTY_COVERAGE_PROJECTION } from '@/lib/peec/coverage-projection'
import type { AEOModel } from '@/lib/peec/models'
import { KpiCard } from './cards'
import type { Ga4Config } from '@/lib/db/schema'
import { hasLeadEvents, leadEventNames } from '@/lib/ga4/lead-events'
import { aiReferral, citationShare, organic, organicEngagement, promptCoverage } from './derive'
import type { AeoLook } from './look'
import { rowsOf, valueOf, type ContentImpactRequests } from './requests'

type TileProps = { requests: ContentImpactRequests; models?: AEOModel[] | null; look?: AeoLook }

/** The names of the client's lead events, as its allowlist labels them (a row without a label is named by its events). */
const leadLabels = (config: Ga4Config): string[] =>
  config.leadEvents.flatMap((e) => (typeof e?.name === 'string' && e.name.trim() ? [e.name.trim()] : leadEventNames({ leadEvents: [e] })))

/** Each tile's words, shared with its placeholder. `ga4Config` words the Organic Key Events hint when the client has a lead-event allowlist. */
export const kpiWords = (models?: AEOModel[] | null, ga4Config?: Ga4Config | null) => ({
  citationShare: { label: 'Citation Share', hint: `Owned share of total AI citations${models ? ' · filtered to selected AI models' : ''}` },
  promptCoverage: { label: 'Prompt Coverage', hint: 'Tracked prompts citing owned domains' },
  aiReferral: { label: 'AI Referral Traffic', hint: `GA4 sessions from AI sources${models ? ' · across all AI engines' : ''}` },
  organic: { label: 'Organic Traffic', hint: 'GA4 Organic Search channel sessions' },
  organicUsers: { label: 'Organic Users', hint: 'GA4 users from Organic Search sessions' },
  organicKeyEvents: {
    label: 'Organic Key Events',
    hint: ga4Config && hasLeadEvents(ga4Config)
      ? `Lead events (${[...new Set(leadLabels(ga4Config))].join(', ')}) from Organic Search sessions`
      : 'GA4 key events from Organic Search sessions',
  },
})

// Tina's literal ask was deltas show "when you have a comparison period turned on", which means
// explicit toggle via the date picker. We gate ALL deltas (including
// Peec-driven Citation Share, which would otherwise show unconditionally
// because Peec returns prior values regardless of compareRange) on the
// user having explicitly turned on a comparison period (compareIso non-null).
// Truth-grounded: no fake "+0%" and no delta when the user did not opt in.
const shownDelta = ({ compareIso }: ContentImpactRequests, delta: number | null) =>
  compareIso !== null && delta !== null ? delta : undefined

export async function CitationShareTile({ requests, models, look }: TileProps) {
  const { citationSharePct, citationSharePctDelta } = citationShare(valueOf(await requests.overview))
  return (
    <KpiCard
      {...kpiWords(models).citationShare}
      value={citationSharePct !== null ? `${citationSharePct.toFixed(1)}%` : 'None'}
      live={citationSharePct !== null}
      delta={shownDelta(requests, citationSharePctDelta)}
      deltaMode="pp"
      look={look}
    />
  )
}

export async function PromptCoverageTile({ requests, models, look }: TileProps) {
  const [overview, coverage, coveragePrior] = await Promise.all([requests.overview, requests.coverage, requests.coveragePrior])
  const { promptCoveragePct, promptCoveragePctDelta } = promptCoverage({
    peecData: valueOf(overview),
    coverage: valueOf(coverage) ?? EMPTY_COVERAGE_PROJECTION,
    coveragePrior: valueOf(coveragePrior) ?? EMPTY_COVERAGE_PROJECTION,
    models,
  })
  return (
    <KpiCard
      {...kpiWords(models).promptCoverage}
      value={promptCoveragePct !== null ? `${promptCoveragePct}%` : 'None'}
      live={promptCoveragePct !== null}
      delta={shownDelta(requests, promptCoveragePctDelta)}
      deltaMode="pp"
      look={look}
    />
  )
}

export async function AiReferralTile({ requests, models, look }: TileProps) {
  const [traffic, trafficPrior] = await Promise.all([requests.traffic, requests.trafficPrior])
  const { aiReferralTraffic, aiReferralTrafficDelta } = aiReferral(rowsOf(traffic), rowsOf(trafficPrior))
  return (
    <KpiCard
      {...kpiWords(models).aiReferral}
      value={aiReferralTraffic !== null ? aiReferralTraffic.toLocaleString() : 'None'}
      live={aiReferralTraffic !== null}
      delta={shownDelta(requests, aiReferralTrafficDelta)}
      look={look}
    />
  )
}

export async function OrganicTile({ requests, models, look }: TileProps) {
  const [traffic, trafficPrior] = await Promise.all([requests.traffic, requests.trafficPrior])
  const { organicTraffic, organicTrafficDelta } = organic(rowsOf(traffic), rowsOf(trafficPrior))
  return (
    <KpiCard
      {...kpiWords(models).organic}
      value={organicTraffic !== null ? organicTraffic.toLocaleString() : 'None'}
      live={organicTraffic !== null}
      delta={shownDelta(requests, organicTrafficDelta)}
      look={look}
    />
  )
}

/** The Organic Users and Organic Key Events tiles share these requests. A failed GA4 query leaves "None" on both. */
async function organicTiles(requests: ContentImpactRequests) {
  const [main, prior, leadsMain, leadsPrior, clientRow] = await Promise.all([
    requests.organicEngagement, requests.organicEngagementPrior, requests.organicLeads, requests.organicLeadsPrior, requests.clientRow,
  ])
  // A fulfilled null is a client with no allowlist; a rejection is a failed lead query, which leaves key events unknown.
  const leads = leadsMain.status === 'fulfilled' && leadsMain.value === null
    ? null
    : { main: rowsOf(leadsMain), prior: rowsOf(leadsPrior) }
  return { ...organicEngagement(rowsOf(main), rowsOf(prior), leads), ga4Config: valueOf(clientRow)?.ga4Config }
}

export async function OrganicUsersTile({ requests, models, look }: TileProps) {
  const { users, usersDelta, ga4Config } = await organicTiles(requests)
  return (
    <KpiCard
      {...kpiWords(models, ga4Config).organicUsers}
      value={users !== null ? users.toLocaleString() : 'None'}
      live={users !== null}
      delta={shownDelta(requests, usersDelta)}
      look={look}
    />
  )
}

export async function OrganicKeyEventsTile({ requests, models, look }: TileProps) {
  const { keyEvents, keyEventsDelta, ga4Config } = await organicTiles(requests)
  return (
    <KpiCard
      {...kpiWords(models, ga4Config).organicKeyEvents}
      value={keyEvents !== null ? keyEvents.toLocaleString() : 'None'}
      live={keyEvents !== null}
      delta={shownDelta(requests, keyEventsDelta)}
      look={look}
    />
  )
}
