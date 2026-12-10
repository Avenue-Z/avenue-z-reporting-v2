import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./client', async (orig) => ({
  ...(await orig<typeof import('./client')>()),
  profoundPost: vi.fn(),
}))
vi.mock('./assets', async (orig) => ({
  ...(await orig<typeof import('./assets')>()),
  getProfoundAssets: vi.fn(),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))

import { profoundPost } from './client'
import { getProfoundAssets, type ProfoundAsset } from './assets'
import { getClientBySlug } from '@/lib/db/queries'
import type { ProfoundNamedRow } from './report-rows'
import { buildProfoundModels, getProfoundModelsV2 } from './models-v2'

const assets: ProfoundAsset[] = [
  { name: 'Avenue Z', website: 'avenuez.com', alternateDomains: [], isOwned: true },
  { name: 'iPullRank', website: 'ipullrank.com', alternateDomains: [], isOwned: false },
]
const vis = (model: string, asset: string, v: number, sov: number): ProfoundNamedRow => ({
  dims: { model, asset_name: asset },
  metrics: { visibility_score: v, share_of_voice: sov },
})
const cite = (model: string, host: string, share: number): ProfoundNamedRow => ({
  dims: { model, hostname: host },
  metrics: { citation_share: share },
})

const overallRow = (asset: string, v: number): ProfoundNamedRow => ({ dims: { asset_name: asset }, metrics: { visibility_score: v } })

const base = {
  assets,
  yourBrand: 'Avenue Z',
  vis: [
    vis('ChatGPT', 'Avenue Z', 0.1859, 0.3),
    vis('ChatGPT', 'iPullRank', 0.1, 0.1),
    vis('Google AI Overviews', 'Avenue Z', 0.2, 0.4),
    vis('Google Gemini', 'Avenue Z', 0.05, 0.05),
    vis('ChatGPT', 'Untracked Co', 0.9, 0.9),
    vis('Bard', 'Avenue Z', 0.5, 0.5),
  ],
  visPrior: [vis('ChatGPT', 'Avenue Z', 0.1, 0.2)],
  cites: [
    cite('ChatGPT', 'www.avenuez.com', 0.05),
    cite('ChatGPT', 'ipullrank.com', 0.02),
    cite('ChatGPT', 'youtube.com', 0.1),
    cite('Google AI Overviews', 'youtube.com', 0.1),
  ],
  citesPrior: [cite('ChatGPT', 'avenuez.com', 0.04)],
  overall: [overallRow('Avenue Z', 0.15), overallRow('iPullRank', 0.1)],
}

describe('buildProfoundModels', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  beforeEach(() => warn.mockClear())
  const out = buildProfoundModels(base)
  const chat = out.models.find((m) => m.model === 'ChatGPT')!

  it('lists the mapped models in AEO_MODELS order, citations basis', () => {
    expect(out.models.map((m) => m.model)).toEqual(['ChatGPT', 'Gemini', 'Google'])
    expect(out.usedAsSourceBasis).toBe('citations')
  })
  it('turns fractions into percent', () => {
    expect(chat.visibility.you).toBeCloseTo(18.59, 6)
    expect(chat.sov.you).toBeCloseTo(30, 6)
  })
  it('keeps an untracked asset out of every competitor average', () => {
    expect(chat.visibility.competitorAvg).toBeCloseTo(10, 6)
    expect(chat.sov.competitorAvg).toBeCloseTo(10, 6)
  })
  it('computes Used as a source from the citations matching the asset domains', () => {
    expect(chat.usedAsSource.you).toBeCloseTo(5, 6)
    expect(chat.usedAsSource.competitorAvg).toBeCloseTo(2, 6)
    expect(chat.usedAsSource.youPrior).toBeCloseTo(4, 6)
  })
  it('is 0 when the model has citations but none match, null when it has none', () => {
    const google = out.models.find((m) => m.model === 'Google')!
    expect(google.usedAsSource.you).toBe(0)
    const gemini = out.models.find((m) => m.model === 'Gemini')!
    expect(gemini.usedAsSource.you).toBeNull()
    expect(gemini.usedAsSource.competitorAvg).toBeNull()
  })
  it('gives a tracked asset with no row on a model with data zero, and a null prior when absent before too', () => {
    const google = out.models.find((m) => m.model === 'Google')!
    expect(google.visibility.competitorAvg).toBe(0)
    expect(google.visibility.youPrior).toBeNull()
    expect(chat.visibility.youPrior).toBeCloseTo(10, 6)
  })
  it('gives a null prior when the asset has no domain', () => {
    const o = buildProfoundModels({ ...base, assets: [assets[0], { ...assets[1], website: null }] })
    expect(o.models.find((m) => m.model === 'ChatGPT')!.usedAsSource.competitorAvg).toBeNull()
  })
  it('warns once for unmapped models', () => {
    buildProfoundModels(base)
    const calls = warn.mock.calls.filter(([m]) => String(m).startsWith('[profound] unmapped'))
    expect(calls).toEqual([['[profound] unmapped models dropped: Bard']])
  })
  it('resolves you over assets in rank order with isOwned', () => {
    const owned = assets.map((a) => ({ ...a, isOwned: true }))
    const o = buildProfoundModels({ ...base, assets: owned, yourBrand: '' })
    expect(o.models.find((m) => m.model === 'ChatGPT')!.visibility.you).toBeCloseTo(18.59, 6)
  })
  it('keeps only the first raw model (sorted) when two Profound names map to one bucket, and warns', () => {
    // 'Gemini' and 'Google Gemini' both map to Gemini; 'Gemini' sorts first.
    const o = buildProfoundModels({
      ...base,
      vis: [...base.vis, vis('Gemini', 'Avenue Z', 0.3, 0.6), vis('Gemini', 'iPullRank', 0.2, 0.2)],
      cites: [...base.cites, cite('Gemini', 'avenuez.com', 0.07), cite('Google Gemini', 'avenuez.com', 0.5)],
    })
    const gemini = o.models.find((m) => m.model === 'Gemini')!
    expect(gemini.visibility.you).toBeCloseTo(30, 6) // not 30 + 5
    expect(gemini.sov.you).toBeCloseTo(60, 6)
    expect(gemini.visibility.competitorAvg).toBeCloseTo(20, 6)
    expect(gemini.usedAsSource.you).toBeCloseTo(7, 6) // not 7 + 50
    const calls = warn.mock.calls.filter(([m]) => String(m).startsWith('[profound] several models'))
    expect(calls).toEqual([['[profound] several models map to Gemini: Gemini, Google Gemini; using Gemini']])
  })
  it('picks the kept raw name per window, so a model renamed between windows keeps its gauge (review record, slice 5)', () => {
    // 'Gemini' in the prior window only, 'Google Gemini' in the current only: one name across both windows would keep
    // 'Gemini' (sorted first) and drop every current row, losing the gauge.
    const o = buildProfoundModels({
      ...base,
      vis: [...base.vis.filter((r) => r.dims.model !== 'Google Gemini'), vis('Google Gemini', 'Avenue Z', 0.3, 0.6)],
      visPrior: [...base.visPrior, vis('Gemini', 'Avenue Z', 0.2, 0.5)],
      cites: [...base.cites, cite('Google Gemini', 'avenuez.com', 0.07)],
      citesPrior: [...base.citesPrior, cite('Gemini', 'avenuez.com', 0.05)],
    })
    const gemini = o.models.find((m) => m.model === 'Gemini')!
    expect(gemini).toBeDefined()
    expect(gemini.visibility.you).toBeCloseTo(30, 6)
    expect(gemini.visibility.youPrior).toBeCloseTo(20, 6)
    expect(gemini.usedAsSource.you).toBeCloseTo(7, 6)
    expect(gemini.usedAsSource.youPrior).toBeCloseTo(5, 6)
    expect(warn.mock.calls.filter(([m]) => String(m).startsWith('[profound] several models'))).toEqual([])
  })
  it('ranks owned assets for you by overall visibility, not the sum over models', () => {
    // Per model, iPullRank sums higher (0.5 + 0.5); overall, Avenue Z is the more visible.
    const owned = assets.map((a) => ({ ...a, isOwned: true }))
    const o = buildProfoundModels({
      ...base,
      assets: owned,
      yourBrand: '',
      vis: [vis('ChatGPT', 'Avenue Z', 0.4, 0.3), vis('ChatGPT', 'iPullRank', 0.5, 0.1), vis('Google Gemini', 'iPullRank', 0.5, 0.1)],
      overall: [overallRow('Avenue Z', 0.6), overallRow('iPullRank', 0.3)],
    })
    expect(o.models.find((m) => m.model === 'ChatGPT')!.visibility.you).toBeCloseTo(40, 6)
  })
  it('is empty when nobody is the client', () => {
    expect(buildProfoundModels({ ...base, yourBrand: 'Nobody' }).models).toEqual([])
  })
  it('names the resolved client, and says so when none resolves (review record ○5)', () => {
    expect(out.you).toBe('Avenue Z')
    expect(buildProfoundModels({ ...base, yourBrand: 'Nobody' }).you).toBeNull()
  })
  it('does not break on a vendor name like __proto__', () => {
    const o = buildProfoundModels({ ...base, cites: [...base.cites, cite('ChatGPT', '__proto__', 0.5)], vis: [...base.vis, vis('ChatGPT', '__proto__', 0.1, 0.1)] })
    expect(o.models.length).toBe(3)
  })
})

describe('getProfoundModelsV2', () => {
  beforeEach(() => {
    vi.mocked(profoundPost).mockReset()
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue(assets)
    vi.mocked(profoundPost).mockImplementation((async (_p: string, body: { dimensions: string[]; metrics: string[] }) => ({
      info: { query: { dimensions: [...body.dimensions].sort(), metrics: [...body.metrics].sort() } },
      data: [],
    })) as never)
  })

  it('scopes citations to visibility prompts and visibility to the tracked assets only', async () => {
    await getProfoundModelsV2('avenue-z', 'last_30_days', 'previous_period')
    const calls = vi.mocked(profoundPost).mock.calls as unknown as [string, { filters?: { field: string; operator: string; value: unknown }[] }][]
    expect(calls).toHaveLength(5)
    const cites = calls.filter(([p]) => p === '/v1/reports/citations')
    const visCalls = calls.filter(([p]) => p === '/v1/reports/visibility')
    expect(cites).toHaveLength(2)
    expect(visCalls).toHaveLength(3)
    // The ranking call is section 02's: overall visibility per asset, current window.
    const overall = (vi.mocked(profoundPost).mock.calls as unknown as [string, { dimensions: string[]; metrics: string[] }][])
      .filter(([p, b]) => p === '/v1/reports/visibility' && b.dimensions.length === 1)
    expect(overall).toHaveLength(1)
    expect(overall[0][1].dimensions).toEqual(['asset_name'])
    expect(overall[0][1].metrics).toContain('visibility_score')
    for (const [, b] of cites) expect(b.filters?.some((f) => f.field === 'analysis_type' && f.value === 'visibility')).toBe(true)
    for (const [, b] of visCalls) {
      expect(b.filters).toEqual([{ field: 'asset_name', operator: 'in', value: ['Avenue Z', 'iPullRank'] }])
    }
  })

  it('throws without a category and without assets', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: null } as never)
    await expect(getProfoundModelsV2('x', 'last_30_days', 'previous_period')).rejects.toThrow('[profound] no Profound category configured for x')
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'c' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue([])
    await expect(getProfoundModelsV2('x', 'last_30_days', 'previous_period')).rejects.toThrow('[profound] no tracked assets for x')
    expect(profoundPost).not.toHaveBeenCalled()
  })
})

// Gaps found by planting bugs in the source (slice 5 test-gap hunt): each test below fails on one of them.
describe('buildProfoundModels: zeros and priors', () => {
  // console.warn is already silenced by the spy at the top of the first describe.
  const model = (o: ReturnType<typeof buildProfoundModels>, m: string) => o.models.find((x) => x.model === m)!

  it('reads 0, not null, for the client on a model where only a competitor has a row', () => {
    const o = buildProfoundModels({
      ...base,
      vis: [...base.vis.filter((r) => !(r.dims.model === 'Google AI Overviews' && r.dims.asset_name === 'Avenue Z')), vis('Google AI Overviews', 'iPullRank', 0.3, 0.2)],
    })
    const google = model(o, 'Google')
    expect(google.visibility.you).toBe(0)
    expect(google.sov.you).toBe(0)
    expect(google.visibility.competitorAvg).toBeCloseTo(30, 6)
    expect(google.visibility.youPrior).toBeNull()
  })

  it('has no citation prior on a model with no prior visibility row, even when prior citations exist', () => {
    const o = buildProfoundModels({ ...base, citesPrior: [...base.citesPrior, cite('Google AI Overviews', 'avenuez.com', 0.06)] })
    expect(model(o, 'Google').usedAsSource.youPrior).toBeNull()
    expect(model(o, 'ChatGPT').usedAsSource.youPrior).toBeCloseTo(4, 6)
  })
})

describe('getProfoundModelsV2: comparison window', () => {
  type Body = { start_date: string; end_date: string; dimensions: string[]; metrics: string[] }
  beforeEach(() => {
    vi.mocked(profoundPost).mockReset()
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue(assets)
    vi.mocked(profoundPost).mockImplementation((async (_p: string, body: Body) => ({
      info: { query: { dimensions: [...body.dimensions].sort(), metrics: [...body.metrics].sort() } },
      data: [],
    })) as never)
  })
  const windows = (path: string, dims: number) => (vi.mocked(profoundPost).mock.calls as unknown as [string, Body][])
    .filter(([p, b]) => p === path && b.dimensions.length === dims)
    .map(([, b]) => `${b.start_date}..${b.end_date}`)
    .sort()

  it('sends the day after a range ending 7 Dec, for the current and the prior window alike', async () => {
    await getProfoundModelsV2('avenue-z', 'custom:2026-11-08,2026-12-07', 'previous_period')
    const ends = (vi.mocked(profoundPost).mock.calls as unknown as [string, Body][]).map(([, b]) => b.end_date)
    expect(ends.sort()).toEqual(['2026-11-08', '2026-11-08', '2026-12-08', '2026-12-08', '2026-12-08'])
  })

  it('a range with no finished day sends no current-window request (the ranking included)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
    try {
      await getProfoundModelsV2('avenue-z', 'custom:2026-11-30,2026-11-30', 'previous_period')
    } finally {
      vi.useRealTimers()
    }
    expect((vi.mocked(profoundPost).mock.calls as unknown as [string, Body][]).map(([, b]) => `${b.start_date}..${b.end_date}`))
      .toEqual(['2026-11-29..2026-11-30', '2026-11-29..2026-11-30'])
  })

  it.each([
    ['previous_year', '2025-10-01..2025-11-01'],
    ['previous_period', '2026-08-31..2026-10-01'],
  ] as const)('%s: model calls ask for the current and the comparison window; the ranking only the current', async (mode, prior) => {
    await getProfoundModelsV2('avenue-z', 'custom:2026-10-01,2026-10-31', mode)
    const both = ['2026-10-01..2026-11-01', prior].sort()
    expect(windows('/v1/reports/visibility', 2)).toEqual(both)
    expect(windows('/v1/reports/citations', 2)).toEqual(both)
    expect(windows('/v1/reports/visibility', 1)).toEqual(['2026-10-01..2026-11-01'])
  })
})
