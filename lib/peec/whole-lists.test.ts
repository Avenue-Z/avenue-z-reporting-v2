import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Task 2 of the AEO loading-speed work: Peec's date trend and per-prompt lists are read whole. Before, v1 stopped its daily
 * trend at 10,000 rows and its per-prompt rows at 5,000 with no word of it, so a client with many tracked brands lost
 * months of its year-to-date chart and some prompts' visibility and share of voice read too high. Only `fetch` is faked (plus the cache
 * wrapper, the client lookup and the roster), so this runs the real paging loop through the real getPeecOverview and
 * getPeecVisibilityV2.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))
vi.mock('./roster', () => ({ getPeecRoster: vi.fn(async () => [{ id: 'b0', name: 'Brand', isOwn: true, domains: [] }]) }))

import { getPeecOverview } from './client'
import { getPeecTopicsPromptsV2 } from './topics-prompts-v2'
import { promptPerformanceRows } from '@/components/report-sections/peec-ai/v2/topics'
import { getPeecVisibilityV2 } from './visibility-v2'

const RANGE = 'custom:2026-10-31,2026-11-29'
const CURRENT_START = '2026-10-31'
const BRANDS = 47
const DAYS = 344 // Jan 1 to Dec 10 of a 365-day year
/** Every brand has a row on every day, as Peec reports a date trend. */
const trendRow = (i: number) => {
  const day = new Date(Date.UTC(2026, 0, 1 + Math.floor(i / BRANDS))).toISOString().slice(0, 10)
  const b = i % BRANDS
  return { brand: { id: `b${b}`, name: b === 0 ? 'Brand' : `Other ${b}` }, date: day, visibility_count: 1, visibility_total: 2 }
}
const promptRow = (i: number) => ({
  brand: { id: 'b0', name: 'Brand' }, prompt: { id: `p${i}` }, model: { id: 'chatgpt-scraper' }, model_channel: { id: 'openai-0' },
  visibility_count: 1, visibility_total: 2, share_of_voice: 0.2, position: 3, position_sum: 3, position_count: 1,
})

let requests: { path: string; dims: string; start?: string; offset: number; limit?: number }[]
let warn: ReturnType<typeof vi.spyOn>
/** Rows each dimension holds, by index into one list (the same list for either window). */
let lists: { date: number; prompt_id: number }
/** Rows to send for one dimension list instead of the generated ones (keyed by the dimensions joined with commas). */
let sent: Record<string, unknown[]>
/** Like `sent`, but only for requests whose window does not start on the current window's first day (the prior window). */
let sentPrior: Record<string, unknown[]>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  requests = []
  lists = { date: BRANDS * DAYS, prompt_id: 5_001 }
  sent = {}
  sentPrior = {}
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { dimensions?: string[]; offset?: number; limit?: number; start_date?: string } : {}
    const path = url.replace(/^.*\/(reports|queries|prompts|tags)/, '/$1').replace(/\?.*$/, '')
    const dims = body.dimensions?.join() ?? ''
    const offset = body.offset ?? 0
    requests.push({ path, dims, start: body.start_date, offset, limit: body.limit })
    let data: unknown[] = []
    if (path === '/reports/brands' && sentPrior[dims] && body.start_date !== CURRENT_START) data = offset === 0 ? sentPrior[dims] : []
    else if (path === '/reports/brands' && sent[dims]) data = offset === 0 ? sent[dims] : []
    else if (path === '/reports/brands' && (dims === 'date' || dims === 'prompt_id,model_channel_id,model_id') && body.limit) {
      const key = dims === 'date' ? 'date' : 'prompt_id'
      const n = Math.max(0, Math.min(body.limit, lists[key] - offset))
      data = Array.from({ length: n }, (_, i) => (key === 'date' ? trendRow(offset + i) : promptRow(offset + i)))
    }
    if (path === '/prompts') data = Array.from({ length: lists.prompt_id }, (_, i) => ({ id: `p${i}`, messages: [{ content: `prompt ${i}` }] }))
    return new Response(JSON.stringify({ data, totalCount: data.length }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  warn.mockRestore()
})

const pagedRequests = (dims: string) => requests.filter((r) => r.dims === dims && r.limit != null && r.limit >= 10_000)
const overviewWarnings = () => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith('[peec] overview'))

describe('getPeecOverview reads the trend and prompt lists whole', () => {
  it('a 344-day x 47-brand year-to-date trend gives 344 points (it stopped at 10,000 rows, 213 days, before)', async () => {
    const o = await getPeecOverview('c', RANGE)
    expect(o.dailyVisibility).toHaveLength(DAYS)
    expect(overviewWarnings()).toEqual([])
  })

  it('the client\'s prompt on row 5,001 is in trackedPrompts, current and prior', async () => {
    const o = await getPeecOverview('c', RANGE)
    const last = o.trackedPrompts.find((p) => p.id === 'p5000')
    expect(last).toBeDefined()
    expect(last!.positionByModel).toEqual({ ChatGPT: 3 })
    expect(last!.priorPositionByModel).toEqual({ ChatGPT: 3 })
    // 5,001 rows is one page of 10,000 for each window.
    expect(pagedRequests('prompt_id,model_channel_id,model_id').map((r) => r.offset)).toEqual([0, 0])
  })

  it('warns once per list that reaches the 100,000-row ceiling, naming the client; a whole list never warns', async () => {
    lists = { date: 100_000, prompt_id: 100_000 }
    await getPeecOverview('c', RANGE)
    const w = overviewWarnings()
    expect(w).toContain('[peec] overview trend rows hit 100000 for c; figures may be partial')
    expect(w).toContain('[peec] overview YTD trend rows hit 100000 for c; figures may be partial')
    expect(w).toContain('[peec] overview prompt rows hit 100000 for c; figures may be partial')
    expect(w).toContain('[peec] overview prior prompt rows hit 100000 for c; figures may be partial')
    expect(w).toHaveLength(4)
  }, 30_000)

  it('names the legacy no-slug path (env)', async () => {
    lists = { date: 100_000, prompt_id: 0 }
    vi.stubEnv('PEEC_AI_PROJECT_ID', 'or_env')
    await getPeecOverview(undefined, RANGE)
    expect(overviewWarnings()).toContain('[peec] overview trend rows hit 100000 for (env); figures may be partial')
  }, 30_000)
})

describe('getPeecVisibilityV2 reads the same trend whole', () => {
  it('344 days x 47 brands (16,168 rows) is two requests, offsets 0 and 10,000, every day kept', async () => {
    const v = await getPeecVisibilityV2('c', 'last_30_days', 'previous_period')
    expect(pagedRequests('date').map((r) => r.offset)).toEqual([0, 10_000])
    expect(v.trend.find((t) => t.name === 'Brand')?.points).toHaveLength(DAYS)
  })
})

// Peec leaves position_sum, position_count, sentiment_sum, sentiment_count and share_of_voice out of a row with no mention
// (and share_of_voice out when no brand was named at all). The old 5,000-row cut happened to drop nearly all such rows; reading
// the lists whole brings them in, and adding an absent field gives NaN. These rows are built the way Peec sends them.
const PROMPT_DIMS = 'prompt_id,model_channel_id,model_id'
const mentioned = {
  brand: { id: 'b0', name: 'Brand' }, prompt: { id: 'p0' }, model: { id: 'chatgpt-scraper' }, model_channel: { id: 'openai-0' },
  visibility: 0.1, visibility_count: 3, visibility_total: 30, share_of_voice: 0.2, position: 2, position_sum: 6, position_count: 3,
  sentiment: 60, sentiment_sum: 180, sentiment_count: 3,
}
const unmentioned = {
  brand: { id: 'b0', name: 'Brand' }, prompt: { id: 'p0' }, model: { id: 'gemini-scraper' }, model_channel: { id: 'google-1' },
  visibility: 0, visibility_count: 0, visibility_total: 30,
}

describe('rows Peec sends without their measures count as 0', () => {
  for (const order of ['unmentioned first', 'unmentioned last'] as const) {
    it(`v1 prompt: a prompt on two models, one unmentioned (${order}), has position 2, visibility 5, share of voice 10`, async () => {
      lists = { date: 0, prompt_id: 1 }
      // The plain brands report names the client, so its rows are not skipped.
      sent = { '': [mentioned], [PROMPT_DIMS]: order === 'unmentioned first' ? [unmentioned, mentioned] : [mentioned, unmentioned] }
      const o = await getPeecOverview('c', RANGE)
      const p = o.trackedPrompts.find((x) => x.id === 'p0')!
      expect(p.position).toBe(2)
      expect(p.visibility).toBeCloseTo(5)
      expect(p.sov).toBeCloseTo(10)
    })
  }

  it('v1 LLM breakdown: two channels of one model, one unmentioned, give the mentioned channel\'s position', async () => {
    const chatgptA = { ...mentioned, prompt: undefined }
    const chatgptB = { ...unmentioned, model: { id: 'chatgpt-scraper' }, model_channel: { id: 'openai-1' }, prompt: undefined }
    sent = { 'model_channel_id,model_id': [chatgptB, chatgptA] }
    const o = await getPeecOverview('c', RANGE)
    const llm = o.llmBreakdown.find((l) => l.model === 'ChatGPT')!
    expect(llm.position).toBe(2)
  })

  it('v1 prompt: a mentioned row lacking the four position and sentiment fields does not cost its prompt the position from its other models', async () => {
    lists = { date: 0, prompt_id: 1 }
    const { position_sum, position_count, sentiment_sum, sentiment_count, ...lacking } = { ...mentioned, model: { id: 'gemini-scraper' }, model_channel: { id: 'google-1' } }
    void [position_sum, position_count, sentiment_sum, sentiment_count]
    sent = { '': [mentioned], [PROMPT_DIMS]: [mentioned, lacking] }
    const o = await getPeecOverview('c', RANGE)
    expect(o.trackedPrompts.find((x) => x.id === 'p0')!.position).toBe(2)
  })

  it('v1 overview: a window where no brand was named gives share of voice 0 and competitor average 0, not NaN', async () => {
    lists = { date: 0, prompt_id: 0 }
    sent = { '': [{ ...unmentioned, brand: { id: 'b1', name: 'Other 1' }, prompt: undefined }] }
    const o = await getPeecOverview('c', RANGE)
    expect(o.brandRankings[0].sov).toBe(0)
    expect(o.competitorAverages.sov).toBe(0)
  })

  it('v1 overview: a prior window where no brand was named gives a share-of-voice change of 20, not NaN', async () => {
    lists = { date: 0, prompt_id: 0 }
    sent = { '': [{ ...mentioned, prompt: undefined }] }
    sentPrior = { '': [{ ...unmentioned, prompt: undefined }] }
    const o = await getPeecOverview('c', RANGE)
    // The two windows really were asked apart, so the prior reply is the unmentioned row.
    expect(new Set(requests.filter((r) => r.path === '/reports/brands' && r.dims === '').map((r) => r.start)).size).toBe(2)
    const you = o.brandRankings.find((b) => b.isYou)!
    expect(you.hasPrior).toBe(true)
    expect(you.sovDelta).toBeCloseTo(20)
  })

  it('v2 visibility: a window where no brand was named gives share of voice 0, not NaN', async () => {
    sent = { '': [{ ...unmentioned, brand: { id: 'b0', name: 'Brand' }, prompt: undefined }] }
    const v = await getPeecVisibilityV2('c', 'last_30_days', 'previous_period')
    const b = v.brands.find((x) => x.name === 'Brand')!
    expect(b.sov).toBe(0)
    expect(b.sovPrior).toBe(0)
  })

  it('v2 prompt performance: the same two rows give rank 2, not null', async () => {
    lists = { date: 0, prompt_id: 1 }
    sent = { [PROMPT_DIMS]: [unmentioned, mentioned] }
    const t = await getPeecTopicsPromptsV2('c', 'last_30_days', 'previous_period')
    const [r] = promptPerformanceRows(t.prompts, null)
    expect(r.rank).toBe(2)
  })
})
