import type { KpiId } from '@/lib/report-sections/aeo-kpis'
import { summarizeAiKpis } from '@/lib/ga4/ai-kpis'
import type { BrandRanking } from '@/lib/peec/client'
import type { PeecCtx } from '../ctx'
import type { DeltaUnit } from './delta'
import { pctChange } from './delta'
import { KPI_CATALOG, peecSentimentScore, unavailableReason } from './kpi-catalog'

export type KpiTileModel = {
  id: KpiId
  label: string
  badge: 'Peec' | 'Profound' | 'GA4'
  value: string
  delta: number | null
  unit: DeltaUnit
  footer: string
  state: 'ok' | 'not-connected' | 'unavailable'
}

const NO_VALUE = '--'

const fmt1 = (x: number): string => x.toFixed(1)

function mean(xs: number[]): number | null {
  return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

/** Visibility (0-100) differences smaller than this are a tie. The prior is rebuilt as visibility - visibilityDelta,
 *  which is not exact in floating point, so two brands level in the prior period can differ in the last bits
 *  (PR #583 review, round 2). Real visibility steps are far larger: 1 answer in 10,000 is 0.01 points. */
const RANK_TIE_EPSILON = 1e-6

/** False only when the provider says this brand or domain has no row in the comparison window. Its deltas are then 0
 *  by construction (prior = current), not measured. Absent (an older cache entry) reads as measured, as before. */
const measured = (x: { hasPrior?: boolean }): boolean => x.hasPrior !== false

/** Prior rank: 1 + the number of other brands whose measured prior visibility (visibility - visibilityDelta) is higher,
 *  ties level. A brand with no prior row is not counted: it had no measured visibility then (on Profound, it was below
 *  the 2,000-row page that holds the client), so a new entrant above the client reads as the drop it is instead of
 *  being given a prior equal to its current visibility (PR #583 review, round 4). Only meaningful when the client
 *  itself was measured; the rank tile shows no change otherwise. */
export function priorRank(rankings: BrandRanking[], you: BrandRanking): number {
  const prior = (b: BrandRanking) => b.visibility - b.visibilityDelta
  const mine = prior(you)
  return 1 + rankings.filter((b) => b !== you && measured(b) && prior(b) - mine > RANK_TIE_EPSILON).length
}

/** Current rank by the same rule as priorRank: 1 + the number of other brands with higher visibility, so a tie does not read as a move. */
function currentRank(rankings: BrandRanking[], you: BrandRanking): number {
  return 1 + rankings.filter((b) => b !== you && b.visibility - you.visibility > RANK_TIE_EPSILON).length
}

/** `noData`: the source answered but has nothing to show for this KPI, so the tile is 'unavailable' (hidden from clients). */
type Body = { value: string; delta: number | null; footer: string; noData?: boolean }

const pct = (n: number, d: number): number | null => (d > 0 ? (100 * n) / d : null)
const pctText = (x: number | null): string => (x === null ? NO_VALUE : `${fmt1(x)}%`)
const diff = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b)

function aeoBody(id: KpiId, ctx: PeecCtx, you: BrandRanking): Body {
  const avg = ctx.data.competitorAverages
  switch (id) {
    case 'visibility': {
      const v = ctx.modelActive ? ctx.visFiltered : you.visibility
      return { value: v === null ? NO_VALUE : `${fmt1(v)}%`, delta: measured(you) ? you.visibilityDelta : null, footer: `Competitor avg · ${fmt1(avg.visibility)}%` }
    }
    case 'share-of-voice': {
      const v = ctx.modelActive ? mean(ctx.llmFiltered.map((r) => r.sov)) : you.sov
      return { value: v === null ? NO_VALUE : `${fmt1(v)}%`, delta: measured(you) ? you.sovDelta : null, footer: `Competitor avg · ${fmt1(avg.sov)}%` }
    }
    case 'visibility-rank':
      return {
        // Value and change use one rule (ties count as level), so a tie can never read as #2 and "up 1 place" at once.
        value: `#${currentRank(ctx.data.brandRankings, you)} of ${ctx.data.brandRankings.length}`,
        // No prior row for the client: no prior rank to compare with (PR #583 review, round 4).
        delta: measured(you) ? priorRank(ctx.data.brandRankings, you) - currentRank(ctx.data.brandRankings, you) : null,
        footer: 'Ranked by AI visibility among tracked brands',
      }
    case 'used-as-source': {
      const own = ctx.data.topDomains.find((d) => d.type === 'Own')
      if (!own) return { value: NO_VALUE, delta: null, footer: 'No owned domain cited' }
      const v = ctx.modelActive ? mean(ctx.llmFiltered.map((r) => r.ownDomainRetrieved)) : own.retrieved
      return { value: v === null ? NO_VALUE : `${fmt1(v)}%`, delta: measured(own) ? own.retrievedDelta : null, footer: `Answers that retrieved ${own.domain}` }
    }
    default: {
      // sentiment (Peec). A brand with no scored mention has sentiment 0 by construction, which would print as a
      // neutral 50: show no data instead, and no change when either period was unscored.
      if (you.sentimentScored === false) return { value: NO_VALUE, delta: null, footer: 'No sentiment scored in this period', noData: true }
      // Every row flagged as the client is left out (a brand name containing the client's, too), as the data's own
      // competitorAverages does, not just the one row shown on the tile (PR #583 review, round 2).
      const scored = ctx.data.brandRankings.filter((b) => !b.isYou && !('sentimentScored' in b && b.sentimentScored === false))
      const compAvg = mean(scored.map((b) => peecSentimentScore(b.sentiment)))
      return {
        value: String(Math.round(peecSentimentScore(you.sentiment))),
        delta: you.priorSentimentScored === false ? null : 50 * you.sentimentDelta,
        footer: compAvg === null ? '0–100 score' : `0–100 score · Competitor avg ${Math.round(compAvg)}`,
      }
    }
  }
}

function ga4Body(id: KpiId, ctx: PeecCtx): Body {
  const g = ctx.kpi.ga4
  if (g.status !== 'ok') return { value: NO_VALUE, delta: null, footer: 'GA4 data unavailable' }
  const now = summarizeAiKpis(g.now, ctx.models)
  const prior = g.prior ? summarizeAiKpis(g.prior, ctx.models) : null
  switch (id) {
    case 'ai-sessions':
      return { value: now.sessions.toLocaleString(), delta: prior ? pctChange(now.sessions, prior.sessions) : null, footer: 'GA4 sessions from AI referrers' }
    case 'ai-traffic-share': {
      const n = pct(now.sessions, now.totalSessions)
      return {
        value: pctText(n),
        delta: prior ? diff(n, pct(prior.sessions, prior.totalSessions)) : null,
        footer: `of ${now.totalSessions.toLocaleString()} total sessions`,
      }
    }
    case 'ai-leads':
      return {
        value: now.leads.toLocaleString(),
        delta: prior ? pctChange(now.leads, prior.leads) : null,
        footer: now.leadBasis === 'lead-events' ? 'GA4 lead events from AI sessions' : 'GA4 key events from AI sessions',
      }
    default: {
      // ai-cvr
      const n = pct(now.leads, now.sessions)
      return {
        value: pctText(n),
        delta: prior ? diff(n, pct(prior.leads, prior.sessions)) : null,
        footer: 'AI search leads ÷ AI search sessions',
      }
    }
  }
}

export function computeKpiTile(id: KpiId, ctx: PeecCtx): KpiTileModel {
  const { label, source, unit } = KPI_CATALOG[id]
  const badge: KpiTileModel['badge'] = source === 'ga4' ? 'GA4' : ctx.provider === 'profound' ? 'Profound' : 'Peec'
  const tile = (state: KpiTileModel['state'], b: Body): KpiTileModel => ({ id, label, badge, unit, state, ...b })

  const reason = unavailableReason(id, { ga4Connected: ctx.kpi.ga4Connected, provider: ctx.provider })
  if (reason) {
    return tile(reason === 'Source not connected' ? 'not-connected' : 'unavailable', { value: NO_VALUE, delta: null, footer: reason })
  }

  let body: Body
  let state: KpiTileModel['state'] = 'ok'
  const profoundSentiment = ctx.provider === 'profound' && id === 'sentiment'
  // A KPI whose data failed to load is 'unavailable': clients never see it (the part drops non-ok tiles for them),
  // staff see it dimmed with the reason. Pending Paul's confirmation (slice 6 PR).
  if (source === 'ga4') {
    body = ga4Body(id, ctx)
    if (ctx.kpi.ga4.status !== 'ok') state = 'unavailable'
  } else if (profoundSentiment) {
    const s = ctx.kpi.profoundSentiment
    if (s && s.now !== null) {
      body = { value: `${Math.round(s.now)}%`, delta: s.prior === null ? null : s.now - s.prior, footer: 'Share of positive mentions' }
    } else {
      state = 'unavailable'
      body = { value: NO_VALUE, delta: null, footer: 'Profound data unavailable' }
    }
  } else if (!ctx.you) {
    // Clients never see this tile (the part drops non-ok tiles for them); staff see it dimmed.
    state = 'unavailable'
    body = { value: NO_VALUE, delta: null, footer: 'Brand not identified' }
  } else {
    body = aeoBody(id, ctx, ctx.you)
    if (body.noData) state = 'unavailable'
  }

  if (ctx.modelActive) {
    body = { ...body, delta: null }
    // A KPI with no per-model figure is blank for everyone, with the reason; not a failure, so it stays visible.
    // Unless the brand itself is missing: that tile stays 'Brand not identified' and hidden from clients.
    const brandMissing = !profoundSentiment && !ctx.you
    if ((id === 'visibility-rank' || id === 'sentiment') && !brandMissing) {
      state = 'ok'
      body = { value: NO_VALUE, delta: null, footer: 'Not available with a model filter' }
    }
  }
  return tile(state, body)
}
