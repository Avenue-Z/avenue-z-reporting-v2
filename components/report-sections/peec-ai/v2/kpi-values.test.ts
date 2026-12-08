import { describe, it, expect } from 'vitest'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { buildPeecCtx, type KpiInputs, type PeecCtx } from '../ctx'
import type { BrandRanking, PeecOverview } from '@/lib/peec/client'
import type { AiKpiWindow } from '@/lib/ga4/ai-kpis'
import type { VisibilityV2 } from '@/lib/aeo/v2/types'
import { computeKpiTile, trackedRank } from './kpi-values'
import { rankBrands } from '@/lib/aeo/v2/rank'
import { formatDelta, deltaTone } from './delta'

const brand = (over: Partial<BrandRanking>): BrandRanking => ({
  rank: 1, name: 'X', visibility: 0, visibilityDelta: 0, sov: 0, sovDelta: 0,
  sentiment: 0, sentimentDelta: 0, position: 1, positionDelta: 0, ...over,
})

function rankings(): BrandRanking[] {
  const rows: BrandRanking[] = []
  for (let i = 1; i <= 29; i++) {
    // Ranks 1-8 sit above Renaissance's 24.9, ranks 10-29 below it, so rank 9 is real.
    const visibility = i < 9 ? 60 - i : 24 - i * 0.5
    rows.push(brand({ rank: i, name: `B${i}`, visibility, visibilityDelta: 0 }))
  }
  // Rank 8 fell from 28 to 25.5; Renaissance fell from 28.88 to 24.9, so it was 8th before and is 9th now.
  rows[7] = brand({ rank: 8, name: 'B8', visibility: 25.5, visibilityDelta: -2.5 })
  rows[8] = brand({ rank: 9, name: 'Renaissance', visibility: 24.9, visibilityDelta: -3.98, sov: 10, sovDelta: 1.2, sentiment: 0.17, sentimentDelta: -0.015, isYou: true })
  return rows
}

const data = {
  ...FIXTURE_PEEC_CTX.data,
  brandRankings: rankings(),
  competitorAverages: { visibility: 19.7, sov: 5.5, sentiment: 0.1, position: 4 },
  topDomains: [
    { domain: 'renaissancebenefits.com', retrieved: 37.0, retrievedDelta: -10.28, citationRate: 1, citationRateDelta: 0, citationCount: 1, priorCitationCount: 1, type: 'Own' as const },
  ],
} as PeecOverview

const win = (total: number, sessions: number, leads: number): AiKpiWindow => ({
  totalSessions: total,
  bySource: [
    { source: 'chatgpt.com', sessions: Math.round(sessions / 2), keyEvents: 50 },
    { source: 'perplexity.ai', sessions: sessions - Math.round(sessions / 2), keyEvents: 50 },
  ],
  leadsBySource: [{ source: 'chatgpt.com', leads }],
})

const ok: KpiInputs = {
  saved: null,
  ga4Connected: true,
  ga4: { status: 'ok', now: win(28785, 234, 4), prior: win(41618, 104, 1) },
  profoundSentiment: null,
  tracked: null,
}

/** The tracked-brand results (section 02's rows) for the same brands: a brand flagged with no prior row has a null prior. */
function trackedOf(rows: BrandRanking[], priorOnly?: VisibilityV2['priorOnly']): VisibilityV2 {
  return {
    roster: rows.map((b) => b.name),
    // Ranked as the builders rank section 02's table: competition ranking, tied brands share a rank (#651, #656 review).
    brands: rankBrands(rows.map((b) => ({
      name: b.name, isYou: !!b.isYou, visibility: b.visibility,
      visibilityPrior: b.hasPrior === false ? null : b.visibility - b.visibilityDelta,
      sov: b.sov, sovPrior: b.hasPrior === false ? null : b.sov - b.sovDelta, usedAsSource: null, usedAsSourcePrior: null,
    }))),
    trend: [],
    usedAsSourceBasis: 'answers',
    you: rows.find((b) => b.isYou)?.name ?? null,
    ...(priorOnly ? { priorOnly } : {}),
  }
}

function ctx(over: { kpi?: Partial<KpiInputs>; models?: ('ChatGPT')[] | null; provider?: 'peec' | 'profound'; d?: PeecOverview } = {}): PeecCtx {
  const d = over.d ?? data
  return buildPeecCtx({
    data: d,
    provider: over.provider ?? 'peec',
    models: over.models ?? null,
    aiTraffic: { available: false, sessions: 0, sessionsPrior: null },
    audience: 'internal',
    // By default the tracked results hold the same brands as the overview, so the rank cases below read as before.
    kpi: { ...ok, tracked: { status: 'ok', data: trackedOf(d.brandRankings) }, ...over.kpi },
  })
}

// Every KPI's unit and the delta it prints, against the spec (5.3): rates in pts, counts in %, rank in places.
// A planted unit swap (pts <-> pct), a pct change computed as a difference, or a rank sign flip each fails a row.
describe('every KPI prints its delta in its own unit', () => {
  it.each([
    ['visibility', 'pts', '-4.0 pts'],
    ['share-of-voice', 'pts', '+1.2 pts'],
    ['visibility-rank', 'places', '↓ 1 place'],
    ['used-as-source', 'pts', '-10.3 pts'],
    ['sentiment', 'pts', '-0.8 pts'],
    ['ai-sessions', 'pct', '+125.0%'],
    ['ai-traffic-share', 'pts', '+0.6 pts'],
    ['ai-leads', 'pct', '+300.0%'],
    ['ai-cvr', 'pts', '+0.7 pts'],
  ] as const)('%s: %s, prints %s', (id, unit, text) => {
    const t = computeKpiTile(id, ctx())
    expect(t.unit).toBe(unit)
    expect(formatDelta(t.delta, t.unit)).toBe(text)
  })
})

describe('computeKpiTile', () => {
  it('visibility', () => {
    const t = computeKpiTile('visibility', ctx())
    expect(t.value).toBe('24.9%')
    expect(t.delta).toBeCloseTo(-3.98)
    expect(t.unit).toBe('pts')
    expect(t.footer).toBe('Competitor avg · 19.7%')
    expect(t.badge).toBe('Peec')
  })

  it('rank', () => {
    const t = computeKpiTile('visibility-rank', ctx())
    expect(t.value).toBe('#9 of 29')
    expect(t.unit).toBe('places')
    // prior rank 8, current rank 9: prior - current = -1 (moved down one place)
    expect(t.delta).toBe(-1)
  })

  it('rank delta through the tile is prior minus current', () => {
    const a = brand({ rank: 1, name: 'A', visibility: 50, visibilityDelta: 20 })
    const you = brand({ rank: 2, name: 'You', visibility: 40, visibilityDelta: -15, isYou: true })
    const b = brand({ rank: 3, name: 'B', visibility: 35, visibilityDelta: 0 })
    const t = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [a, you, b] } as PeecOverview }))
    expect(t.value).toBe('#2 of 3')
    expect(t.delta).toBe(-1)
  })

  it('rank delta is 0 on a tie, even when the tied brand sorts ahead', () => {
    const a = brand({ rank: 1, name: 'A', visibility: 50 })
    const t = brand({ rank: 2, name: 'T', visibility: 30 })
    const you = brand({ rank: 3, name: 'You', visibility: 30, isYou: true })
    const tile = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [a, t, you] } as PeecOverview }))
    // Value and change share the tie-aware rule: tied for 2nd, no move.
    expect(tile.value).toBe('#2 of 3')
    expect(tile.delta).toBe(0)
  })

  it('rank delta is 0 with many brands tied at 0%', () => {
    const rows = [brand({ rank: 1, name: 'A', visibility: 40 })]
    for (let i = 2; i <= 9; i++) rows.push(brand({ rank: i, name: `Z${i}`, visibility: 0 }))
    rows.push(brand({ rank: 10, name: 'You', visibility: 0, isYou: true }))
    const tile = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: rows } as PeecOverview }))
    expect(tile.value).toBe('#2 of 10')
    expect(tile.delta).toBe(0)
  })

  it('the prior rank counts brands with a strictly higher prior visibility', () => {
    const a = brand({ name: 'A', visibility: 50, visibilityDelta: 20 })
    const you = brand({ name: 'You', visibility: 40, visibilityDelta: -15, isYou: true })
    const b = brand({ name: 'B', visibility: 35, visibilityDelta: 0 })
    // prior: You 55, A 30, B 35, so 1st; now 2nd: prior - current = -1, one place down
    const r = trackedRank(trackedOf([a, you, b]))!
    expect(r.value).toBe('#2 of 3')
    expect(formatDelta(r.delta, 'places')).toBe('↓ 1 place')
    expect(deltaTone(-1, 'higher', 'places')).toBe('bad')
  })

  it('used as a source', () => {
    const t = computeKpiTile('used-as-source', ctx())
    expect(t.value).toBe('37.0%')
    expect(t.delta).toBeCloseTo(-10.28)
    expect(t.footer).toBe('Answers that retrieved renaissancebenefits.com')
  })

  it('peec sentiment is rescaled to 0-100', () => {
    const t = computeKpiTile('sentiment', ctx())
    expect(t.value).toBe('59')
    expect(t.delta).toBeCloseTo(-0.75)
    // The fixture's competitors all carry raw sentiment 0 (scored), so their average is 50.
    expect(t.footer).toBe('0–100 score · Competitor avg 50')
  })

  it('peec sentiment with nothing scored is no data, not a neutral 50 (PR #583 review)', () => {
    const rows = rankings().map((b) => (b.isYou ? { ...b, sentiment: 0, sentimentDelta: 0, sentimentScored: false } : b))
    const t = computeKpiTile('sentiment', ctx({ d: { ...data, brandRankings: rows } as PeecOverview }))
    expect(t.value).toBe('--')
    expect(t.delta).toBeNull()
    expect(t.footer).toBe('No sentiment scored in this period')
    expect(t.state).toBe('unavailable')
  })

  it('peec sentiment invents no change when only the prior period was unscored', () => {
    const rows = rankings().map((b) => (b.isYou ? { ...b, sentiment: 0.2, sentimentDelta: 0.2, priorSentimentScored: false } : b))
    const t = computeKpiTile('sentiment', ctx({ d: { ...data, brandRankings: rows } as PeecOverview }))
    expect(t.value).toBe('60')
    expect(t.delta).toBeNull()
  })

  it('peec sentiment competitor average leaves out unscored competitors', () => {
    const rows = rankings().map((b) => (b.isYou ? b : { ...b, sentiment: 0.4, sentimentScored: b.rank > 3 ? false : true }))
    const t = computeKpiTile('sentiment', ctx({ d: { ...data, brandRankings: rows } as PeecOverview }))
    expect(t.footer).toBe('0–100 score · Competitor avg 70')
  })

  it('the sentiment competitor average leaves out every row flagged as the client (PR #583 round 2)', () => {
    const rows = [
      brand({ rank: 1, name: 'Acme', visibility: 40, sentiment: 0.2, isYou: true }),
      brand({ rank: 2, name: 'Acme Labs', visibility: 30, sentiment: 1, isYou: true }),
      brand({ rank: 3, name: 'Other', visibility: 20, sentiment: 0 }),
    ]
    const t = computeKpiTile('sentiment', ctx({ d: { ...data, brandRankings: rows } as PeecOverview }))
    expect(t.footer).toBe('0–100 score · Competitor avg 50')
  })

  it('a prior tie rebuilt in floating point stays a tie (PR #583 round 2)', () => {
    // You at 7/90 with no change; a rival that was also at 7/90 and fell to 3/90. Level before, so you did not move.
    const you = brand({ rank: 1, name: 'You', visibility: (7 / 90) * 100, visibilityDelta: 0, isYou: true })
    const rival = brand({ rank: 2, name: 'Rival', visibility: (3 / 90) * 100, visibilityDelta: (3 / 90 - 7 / 90) * 100 })
    expect(rival.visibility - rival.visibilityDelta).not.toBe(you.visibility)
    const t = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [you, rival] } as PeecOverview }))
    expect(t.value).toBe('#1 of 2')
    expect(t.delta).toBe(0)
  })

  it('rank value and change use one rule: tied at 30 with the only other brand reads #1 of 2 and up 1 place', () => {
    const other = brand({ rank: 1, name: 'Other', visibility: 30, visibilityDelta: -10 })
    const you = brand({ rank: 2, name: 'You', visibility: 30, visibilityDelta: 0, isYou: true })
    const t = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [other, you] } as PeecOverview }))
    expect(t.value).toBe('#1 of 2')
    expect(formatDelta(t.delta, t.unit)).toBe('↑ 1 place')
  })

  // #656 review: the client's name must never decide its rank. The same data under any name reads the same tile.
  it.each(['Acme', 'You', 'Zed', 'iPullRank'])('a tie reads the same whatever the client is called (%s)', (name) => {
    const prior = brand({ rank: 2, name: 'Rival', visibility: (3 / 90) * 100, visibilityDelta: (3 / 90 - 7 / 90) * 100 })
    const level = brand({ rank: 1, name, visibility: (7 / 90) * 100, visibilityDelta: 0, isYou: true })
    const fell = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [level, prior] } as PeecOverview }))
    expect([fell.value, fell.delta]).toEqual(['#1 of 2', 0])
    const other = brand({ rank: 1, name: 'Other', visibility: 30, visibilityDelta: -10 })
    const you = brand({ rank: 2, name, visibility: 30, visibilityDelta: 0, isYou: true })
    const tied = computeKpiTile('visibility-rank', ctx({ d: { ...data, brandRankings: [other, you] } as PeecOverview }))
    expect([tied.value, formatDelta(tied.delta, tied.unit)]).toEqual(['#1 of 2', '↑ 1 place'])
  })

  it('with a model filter and no identified brand, rank and sentiment stay unavailable (PR #583 review)', () => {
    const d = { ...data, brandRankings: data.brandRankings.map((b) => ({ ...b, isYou: false })) } as PeecOverview
    for (const id of ['visibility-rank', 'sentiment', 'visibility'] as const) {
      const t = computeKpiTile(id, ctx({ d, models: ['ChatGPT'] }))
      expect(t.state).toBe('unavailable')
      expect(t.footer).toBe('Brand not identified')
    }
  })

  it('used as a source with no owned domain', () => {
    const t = computeKpiTile('used-as-source', ctx({ d: { ...data, topDomains: [] } as PeecOverview }))
    expect(t.value).toBe('--')
    expect(t.footer).toBe('No owned domain cited')
  })

  it('leads footer names key events when there is no lead-event split', () => {
    const w = (t: number, s: number): AiKpiWindow => ({ ...win(t, s, 0), leadsBySource: null })
    const l = computeKpiTile('ai-leads', ctx({ kpi: { ga4: { status: 'ok', now: w(1000, 80), prior: w(900, 70) } } }))
    expect(l.footer).toBe('GA4 key events from AI sessions')
  })

  it('ga4 tiles', () => {
    const c = ctx()
    const s = computeKpiTile('ai-sessions', c)
    expect(s.value).toBe('234')
    expect(s.delta).toBeCloseTo(125.0)
    expect(s.badge).toBe('GA4')
    const sh = computeKpiTile('ai-traffic-share', c)
    expect(sh.value).toBe('0.8%')
    expect(sh.delta).toBeCloseTo(0.56, 1)
    const l = computeKpiTile('ai-leads', c)
    expect(l.value).toBe('4')
    expect(l.delta).toBe(300)
    expect(l.footer).toBe('GA4 lead events from AI sessions')
    const cv = computeKpiTile('ai-cvr', c)
    expect(cv.value).toBe('1.7%')
    expect(cv.delta).toBeCloseTo(0.75, 1)
  })

  it('prior zero gives no delta', () => {
    const c = ctx({ kpi: { ga4: { status: 'ok', now: win(28785, 234, 4), prior: win(41618, 0, 0) } } })
    expect(computeKpiTile('ai-sessions', c).delta).toBeNull()
    expect(computeKpiTile('ai-leads', c).delta).toBeNull()
    expect(computeKpiTile('ai-cvr', c).delta).toBeNull()
  })

  it('ga4 error', () => {
    const c = ctx({ kpi: { ga4: { status: 'error' } } })
    const t = computeKpiTile('ai-sessions', c)
    expect(t.value).toBe('--')
    expect(t.footer).toBe('GA4 data unavailable')
    expect(t.state).toBe('unavailable')
    expect(computeKpiTile('visibility', c).value).toBe('24.9%')
  })

  it('not connected', () => {
    const t = computeKpiTile('ai-leads', ctx({ kpi: { ga4Connected: false, ga4: { status: 'not-configured' } } }))
    expect(t.state).toBe('not-connected')
    expect(t.footer).toBe('Source not connected')
    expect(t.value).toBe('--')
    expect(t.delta).toBeNull()
  })

  it('model filter', () => {
    const c = ctx({ models: ['ChatGPT'] })
    for (const id of ['visibility', 'share-of-voice', 'used-as-source', 'ai-sessions', 'ai-leads'] as const) {
      expect(computeKpiTile(id, c).delta).toBeNull()
    }
    const r = computeKpiTile('visibility-rank', c)
    expect(r.value).toBe('--')
    expect(r.footer).toBe('Not available with a model filter')
    expect(computeKpiTile('ai-sessions', c).value).toBe('117')
  })

  it('profound used-as-source is unavailable', () => {
    const t = computeKpiTile('used-as-source', ctx({ provider: 'profound' }))
    expect(t.state).toBe('unavailable')
    expect(t.footer).toBe('Not available from Profound')
    expect(t.badge).toBe('Profound')
  })

  it('profound sentiment', () => {
    const t = computeKpiTile('sentiment', ctx({ provider: 'profound', kpi: { profoundSentiment: { now: 72.4, prior: 70 } } }))
    expect(t.value).toBe('72%')
    expect(t.delta).toBeCloseTo(2.4)
    expect(computeKpiTile('sentiment', ctx({ provider: 'profound' })).value).toBe('--')
  })

  it('profound sentiment from the v2 report: value, delta in pts, footer, badge', () => {
    const t = computeKpiTile('sentiment', ctx({ provider: 'profound', kpi: { profoundSentiment: { now: 62.4, prior: 60.1 } } }))
    expect(t.value).toBe('62%')
    expect(t.delta).toBeCloseTo(2.3)
    expect(t.footer).toBe('Share of positive mentions')
    expect(t.badge).toBe('Profound')
  })

  it('profound sentiment with no current value shows -- and no delta', () => {
    const t = computeKpiTile('sentiment', ctx({ provider: 'profound', kpi: { profoundSentiment: { now: null, prior: 60 } } }))
    expect(t.value).toBe('--')
    expect(t.delta).toBeNull()
    expect(t.footer).toBe('Profound data unavailable')
    expect(t.state).toBe('unavailable')
  })

  it('a KPI that cannot be split by model stays visible under a model filter, even on Profound', () => {
    const t = computeKpiTile('sentiment', ctx({ provider: 'profound', models: ['ChatGPT'] }))
    expect(t.footer).toBe('Not available with a model filter')
    expect(t.state).toBe('ok')
  })

  it('profound sentiment with no prior has no delta', () => {
    const t = computeKpiTile('sentiment', ctx({ provider: 'profound', kpi: { profoundSentiment: { now: 62.4, prior: null } } }))
    expect(t.value).toBe('62%')
    expect(t.delta).toBeNull()
  })

  it('no identified brand', () => {
    const d = { ...data, brandRankings: data.brandRankings.map((b) => ({ ...b, isYou: false })) } as PeecOverview
    const t = computeKpiTile('visibility', ctx({ d }))
    expect(t.value).toBe('--')
    expect(t.footer).toBe('Brand not identified')
    expect(t.state).toBe('unavailable')
  })
})

// PR #583 review, round 4 (Thomas, on the combined slices 2-6 and #624): the providers flag a brand or domain with no
// row in the comparison window (hasPrior: false), and the tiles must not print a change built from the substituted
// prior. Each probe runs on both providers.
describe('a missing comparison row is no change, not a measured one (PR #583 round 4)', () => {
  const providers = ['peec', 'profound'] as const

  it.each(providers)('%s: the client with no prior row has no visibility, share of voice or rank change', (provider) => {
    // As the providers build it: deltas 0 (prior = current), so B8 (fell 28 -> 25.5) used to read as passed: "up 1".
    const rows = rankings().map((b) => (b.isYou ? { ...b, visibilityDelta: 0, sovDelta: 0, hasPrior: false } : { ...b, hasPrior: true }))
    const c = ctx({ provider, d: { ...data, brandRankings: rows } as PeecOverview })
    expect(computeKpiTile('visibility', c).delta).toBeNull()
    expect(computeKpiTile('share-of-voice', c).delta).toBeNull()
    const rank = computeKpiTile('visibility-rank', c)
    expect(rank.value).toBe('#9 of 29')
    expect(rank.delta).toBeNull()
    expect(rank.state).toBe('ok')
  })

  it.each(providers)('%s: a new entrant above the client is the one-place drop it is', (provider) => {
    // The client and every other brand held still; N is new this period (no prior row), now above the client.
    const a = brand({ rank: 1, name: 'A', visibility: 50, hasPrior: true })
    const n = brand({ rank: 2, name: 'N', visibility: 45, hasPrior: false })
    const you = brand({ rank: 3, name: 'You', visibility: 40, isYou: true, hasPrior: true })
    const b = brand({ rank: 4, name: 'B', visibility: 35, hasPrior: true })
    const t = computeKpiTile('visibility-rank', ctx({ provider, d: { ...data, brandRankings: [a, n, you, b] } as PeecOverview }))
    expect(t.value).toBe('#3 of 4')
    expect(t.delta).toBe(-1)
    expect(formatDelta(t.delta, t.unit)).toBe('↓ 1 place')
  })

  it.each(providers)('%s: a new entrant below the client moves nothing', (provider) => {
    const a = brand({ rank: 1, name: 'A', visibility: 50, hasPrior: true })
    const you = brand({ rank: 2, name: 'You', visibility: 40, isYou: true, hasPrior: true })
    const n = brand({ rank: 3, name: 'N', visibility: 10, hasPrior: false })
    expect(computeKpiTile('visibility-rank', ctx({ provider, d: { ...data, brandRankings: [a, you, n] } as PeecOverview })).delta).toBe(0)
  })

  it.each(providers)('%s: the owned domain with no prior row has no Used as a source change', (provider) => {
    const own = { ...data.topDomains[0], retrievedDelta: 0, hasPrior: false }
    const t = computeKpiTile('used-as-source', ctx({ provider, d: { ...data, topDomains: [own] } as PeecOverview }))
    if (provider === 'peec') {
      expect(t.value).toBe('37.0%')
      expect(t.delta).toBeNull()
    } else {
      // Profound has no per-answer retrieval metric: the tile is unavailable either way (spec 7).
      expect(t.state).toBe('unavailable')
      expect(t.delta).toBeNull()
    }
  })

  it.each(providers)('%s: rows without the flag (a cache entry written before it) keep their changes', (provider) => {
    const c = ctx({ provider })
    expect(computeKpiTile('visibility', c).delta).toBeCloseTo(-3.98)
    expect(computeKpiTile('visibility-rank', c).delta).toBe(-1)
  })
})

// PR #642 review, round 5 (Thomas): the rank tile says "among tracked brands", so it reads the tracked-brand results section
// 02 shows, not the overview's rankings (on Profound those include brands that were only mentioned), and its prior rank
// counts a tracked brand that had a prior row and has none now. Each probe runs on both providers.
describe('the rank tile reads the tracked brands (PR #642 round 5)', () => {
  const providers = ['peec', 'profound'] as const
  const tracked = (v: VisibilityV2): Partial<KpiInputs> => ({ tracked: { status: 'ok', data: v } })

  it.each(providers)('%s: a more visible brand that was only mentioned does not push the client down', (provider) => {
    // The overview ranks a mentioned-only brand above the client: #2 of 3 there.
    const overview = [
      brand({ rank: 1, name: 'Mentioned', visibility: 50, hasPrior: true }),
      brand({ rank: 2, name: 'You', visibility: 40, isYou: true, hasPrior: true }),
      brand({ rank: 3, name: 'B', visibility: 30, hasPrior: true }),
    ]
    // Section 02's tracked table has the client first of 3.
    const rows = trackedOf([
      brand({ name: 'You', visibility: 40, isYou: true }),
      brand({ name: 'B', visibility: 30 }),
      brand({ name: 'C', visibility: 10 }),
    ])
    const t = computeKpiTile('visibility-rank', ctx({ provider, d: { ...data, brandRankings: overview } as PeecOverview, kpi: tracked(rows) }))
    expect(t.value).toBe('#1 of 3')
    expect(t.delta).toBe(0)
    expect(t.footer).toBe('Ranked by AI visibility among tracked brands')
  })

  it.each(providers)('%s: a tracked rival with a prior row and none now counts in the prior rank', (provider) => {
    // The client held at 20%; a rival was at 40% in the prior report and is absent now. The client moved from 2nd to 1st.
    const overview = [brand({ rank: 1, name: 'You', visibility: 20, isYou: true, hasPrior: true })]
    const you = brand({ name: 'You', visibility: 20, isYou: true })
    // Profound lists every tracked asset, at 0 when it has no row; Peec lists this window's rows, with the rival in priorOnly.
    const rows = provider === 'profound'
      ? trackedOf([you, brand({ name: 'Rival', visibility: 0, visibilityDelta: -40 })])
      : trackedOf([you], [{ name: 'Rival', visibilityPrior: 40 }])
    const t = computeKpiTile('visibility-rank', ctx({ provider, d: { ...data, brandRankings: overview } as PeecOverview, kpi: tracked(rows) }))
    expect(t.value).toBe(provider === 'profound' ? '#1 of 2' : '#1 of 1')
    expect(t.delta).toBe(1)
    expect(formatDelta(t.delta, t.unit)).toBe('↑ 1 place')
  })

  it.each(providers)('%s: a prior-only brand below the client moves nothing', (provider) => {
    const t = computeKpiTile('visibility-rank', ctx({
      provider,
      kpi: tracked(trackedOf([brand({ name: 'You', visibility: 20, isYou: true })], [{ name: 'Gone', visibilityPrior: 5 }])),
    }))
    expect(t.delta).toBe(0)
  })

  it.each(providers)('%s: tracked results that failed or were not fetched leave the tile unavailable, not the overview rank', (provider) => {
    for (const kpi of [{ tracked: { status: 'error' } }, { tracked: null }] as Partial<KpiInputs>[]) {
      const t = computeKpiTile('visibility-rank', ctx({ provider, kpi }))
      expect(t.state).toBe('unavailable')
      expect(t.value).toBe('--')
      expect(t.footer).toBe('Tracked brands unavailable')
    }
  })

  it.each(providers)('%s: a client with no row in the tracked results is unavailable', (provider) => {
    const named = trackedOf([brand({ name: 'B', visibility: 30 })])
    const missing = computeKpiTile('visibility-rank', ctx({ provider, kpi: tracked({ ...named, you: 'You' }) }))
    expect(missing.state).toBe('unavailable')
    expect(missing.footer).toBe("Not in this period's tracked brands")
    const unnamed = computeKpiTile('visibility-rank', ctx({ provider, kpi: tracked(named) }))
    expect(unnamed.footer).toBe('Brand not identified')
  })

  it.each(providers)('%s: a model filter keeps the tile blank without tracked results', (provider) => {
    const t = computeKpiTile('visibility-rank', ctx({ provider, models: ['ChatGPT'], kpi: { tracked: null } }))
    expect(t.value).toBe('--')
    expect(t.footer).toBe('Not available with a model filter')
    expect(t.state).toBe('ok')
  })
})
