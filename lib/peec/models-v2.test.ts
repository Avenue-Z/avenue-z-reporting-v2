import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Renaissance' })),
}))
vi.mock('./roster', () => ({ getPeecRoster: vi.fn() }))
vi.mock('./client', async (orig) => ({ ...(await orig<typeof import('./client')>()), peecPost: vi.fn() }))

import { buildPeecModels, getPeecModelsV2 } from './models-v2'
import { peecPost, type ApiBrandRow, type ApiDomainRow } from './client'
import { getPeecRoster } from './roster'
import { parseDateRange } from '@/lib/ga4/client'
import type { AEOModel } from './models'

const CH = 'chatgpt-scraper'
const GE = 'gemini-scraper'
function brow(id: string, name: string, model: string, count: number, total: number, sov: number): ApiBrandRow {
  return {
    brand: { id, name }, model_channel: { id: model }, visibility: total ? count / total : 0, visibility_count: count, visibility_total: total,
    share_of_voice: sov, sentiment: 0, sentiment_sum: 0, sentiment_count: 0, position: 0, position_sum: 0, position_count: 0,
  } as ApiBrandRow
}
function drow(domain: string, model: string, got: number, total: number): ApiDomainRow {
  return { domain, model_channel: { id: model }, retrieved_chat_count: got, total_chat_count: total } as ApiDomainRow
}
const roster = [
  { id: 'r', name: 'Renaissance', isOwn: true, domains: ['renaissancebenefits.com'] },
  { id: 'g', name: 'Guardian', isOwn: false, domains: ['guardianlife.com'] },
  { id: 'u', name: 'Unum', isOwn: false, domains: [] },
]
const brandRows = [
  brow('r', 'Renaissance', CH, 200, 1000, 0.1), brow('g', 'Guardian', CH, 300, 1000, 0.2), brow('u', 'Unum', CH, 100, 1000, 0.3),
  brow('r', 'Renaissance', GE, 50, 500, 0.05), brow('g', 'Guardian', GE, 100, 500, 0.1),
]
const brandRowsPrior = [brow('r', 'Renaissance', CH, 100, 1000, 0.08), brow('g', 'Guardian', CH, 200, 1000, 0.1)]
const domainRows = [
  drow('renaissancebenefits.com', CH, 300, 1000), drow('guardianlife.com', CH, 100, 1000),
  drow('renaissancebenefits.com', GE, 50, 500), drow('guardianlife.com', GE, 25, 500),
]
const domainRowsPrior = [drow('renaissancebenefits.com', CH, 100, 1000)]

describe('buildPeecModels', () => {
  const out = buildPeecModels({ roster, brandRows, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: 'Renaissance' })
  const by = Object.fromEntries(out.models.map((m) => [m.model, m]))
  it('lists the client models in AEO_MODELS order', () => {
    expect(out.models.map((m) => m.model)).toEqual(['ChatGPT', 'Gemini'])
    expect(out.usedAsSourceBasis).toBe('answers')
  })
  it('computes visibility with the competitor mean', () => {
    expect(by.ChatGPT.visibility.you).toBeCloseTo(20)
    expect(by.ChatGPT.visibility.youPrior).toBeCloseTo(10)
    expect(by.ChatGPT.visibility.competitorAvg).toBeCloseTo((30 + 10) / 2)
  })
  it('has a null prior on a model with no prior row', () => {
    expect(by.Gemini.visibility.youPrior).toBeNull()
    expect(by.Gemini.sov.youPrior).toBeNull()
    expect(by.Gemini.usedAsSource.youPrior).toBeNull()
  })
  it('uses the mean of row share of voice times 100', () => {
    expect(by.ChatGPT.sov.you).toBeCloseTo(10)
    expect(by.ChatGPT.sov.competitorAvg).toBeCloseTo(25)
  })
  it('computes Used as a source per model, leaving a brand without domains out of the mean', () => {
    expect(by.ChatGPT.usedAsSource.you).toBeCloseTo(30)
    expect(by.ChatGPT.usedAsSource.youPrior).toBeCloseTo(10)
    expect(by.ChatGPT.usedAsSource.competitorAvg).toBeCloseTo(10)
    expect(by.Gemini.usedAsSource.you).toBeCloseTo(10)
  })
  it('drops a model the client has no answers on, and returns nothing when you is unknown', () => {
    const rows = [...brandRows, brow('r', 'Renaissance', 'claude-scraper', 0, 0, 0), brow('g', 'Guardian', 'claude-scraper', 1, 10, 0.1)]
    expect(buildPeecModels({ roster, brandRows: rows, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: 'Renaissance' }).models.map((m) => m.model)).toEqual(['ChatGPT', 'Gemini'])
    expect(buildPeecModels({ roster, brandRows, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: 'Nobody' }).models).toEqual([])
  })
  it('names the resolved client, and says so when none resolves (review record ○5)', () => {
    expect(out.you).toBe('Renaissance')
    expect(buildPeecModels({ roster, brandRows, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: 'Nobody' }).you).toBeNull()
  })
  it('uses distinct answers for a multi-row brand on that model', () => {
    const multiRoster = [{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]]
    const dr = [drow('renaissancebenefits.com', CH, 300, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000)]
    const o = buildPeecModels({
      roster: multiRoster, brandRows, brandRowsPrior, domainRows: dr, domainRowsPrior: [],
      distinct: new Map([['Renaissance', new Map([['ChatGPT' as const, 400]])]]), yourBrand: 'Renaissance',
    })
    expect(o.models[0].usedAsSource.you).toBeCloseTo(40)
  })
  it('warns once per fetch naming the unmapped models it drops (review record ○4)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    buildPeecModels({
      roster,
      brandRows: [...brandRows, brow('r', 'Renaissance', 'grok-scraper', 5, 50, 0.1)],
      brandRowsPrior: [...brandRowsPrior, brow('r', 'Renaissance', 'grok-scraper', 4, 50, 0.1)],
      domainRows: [...domainRows, drow('renaissancebenefits.com', 'deepseek-scraper', 3, 30)],
      domainRowsPrior,
      yourBrand: 'Renaissance',
    })
    const calls = warn.mock.calls.filter(([m]) => String(m).startsWith('[peec] unmapped'))
    expect(calls).toEqual([['[peec] unmapped models dropped: deepseek-scraper, grok-scraper']])
    warn.mockClear()
    buildPeecModels({ roster, brandRows, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: 'Renaissance' })
    expect(warn.mock.calls.filter(([m]) => String(m).startsWith('[peec] unmapped'))).toEqual([])
    warn.mockRestore()
  })
  it('merges a domain across raw models that share one bucket (AI Overview + AI Mode -> Google)', () => {
    const AO = 'google-ai-overview-scraper'
    const AM = 'google-ai-mode-scraper'
    const br = [brow('r', 'Renaissance', AO, 100, 1000, 0.1), brow('r', 'Renaissance', AM, 100, 1000, 0.1), brow('g', 'Guardian', AO, 50, 1000, 0.2)]
    const dr = [drow('renaissancebenefits.com', AO, 300, 1000), drow('renaissancebenefits.com', AM, 300, 1000), drow('guardianlife.com', AO, 100, 1000)]
    const o = buildPeecModels({ roster, brandRows: br, brandRowsPrior: [], domainRows: dr, domainRowsPrior: [], yourBrand: 'Renaissance' })
    expect(o.models.map((m) => m.model)).toEqual(['Google'])
    // (300 + 300) / (1000 + 1000): 30.0, not 60 (one model's total) and not null (read as a multi-row brand).
    expect(o.models[0].usedAsSource.you).toBeCloseTo(30)
    // Guardian appears on one raw model only; the bucket's answers still count both raw models.
    expect(o.models[0].usedAsSource.competitorAvg).toBeCloseTo(5)
    // SoV is the mean over the bucket's rows, as aggToMetrics (slice 2) takes it.
    expect(o.models[0].sov.you).toBeCloseTo(10)
    expect(o.models[0].visibility.you).toBeCloseTo(10)
  })
})

describe('getPeecModelsV2', () => {
  const post = vi.mocked(peecPost)
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue(roster)
  })
  const chatCalls = () => post.mock.calls.filter(([, b]) => (b as { dimensions?: string[] }).dimensions?.includes('chat_id'))

  it('makes no chat_id call when no brand has several rows on a model', async () => {
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? brandRows : domainRows }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(0)
    expect(res.models.map((m) => m.model)).toEqual(['ChatGPT', 'Gemini'])
    const brandCall = post.mock.calls.find(([p]) => p === '/reports/brands')![1] as { dimensions: string[]; limit: number }
    expect(brandCall.dimensions).toEqual(['model_channel_id', 'model_id'])
  })
  it('makes one chat_id call per window when a brand has several rows on a model', async () => {
    vi.mocked(getPeecRoster).mockResolvedValue([{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]])
    const dr = [drow('renaissancebenefits.com', CH, 300, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000)]
    post.mockImplementation(async (path, body) => {
      if ((body as { dimensions?: string[] }).dimensions?.includes('chat_id')) {
        return { data: [{ domain: 'renaissancebenefits.com', chat: { id: 'c1' }, model_channel: { id: CH } }] } as never
      }
      return { data: path === '/reports/brands' ? brandRows : dr } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(2)
    expect(res.models[0].usedAsSource.you).toBeCloseTo(0.1) // 1 distinct answer / 1000
  })
  it('stops chat_id paging at 5 pages and leaves the multi-row brand null', async () => {
    vi.mocked(getPeecRoster).mockResolvedValue([{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dr = [drow('renaissancebenefits.com', CH, 300, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000)]
    const full = Array.from({ length: 10_000 }, () => ({ domain: 'renaissancebenefits.com', chat: { id: 'c1' }, model_channel: { id: CH } }))
    post.mockImplementation(async (path, body) => {
      if ((body as { dimensions?: string[] }).dimensions?.includes('chat_id')) return { data: full } as never
      return { data: path === '/reports/brands' ? brandRows : dr } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(10)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[peec] chat_id rows hit 50000 for renaissance; distinct answers unavailable'))
    expect(res.models[0].usedAsSource.you).toBeNull()
    warn.mockRestore()
  })
  it('a capped chat_id pull dashes the Used as a source competitor average instead of dropping the brand (Thomas, PR #589)', async () => {
    // Client 30.0, Guardian 10, MetLife on two domains (at least 60): without the distinct count MetLife is null, and the
    // mean over Guardian alone would read 10.0, three times below the client.
    vi.mocked(getPeecRoster).mockResolvedValue([
      roster[0], roster[1], { id: 'm', name: 'MetLife', isOwn: false, domains: ['metlife.com', 'brighthouse.metlife.com'] },
    ])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dr = [
      drow('renaissancebenefits.com', CH, 300, 1000), drow('guardianlife.com', CH, 100, 1000),
      drow('metlife.com', CH, 600, 1000), drow('brighthouse.metlife.com', CH, 100, 1000),
    ]
    const full = new Array(10_000).fill({ domain: 'metlife.com', chat: { id: 'c1' }, model_channel: { id: CH } })
    post.mockImplementation(async (path, body) => {
      if ((body as { dimensions?: string[] }).dimensions?.includes('chat_id')) return { data: full } as never
      return { data: path === '/reports/brands' ? brandRows : dr } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    const chat = res.models.find((m) => m.model === 'ChatGPT')!
    expect(chat.usedAsSource.you).toBeCloseTo(30)
    expect(chat.usedAsSource.competitorAvg).toBeNull()
    // Visibility and share of voice do not use the pull, so their averages stand.
    expect(chat.visibility.competitorAvg).toBeCloseTo((30 + 10) / 2)
    warn.mockRestore()
  }, 20_000)
  it('makes no chat_id call when one domain appears on two raw models of one bucket', async () => {
    const AO = 'google-ai-overview-scraper'
    const AM = 'google-ai-mode-scraper'
    const br = [brow('r', 'Renaissance', AO, 100, 1000, 0.1), brow('r', 'Renaissance', AM, 100, 1000, 0.1)]
    const dr = [drow('renaissancebenefits.com', AO, 300, 1000), drow('renaissancebenefits.com', AM, 300, 1000)]
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? br : dr }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(0)
    expect(res.models[0].model).toBe('Google')
    expect(res.models[0].usedAsSource.you).toBeCloseTo(30)
  })
  it('warns when the model x brand call returns its limit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // One shared row object 2,000 times: the warning reads only the row count, so the test stays cheap under load.
    const row = brow('r', 'Renaissance', CH, 10, 100, 0.01)
    const full = new Array<ApiBrandRow>(2_000).fill(row)
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? full : domainRows }) as never)
    await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(warn).toHaveBeenCalledWith('[peec] model x brand rows hit 2000 for renaissance')
    warn.mockRestore()
  }, 20_000)
  it('does not warn below the model x brand limit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? new Array<ApiBrandRow>(1_999).fill(brandRows[0]) : domainRows }) as never)
    await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('model x brand rows hit'))
    warn.mockRestore()
  }, 20_000)
  it('fails closed without a configured project', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: null } as never)
    await expect(getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')).rejects.toThrow('[peec] no Peec project configured for renaissance')
    expect(post).not.toHaveBeenCalled()
  })
})

// Gaps found by planting bugs in the source (slice 5 test-gap hunt): each test below fails on one of them.
describe('buildPeecModels: per-model rules', () => {
  const byModel = (o: ReturnType<typeof buildPeecModels>) => Object.fromEntries(o.models.map((m) => [m.model, m]))

  it("reads each model's own distinct count for a multi-row brand", () => {
    const multiRoster = [{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]]
    const dr = [
      drow('renaissancebenefits.com', CH, 300, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000),
      drow('renaissancebenefits.com', GE, 60, 500), drow('tenncare.renaissancebenefits.com', GE, 50, 500),
    ]
    const distinct = new Map([['Renaissance', new Map<AEOModel, number>([['ChatGPT', 400], ['Gemini', 100]])]])
    const by = byModel(buildPeecModels({ roster: multiRoster, brandRows, brandRowsPrior, domainRows: dr, domainRowsPrior: [], distinct, yourBrand: 'Renaissance' }))
    expect(by.ChatGPT.usedAsSource.you).toBeCloseTo(40) // 400 / 1000
    expect(by.Gemini.usedAsSource.you).toBeCloseTo(20) // 100 / 500, not ChatGPT's 400
  })

  it('with no configured brand, picks the best-ranked of several own brands', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r2 = [...roster, { id: 'rd', name: 'Renaissance Dental', isOwn: true, domains: [] }]
    const br = [...brandRows, brow('rd', 'Renaissance Dental', CH, 500, 1000, 0.4)]
    const o = buildPeecModels({ roster: r2, brandRows: br, brandRowsPrior, domainRows, domainRowsPrior, yourBrand: '' })
    // Renaissance Dental is 50% visible overall, Renaissance 250 / 1500: Dental is you, and it is on ChatGPT only.
    expect(o.models.map((m) => m.model)).toEqual(['ChatGPT'])
    expect(o.models[0].visibility.you).toBeCloseTo(50)
    warn.mockRestore()
  })

  it('averages Used as a source over every roster competitor, one with no brand row included', () => {
    const r2 = [...roster, { id: 'm', name: 'MetLife', isOwn: false, domains: ['metlife.com'] }]
    const dr = [...domainRows, drow('metlife.com', CH, 500, 1000)]
    const by = byModel(buildPeecModels({ roster: r2, brandRows, brandRowsPrior, domainRows: dr, domainRowsPrior, yourBrand: 'Renaissance' }))
    expect(by.ChatGPT.usedAsSource.competitorAvg).toBeCloseTo((10 + 50) / 2) // Guardian and MetLife; Unum has no domains
    expect(by.ChatGPT.visibility.competitorAvg).toBeCloseTo((30 + 10) / 2) // visibility stays over brands with a brand row
  })

  it('has no Used as a source prior on a model with no prior brand row, even when prior domain rows exist', () => {
    const by = byModel(buildPeecModels({
      roster, brandRows, brandRowsPrior, domainRows,
      domainRowsPrior: [...domainRowsPrior, drow('renaissancebenefits.com', GE, 40, 500)], yourBrand: 'Renaissance',
    }))
    expect(by.Gemini.usedAsSource.youPrior).toBeNull()
    expect(by.ChatGPT.usedAsSource.youPrior).toBeCloseTo(10)
  })
})

describe('getPeecModelsV2: comparison window and client brand', () => {
  const post = vi.mocked(peecPost)
  type Body = { start_date: string; end_date: string; dimensions?: string[] }
  const body = (b: unknown) => b as Body
  const windows = (path: string) => post.mock.calls
    .filter(([p, b]) => p === path && !body(b).dimensions?.includes('chat_id'))
    .map(([, b]) => `${body(b).start_date}..${body(b).end_date}`)
    .sort()
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue(roster)
  })

  it.each([
    ['previous_year', '2025-10-01..2025-10-31'],
    ['previous_period', '2026-08-31..2026-09-30'],
  ] as const)('%s: the prior calls ask for the comparison window, and its rows become the prior', async (mode, priorWindow) => {
    post.mockImplementation(async (path, b) => {
      const prior = body(b).start_date !== '2026-10-01'
      if (path === '/reports/brands') return { data: prior ? brandRowsPrior : brandRows } as never
      return { data: prior ? domainRowsPrior : domainRows } as never
    })
    const res = await getPeecModelsV2('renaissance', 'custom:2026-10-01,2026-10-31', mode)
    const both = ['2026-10-01..2026-10-31', priorWindow].sort()
    expect(windows('/reports/brands')).toEqual(both)
    expect(windows('/reports/domains')).toEqual(both)
    const chat = res.models.find((m) => m.model === 'ChatGPT')!
    expect(chat.visibility.you).toBeCloseTo(20)
    expect(chat.visibility.youPrior).toBeCloseTo(10)
    expect(chat.usedAsSource.youPrior).toBeCloseTo(10)
  })

  it('resolves you from the configured client brand, not the Peec own flag', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Guardian' } as never)
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? brandRows : domainRows }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.models.find((m) => m.model === 'ChatGPT')!.visibility.you).toBeCloseTo(30)
  })
})

describe('getPeecModelsV2: the chat_id call', () => {
  const post = vi.mocked(peecPost)
  type Body = { start_date: string; dimensions?: string[]; limit?: number; offset?: number; filters?: unknown }
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue([{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]])
  })

  it('filters to the multi-row domains and pages by offset', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dr = [drow('renaissancebenefits.com', CH, 300, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000), drow('guardianlife.com', CH, 100, 1000)]
    // A full first page, then a short one: the second request must ask for the next 10,000 rows.
    const page = new Array(10_000).fill({ domain: 'renaissancebenefits.com', chat: { id: 'c1' }, model_channel: { id: CH } })
    post.mockImplementation(async (path, b) => {
      const body = b as Body
      if (body.dimensions?.includes('chat_id')) return { data: body.offset === 0 ? page : [] } as never
      return { data: path === '/reports/brands' ? brandRows : dr } as never
    })
    await getPeecModelsV2('renaissance', 'custom:2026-10-01,2026-10-31', 'previous_period')
    const chat = post.mock.calls.map(([, b]) => b as Body).filter((b) => b.dimensions?.includes('chat_id'))
    for (const b of chat) {
      expect(b.filters).toEqual([{ field: 'domain', operator: 'in', values: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }])
    }
    const current = chat.filter((b) => b.start_date === '2026-10-01')
    expect(current.map((b) => [b.offset, b.limit])).toEqual([[0, 10_000], [10_000, 10_000]])
    warn.mockRestore()
  }, 20_000)
})

describe('getPeecModelsV2: a resolved client with no data this window (Thomas, PR #589, comment 4787157074)', () => {
  const post = vi.mocked(peecPost)
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue(roster)
  })

  it('an empty report keeps the configured roster client: you is Renaissance and there are no gauges', async () => {
    post.mockImplementation(async () => ({ data: [] }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.you).toBe('Renaissance')
    expect(res.models).toEqual([])
  })

  it('a report with competitor rows only keeps the configured roster client', async () => {
    const competitorsOnly = brandRows.filter((r) => r.brand.name !== 'Renaissance')
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? competitorsOnly : [drow('guardianlife.com', CH, 100, 1000)] }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.you).toBe('Renaissance')
    expect(res.models).toEqual([])
  })

  it('a configured name no tracked brand has is still not identified', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Renaisance' } as never)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    post.mockImplementation(async () => ({ data: [] }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.you).toBeNull()
    expect(res.models).toEqual([])
    warn.mockRestore()
  })

  it('a client named only by a report (not in the roster) still resolves, as in section 02', () => {
    const o = buildPeecModels({
      roster: roster.filter((b) => b.name !== 'Renaissance'), brandRows: [], brandRowsPrior, domainRows: [], domainRowsPrior,
      yourBrand: 'Renaissance',
    })
    expect(o.you).toBe('Renaissance')
    expect(o.models).toEqual([])
  })
})

describe('getPeecModelsV2: a capped domains pull (Thomas, PR #589, comment 4787157094)', () => {
  const post = vi.mocked(peecPost)
  type Body = { start_date: string; dimensions?: string[]; offset?: number }
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue(roster)
  })
  // Five full pages of 10,000 domain rows, none of them Guardian's: the pull stops at its cap, so Guardian may sit past it.
  // `withClient` puts the client's own row (300 of 1,000 ChatGPT answers) first on the first page.
  const fivePages = (withClient: boolean) => (offset: number) =>
    Array.from({ length: 10_000 }, (_, i) =>
      withClient && offset === 0 && i === 0 ? drow('renaissancebenefits.com', CH, 300, 1000) : drow(`f${offset + i}.example`, CH, 1, 1000))

  it('a brand the pull never reached is unknown, so the Used as a source competitor average is a dash, not 0.0', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = fivePages(true)
    post.mockImplementation(async (path, b) => {
      if (path === '/reports/brands') return { data: brandRows } as never
      return { data: page((b as Body).offset ?? 0) } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    const chat = res.models.find((m) => m.model === 'ChatGPT')!
    // The client's row was read, but a subdomain row of it may not have been (round 3, below): unknown too.
    expect(chat.usedAsSource.you).toBeNull()
    expect(chat.usedAsSource.competitorAvg).toBeNull()
    // Visibility and share of voice do not read the domains pull, so their averages stand.
    expect(chat.visibility.competitorAvg).toBeCloseTo((30 + 10) / 2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[peec] domains rows hit 50000 for renaissance'))
    warn.mockRestore()
  }, 30_000)

  it('a capped comparison window without the client row gives no prior, not a 0.0 prior', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const priorPage = fivePages(false)
    post.mockImplementation(async (path, b) => {
      const body = b as Body
      const isPrior = body.start_date !== parseDateRange('last_30_days').startDate
      if (path === '/reports/brands') return { data: isPrior ? brandRowsPrior : brandRows } as never
      return { data: isPrior ? priorPage(body.offset ?? 0) : domainRows } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    const chat = res.models.find((m) => m.model === 'ChatGPT')!
    expect(chat.usedAsSource.you).toBeCloseTo(30)
    expect(chat.usedAsSource.youPrior).toBeNull()
    // The current window was read whole, so its average stands (Guardian 10.0; Unum has no domains).
    expect(chat.usedAsSource.competitorAvg).toBeCloseTo(10)
    warn.mockRestore()
  }, 30_000)
})

// Thomas, PR #589 round 3: a brand can be only partly present in a capped domains pull. Its matching rows are every row on
// one of its tracked domains OR A SUBDOMAIN of one, so no rule over the tracked domains can tell a whole brand from a part
// of one: Renaissance itself tracks `tenncare.renaissancebenefits.com`, a subdomain of its other domain. A capped window
// therefore measures no brand's Used as a source, and makes no chat_id call.
describe('buildPeecModels: a brand partly present in a capped domains pull (Thomas, PR #589, round 3)', () => {
  const byModel = (o: ReturnType<typeof buildPeecModels>) => Object.fromEntries(o.models.map((m) => [m.model, m]))
  const twoDomain = [{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]]
  // The whole window: both domains, 500 distinct answers of 1,000 (50%).
  const whole = [drow('renaissancebenefits.com', CH, 400, 1000), drow('tenncare.renaissancebenefits.com', CH, 200, 1000), drow('guardianlife.com', CH, 100, 1000)]
  const wholeDistinct = new Map([['Renaissance', new Map<AEOModel, number>([['ChatGPT', 500]])]])
  // What a capped pull read: one of the two domains (300 of 1,000, 30%); the other may sit past the cut.
  const partial = [drow('renaissancebenefits.com', CH, 300, 1000), drow('guardianlife.com', CH, 100, 1000)]

  it('a capped current window that reached one of two domains gives no value and so no change, not 30% against 50%', () => {
    const by = byModel(buildPeecModels({
      roster: twoDomain, brandRows, brandRowsPrior, domainRows: partial, domainRowsPrior: whole,
      distinctPrior: wholeDistinct, domainsCapped: true, yourBrand: 'Renaissance',
    }))
    expect(by.ChatGPT.usedAsSource.you).toBeNull()
    expect(by.ChatGPT.usedAsSource.youPrior).toBeCloseTo(50)
    expect(by.ChatGPT.usedAsSource.competitorAvg).toBeNull()
  })

  it('a capped comparison window that reached one of two domains gives no prior', () => {
    const by = byModel(buildPeecModels({
      roster: twoDomain, brandRows, brandRowsPrior, domainRows: whole, domainRowsPrior: partial,
      distinct: wholeDistinct, domainsCappedPrior: true, yourBrand: 'Renaissance',
    }))
    expect(by.ChatGPT.usedAsSource.you).toBeCloseTo(50)
    expect(by.ChatGPT.usedAsSource.youPrior).toBeNull()
  })

  it('a brand with one tracked domain is unknown too: a subdomain row of it may sit past the cut', () => {
    // `roster` tracks renaissancebenefits.com alone; tenncare.renaissancebenefits.com rows match it and may be unread.
    const by = byModel(buildPeecModels({
      roster, brandRows, brandRowsPrior, domainRows: partial, domainRowsPrior, domainsCapped: true, yourBrand: 'Renaissance',
    }))
    expect(by.ChatGPT.usedAsSource.you).toBeNull()
    // Read whole, the same rows measure it.
    const whole1 = byModel(buildPeecModels({ roster, brandRows, brandRowsPrior, domainRows: partial, domainRowsPrior, yourBrand: 'Renaissance' }))
    expect(whole1.ChatGPT.usedAsSource.you).toBeCloseTo(30)
  })
})

describe('getPeecModelsV2: the chat_id decision under a capped domains pull (Thomas, PR #589, round 3)', () => {
  const post = vi.mocked(peecPost)
  beforeEach(() => {
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue([{ ...roster[0], domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] }, roster[1], roster[2]])
  })

  it('makes no chat_id call for a capped window, even when every tracked domain was reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Five full pages; the first opens with both client domains, so the rows read alone would call it multi-row.
    const page = (offset: number) => Array.from({ length: 10_000 }, (_, i) =>
      offset === 0 && i === 0 ? drow('renaissancebenefits.com', CH, 300, 1000)
        : offset === 0 && i === 1 ? drow('tenncare.renaissancebenefits.com', CH, 200, 1000)
          : drow(`f${offset + i}.example`, CH, 1, 1000))
    post.mockImplementation(async (path, b) => {
      const body = b as { dimensions?: string[]; offset?: number }
      if (body.dimensions?.includes('chat_id')) return { data: [{ domain: 'renaissancebenefits.com', chat: { id: 'c1' }, model_channel: { id: CH } }] } as never
      if (path === '/reports/brands') return { data: brandRows } as never
      return { data: page(body.offset ?? 0) } as never
    })
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(post.mock.calls.filter(([, b]) => (b as { dimensions?: string[] }).dimensions?.includes('chat_id'))).toHaveLength(0)
    const chat = res.models.find((m) => m.model === 'ChatGPT')!
    expect(chat.usedAsSource.you).toBeNull()
    expect(chat.usedAsSource.youPrior).toBeNull()
    warn.mockRestore()
  }, 30_000)
})

describe('getPeecModelsV2 rows Peec sends without share_of_voice', () => {
  it('two channels of one model, one where no brand was named: the model\'s share of voice and the competitor average are numbers', async () => {
    const post = vi.mocked(peecPost)
    post.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue(roster)
    const noSov = (id: string, name: string) => {
      const { share_of_voice, ...rest } = brow(id, name, 'chatgpt-b', 0, 1000, 0)
      void share_of_voice
      return rest as ApiBrandRow
    }
    const rows = [brow('r', 'Renaissance', CH, 200, 1000, 0.1), noSov('r', 'Renaissance'), brow('g', 'Guardian', CH, 300, 1000, 0.2), noSov('g', 'Guardian')]
    post.mockImplementation(async (path) => ({ data: path === '/reports/brands' ? rows : domainRows }) as never)
    const res = await getPeecModelsV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.models[0].sov.you).toBeCloseTo(5)
    expect(res.models[0].sov.competitorAvg).toBeCloseTo(10)
  })
})
