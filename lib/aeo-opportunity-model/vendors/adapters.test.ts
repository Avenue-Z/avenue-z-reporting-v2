// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { PeecClient } from '../../aeo-outbound/peec'
import { allocateDemand, MODEL_RATES } from '../model'
import { batches, readAhrefsVolumes } from './ahrefs'
import { readMappedDemand } from './demand'
import { listPeecPitches, peecEvidenceClient, readPeecPitch, readPeecVisibility } from './peec'
import { profoundMonthWindow, readProfoundVolume } from './profound'
import { EvidenceError } from './request'

const projects = [
  { id: 'pitch', name: 'Example Pitch', country_code: 'US', status: 'PITCH_ENDED' },
  { id: 'active', name: 'Unfinished', country_code: 'US', status: 'PITCH' },
  { id: 'other', name: 'Other Market', country_code: 'CA', status: 'PITCH_ENDED' },
]
const brand = { id: 'owned', name: 'Example', is_own: true, domains: ['example.test'] }
const channel = { id: 'engine-a', description: 'Example engine' }
const selection = { startDate: '2026-11-24', endDate: '2026-11-24', channelIds: [channel.id] }
const prompt = (id: string, extra = {}) => ({
  id, messages: [{ content: 'Synthetic prompt' }], topic: { id: 'topic-a' },
  user_location: { country: 'US' }, is_archived: false, ...extra,
})
const rivalA = { id: 'rival-a', name: 'Rival A', is_own: false, domains: [] }
const rivalB = { id: 'rival-b', name: 'Rival B', is_own: false, domains: [] }
const rivalC = { id: 'rival-c', name: 'Rival C', is_own: false, domains: [] }
const observation = (id: string, seen: number, total: number, brandId = brand.id) => ({
  brand: { id: brandId }, prompt: { id }, visibility: total ? seen / total : null,
  visibility_count: seen, visibility_total: total,
})

function peecFixture(report: unknown = { data: [observation('seen', 1, 2), observation('zero', 0, 3), observation('empty', 0, 0)] }, brandList: unknown[] = [brand]) {
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (Number(body?.offset ?? url.searchParams.get('offset'))) return Response.json({ data: [] })
    switch (url.pathname.split('/').at(-1)) {
      case 'projects': return Response.json({ data: projects })
      case 'brands': return Response.json(body ? report : { data: brandList })
      case 'model-channels': return Response.json({ data: [channel] })
      case 'topics': return Response.json({ data: [{ id: 'topic-a', name: 'Example topic' }] })
      case 'prompts': return Response.json({
        data: url.searchParams.get('is_archived') === 'true'
          ? [prompt('zero', { is_archived: true })]
          : [prompt('seen'), prompt('missing'), prompt('empty'), prompt('future', { created_at: '2026-11-25' }),
              prompt('foreign', { user_location: { country: 'CA' } })],
      })
      default: throw new Error('Unexpected fixture request')
    }
  })
  return { client: new PeecClient('test-key', { fetch: fetcher }), fetcher }
}

describe('Peec evidence', () => {
  it('selects completed US pitches and distinguishes measured zeros from missing observations', async () => {
    const { client, fetcher } = peecFixture()
    expect(await listPeecPitches(client)).toEqual([{ id: 'pitch', name: 'Example Pitch', country: 'US' }])
    const pitch = await readPeecPitch(client, 'pitch')
    const result = await readPeecVisibility(client, pitch, selection)
    expect(result).toMatchObject({ observedCount: 2, zeroCount: 1, meanVisibility: 0.25 })
    expect(result.rows.map((row) => [row.promptId, row.visibility, row.totalChats])).toEqual([
      ['seen', 0.5, 2], ['missing', null, null], ['empty', null, 0], ['zero', 0, 3],
    ])
    expect(result.rows[3]).toMatchObject({ archived: true, topic: 'Example topic' })
    const reports = fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(reports).toHaveLength(2)
    expect(JSON.parse(String(reports[0][1]?.body))).toMatchObject({
      project_id: 'pitch', start_date: selection.startDate, end_date: selection.endDate, dimensions: ['prompt_id'],
      filters: [
        { field: 'country_code', operator: 'in', values: ['US'] },
        { field: 'model_channel_id', operator: 'in', values: [channel.id] },
      ],
    })
    expect(JSON.parse(String(reports[0][1]?.body))).not.toHaveProperty('having')
    expect(JSON.parse(String(reports[1][1]?.body)).offset).toBe(3)
    fetcher.mockClear()
    await expect(readPeecVisibility(client, pitch, { ...selection, channelIds: ['unknown'] })).rejects.toMatchObject({ code: 'invalid_scope' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('returns own rows unchanged and a mean per competitor, with no names or ids', async () => {
    const mixed = { data: [
      observation('seen', 1, 2), observation('zero', 0, 3), observation('empty', 0, 0),
      observation('seen', 1, 2, rivalA.id), observation('zero', 0, 2, rivalA.id), observation('foreign', 1, 1, rivalA.id),
      observation('seen', 3, 10, rivalB.id), observation('empty', 0, 0, rivalB.id),
      observation('empty', 0, 0, rivalC.id),
    ] }
    const { client } = peecFixture(mixed, [brand, rivalA, rivalB, rivalC])
    const pitch = await readPeecPitch(client, 'pitch')
    expect(pitch.competitorBrandIds).toEqual([rivalA.id, rivalB.id, rivalC.id])
    const result = await readPeecVisibility(client, pitch, selection)
    expect(result).toMatchObject({ observedCount: 2, zeroCount: 1, meanVisibility: 0.25 })
    expect(result.rows.map((row) => [row.promptId, row.visibility])).toEqual([['seen', 0.5], ['missing', null], ['empty', null], ['zero', 0]])
    // A: (0.5 + 0) / 2 = 0.25 (foreign is not in the rows). B: 0.3 (empty is null). C: no observed prompt, left out.
    expect(result.competitors.map((row) => row.meanVisibility).sort()).toEqual([0.25, 0.3])
    expect(result.competitors.every((row) => Object.keys(row).join() === 'meanVisibility')).toBe(true)
  })

  it('gives no competitors when the pitch tracks only the own brand', async () => {
    const { client } = peecFixture()
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    expect(result.competitors).toEqual([])
  })

  it('an observation for a brand not in /brands is invalid_response', async () => {
    const { client } = peecFixture({ data: [observation('seen', 1, 2), observation('seen', 1, 2, 'stranger')] }, [brand, rivalA])
    const pitch = await readPeecPitch(client, 'pitch')
    await expect(readPeecVisibility(client, pitch, selection)).rejects.toMatchObject({ source: 'Peec', code: 'invalid_response' })
  })

  it('a competitor observation for an unknown prompt is invalid_response', async () => {
    const { client } = peecFixture({ data: [observation('seen', 1, 2), observation('unlisted', 1, 2, rivalA.id)] }, [brand, rivalA])
    const pitch = await readPeecPitch(client, 'pitch')
    await expect(readPeecVisibility(client, pitch, selection)).rejects.toMatchObject({ source: 'Peec', code: 'invalid_response' })
  })

  it.each([
    { error: 'Unexpected success payload' },
    { data: [observation('seen', 1, 2), observation('seen', 1, 2)] },
    { data: [observation('unlisted', 1, 2)] },
    { data: [observation('seen', 2, 1)] },
  ])('rejects invalid or inconsistent report payloads', async (payload) => {
    const { client } = peecFixture(payload)
    const pitch = await readPeecPitch(client, 'pitch')
    await expect(readPeecVisibility(client, pitch, selection)).rejects.toMatchObject({
      source: 'Peec', code: 'invalid_response',
    })
  })
})

const monthly = { country_code: 'USA', platform: 'chatgpt.com', matching_type: 'phrase_match', frequency: 'Month', date: '2026-10-01', volume: 0 }
const profoundResponse = (data: unknown[], truncated = false) => Response.json({
  info: { total_rows: data.length, truncated }, data,
})
const lookup = { keyword: 'sample term', month: '2026-10' }

describe('Profound evidence', () => {
  it('includes the overlapping week and reads just the requested complete-month row', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(profoundResponse([
      { ...monthly, frequency: 'Week - Monday Start', date: '2026-09-28', volume: 12 },
      { ...monthly, date: '2026-09-01', volume: 10 },
      monthly,
    ]))
    expect(profoundMonthWindow('2026-11', new Date('2026-12-01T00:00:00Z'))).toEqual({
      startDate: '2026-10-26', endDate: '2026-11-30',
    })
    expect(() => profoundMonthWindow('2026-12', new Date('2026-12-01T00:00:00Z'))).toThrow(EvidenceError)
    const result = await readProfoundVolume(lookup, { key: 'test-key', fetcher })
    expect(result.volume).toBe(0)
    const [url, init] = fetcher.mock.calls[0]
    expect(String(url)).toBe('https://api.tryprofound.com/v2/prompt-volumes/volume/on-the-fly')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' })
    expect(JSON.parse(String(init?.body))).toEqual({
      keyword: lookup.keyword, matching_type: 'phrase_match', regions: ['USA'], platforms: ['chatgpt.com'],
      start_date: '2026-09-28', end_date: '2026-10-31',
    })
  })

  it('separates absent observations, truncation, and an unexpected scope', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(profoundResponse([]))
      .mockResolvedValueOnce(profoundResponse([monthly], true))
      .mockResolvedValueOnce(profoundResponse([{ ...monthly, platform: 'gemini.google.com' }]))
      .mockResolvedValueOnce(profoundResponse([monthly, monthly]))
    const opts = { key: 'test-key', fetcher }
    expect((await readProfoundVolume(lookup, opts)).volume).toBeNull()
    await expect(readProfoundVolume(lookup, opts)).rejects.toMatchObject({ code: 'incomplete' })
    await expect(readProfoundVolume(lookup, opts)).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(readProfoundVolume(lookup, opts)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('reports rate limits without consuming another request or echoing the body', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('response contents', {
      status: 429, headers: { 'retry-after': '12' },
    }))
    await expect(readProfoundVolume(lookup, { key: 'test-key', fetcher })).rejects.toMatchObject({
      source: 'Profound', code: 'rate_limited', status: 429, retryAfter: '12',
      message: 'Profound evidence: rate_limited (HTTP 429)',
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

describe('Ahrefs evidence and demand fallback', () => {
  it('deduplicates a US batch and retains zero, missing volume, and actual units', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      keywords: [{ keyword: 'test zero', country: 'us', volume: 0 }],
    }, { headers: { 'x-api-units-cost-total-actual': '50', 'x-api-cache': 'no_cache' } }))
    const result = await readAhrefsVolumes(['test zero', 'TEST ZERO', 'test missing'], { key: 'test-key', fetcher })
    expect(result.rows.map((row) => row.volume)).toEqual([0, null])
    expect(result.usage).toEqual({ units: 50, requests: [{ units: 50, cache: 'no_cache' }] })
    const [called, init] = fetcher.mock.calls[0]
    const url = new URL(String(called))
    expect(url.pathname).toBe('/v3/keywords-explorer/overview')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ country: 'us', select: 'keyword,country,volume', limit: '2' })
    expect(init?.method).toBe('GET')
    fetcher.mockClear()
    await expect(readAhrefsVolumes([], { fetcher })).resolves.toMatchObject({ usage: null, rows: [] })
    await expect(readAhrefsVolumes(['bad,delimiter'], { fetcher })).rejects.toMatchObject({ code: 'invalid_scope' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  // Answers each request with a volume for every keyword it asked for, so batching is the only thing under test.
  const echoAhrefs = (headers: (call: number) => Record<string, string> = () => ({ 'x-api-units-cost-total-actual': '50', 'x-api-cache': 'no_cache' })) => {
    let call = 0
    return vi.fn<typeof fetch>(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword, i) => ({ keyword, country: 'us', volume: i })) }, { headers: headers(call++) })
    })
  }
  const requested = (fetcher: ReturnType<typeof echoAhrefs>) => fetcher.mock.calls.map(([input]) => new URL(String(input)))

  it('splits more than 50 distinct keywords into batches and merges them in order', async () => {
    const terms = Array.from({ length: 120 }, (_, i) => `term ${i}`)
    const fetcher = echoAhrefs()
    const result = await readAhrefsVolumes([...terms, 'term 0'], { key: 'test-key', fetcher })
    const urls = requested(fetcher)
    expect(urls.map((url) => url.searchParams.get('keywords')!.split(',').length)).toEqual([50, 50, 20])
    expect(urls.map((url) => url.searchParams.get('limit'))).toEqual(['50', '50', '20'])
    expect(result.rows.map((row) => row.keyword)).toEqual(terms)
    expect(result.rows.every((row) => typeof row.volume === 'number')).toBe(true)
    expect(result.usage).toEqual({ units: 150, requests: Array(3).fill({ units: 50, cache: 'no_cache' }) })
  })

  it('keeps every request URL within 6,000 characters when keywords are long', async () => {
    const terms = Array.from({ length: 40 }, (_, i) => `${String(i).padStart(2, '0')} ${'é'.repeat(197)}`)
    const fetcher = echoAhrefs()
    const result = await readAhrefsVolumes(terms, { key: 'test-key', fetcher })
    const urls = requested(fetcher)
    expect(urls.length).toBeGreaterThan(1)
    expect(urls.every((url) => url.href.length <= 6_000)).toBe(true)
    expect(urls.flatMap((url) => url.searchParams.get('keywords')!.split(','))).toEqual(terms)
    expect(result.rows.map((row) => row.keyword)).toEqual(terms)
  })

  it('stops at the first failed batch and reports unknown total units', async () => {
    const terms = Array.from({ length: 150 }, (_, i) => `term ${i}`)
    const failing = echoAhrefs()
    failing.mockResolvedValueOnce(Response.json({ keywords: [] })).mockResolvedValueOnce(new Response('busy', { status: 429 }))
    await expect(readAhrefsVolumes(terms, { key: 'test-key', fetcher: failing })).rejects.toMatchObject({ code: 'rate_limited' })
    expect(failing).toHaveBeenCalledTimes(2)

    const unmetered = echoAhrefs((call): Record<string, string> => (call === 1 ? {} : { 'x-api-units-cost-total-actual': '50' }))
    const result = await readAhrefsVolumes(terms.slice(0, 60), { key: 'test-key', fetcher: unmetered })
    expect(result.usage).toEqual({ units: null, requests: [{ units: 50, cache: null }, { units: null, cache: null }] })
  })

  it('attaches the requests already sent to the error when a later batch fails', async () => {
    const terms = Array.from({ length: 150 }, (_, i) => `term ${i}`)
    const busy = echoAhrefs()
    busy.mockImplementationOnce(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50', 'x-api-cache': 'no_cache' } })
    }).mockResolvedValueOnce(new Response('busy', { status: 429 }))
    const sent = await readAhrefsVolumes(terms, { key: 'test-key', fetcher: busy }).catch((error: unknown) => error)
    expect(sent).toMatchObject({ code: 'rate_limited', usage: { units: null, requests: [{ units: 50, cache: 'no_cache' }, { units: null, cache: null }] } })

    const wrong = echoAhrefs()
    wrong.mockImplementationOnce(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50' } })
    }).mockResolvedValueOnce(Response.json({ keywords: [{ keyword: 'term 0', country: 'us', volume: 1 }] }, { headers: { 'x-api-units-cost-total-actual': '50' } }))
    const decoded = await readAhrefsVolumes(terms, { key: 'test-key', fetcher: wrong }).catch((error: unknown) => error)
    expect(decoded).toMatchObject({ code: 'invalid_response', usage: { units: 100, requests: [{ units: 50, cache: null }, { units: 50, cache: null }] } })

    let clock = 0
    const late = echoAhrefs()
    late.mockImplementationOnce(async (input) => {
      clock = 2_000
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50' } })
    })
    const timedOut = await readAhrefsVolumes(terms, { key: 'test-key', fetcher: late, deadline: 1_000, now: () => clock }).catch((error: unknown) => error)
    expect(timedOut).toMatchObject({ code: 'timeout', usage: { units: 50, requests: [{ units: 50, cache: null }] } })
  })

  it('rejects a keyword echoed back from a different batch', async () => {
    const terms = Array.from({ length: 60 }, (_, i) => `term ${i}`)
    const fetcher = echoAhrefs()
    fetcher.mockResolvedValueOnce(Response.json({ keywords: [{ keyword: 'term 59', country: 'us', volume: 1 }] }))
    await expect(readAhrefsVolumes(terms, { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('refreshes demand when a pitch has more fallback keywords than one Ahrefs batch holds', async () => {
    const profound = (input: Parameters<typeof readProfoundVolume>[0]) =>
      readProfoundVolume(input, { key: 'test-key', fetcher: async () => profoundResponse([]) })
    const fetcher = echoAhrefs()
    const mappings = Array.from({ length: 75 }, (_, i) => ({ promptId: String(i), profoundTerm: `gap ${i}`, ahrefsKeyword: `proxy ${i}` }))
    const result = await readMappedDemand(mappings, { month: '2026-10' }, {
      profound, ahrefs: (terms) => readAhrefsVolumes(terms, { key: 'test-key', fetcher }),
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.rows.every((row) => row.ahrefsQueried && typeof row.ahrefsVolume === 'number')).toBe(true)
  })

  it('rejects an unexpected returned keyword or market', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      keywords: [{ keyword: 'different', country: 'ca', volume: 999 }],
    }))
    await expect(readAhrefsVolumes(['expected'], { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('uses Ahrefs only for approved fallback when Profound has no observation and counts a shared pool once', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(profoundResponse([monthly]))
      .mockResolvedValueOnce(profoundResponse([]))
    const profound = vi.fn((input) => readProfoundVolume(input, { key: 'test-key', fetcher }))
    const ahrefs = vi.fn((terms) => readAhrefsVolumes(terms, {
      key: 'test-key',
      fetcher: async () => Response.json({ keywords: [{ keyword: 'same proxy', country: 'us', volume: 1100 }] }),
    }))
    const mappings = [
      { promptId: '1', profoundTerm: 'zero', ahrefsKeyword: 'never query' },
      { promptId: '2', profoundTerm: 'missing', ahrefsKeyword: 'same proxy' },
      { promptId: '3', profoundTerm: 'MISSING', ahrefsKeyword: 'same proxy' },
      { promptId: '4', profoundTerm: null, ahrefsKeyword: null },
    ]
    const result = await readMappedDemand(mappings, { month: '2026-10' }, { profound, ahrefs })
    expect(profound).toHaveBeenCalledTimes(2)
    expect(ahrefs).toHaveBeenCalledTimes(1)
    expect(ahrefs).toHaveBeenCalledWith(['same proxy', 'same proxy'])
    expect(result.rows.map((row) => [row.profoundVolume, row.ahrefsQueried])).toEqual([
      [0, false], [null, true], [null, true], [null, false],
    ])
    const demand = allocateDemand(result.rows.map((row) => ({
      label: row.promptId, promptCount: 1,
      profound: { keyword: row.profoundTerm ?? '', volume: row.profoundVolume },
      ahrefs: { keyword: row.ahrefsKeyword ?? '', volume: row.ahrefsVolume },
    })), MODEL_RATES)
    expect(demand.monthlyDemand).toBe(220)
    expect(demand.rows.map((row) => row.demandPerPrompt)).toEqual([0, 110, 110, null])
  })

  it('readMappedDemand looks up Ahrefs for a row with no Profound term', async () => {
    const profound = vi.fn<typeof readProfoundVolume>()
    const ahrefs = vi.fn<typeof readAhrefsVolumes>().mockResolvedValue({ rows: [{ keyword: 'protein powder', volume: 1000 }] } as Awaited<ReturnType<typeof readAhrefsVolumes>>)
    const result = await readMappedDemand([{ promptId: '1', profoundTerm: null, ahrefsKeyword: 'protein powder' }], { month: '2026-10' }, { profound, ahrefs })
    expect(profound).toHaveBeenCalledTimes(0)
    expect(result.rows[0]).toMatchObject({ ahrefsVolume: 1000, ahrefsQueried: true })
  })

  it('does not spend Ahrefs units on a failed Profound lookup', async () => {
    const profound = vi.fn<typeof readProfoundVolume>().mockRejectedValue(new EvidenceError('Profound', 'timeout'))
    const ahrefs = vi.fn<typeof readAhrefsVolumes>()
    const mappings = [{ promptId: '1', profoundTerm: 'term', ahrefsKeyword: 'approved' }]
    await expect(readMappedDemand(mappings, { month: '2026-10' }, { profound, ahrefs })).rejects.toMatchObject({ code: 'timeout' })
    expect(ahrefs).not.toHaveBeenCalled()
  })
})

describe('Deadline and configuration hooks', () => {
  it('stops before the next Ahrefs batch once the deadline passes', async () => {
    const terms = Array.from({ length: 120 }, (_, i) => `term ${i}`)
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) })
    })
    const now = () => (fetcher.mock.calls.length >= 1 ? 2_000 : 0)
    await expect(readAhrefsVolumes(terms, { key: 'test-key', fetcher, deadline: 1_000, now }))
      .rejects.toMatchObject({ source: 'Ahrefs', code: 'timeout' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('stops before the next Profound lookup once the deadline passes', async () => {
    const started: string[] = []
    const profound = vi.fn(async (input: Parameters<typeof readProfoundVolume>[0]) => {
      started.push(input.keyword)
      return readProfoundVolume(input, { key: 'test-key', fetcher: async () => profoundResponse([]) })
    })
    const mappings = Array.from({ length: 10 }, (_, i) => ({ promptId: String(i), profoundTerm: `term ${i}`, ahrefsKeyword: null }))
    const now = () => (started.length >= 1 ? 2_000 : 0)
    await expect(readMappedDemand(mappings, { month: '2026-10' }, { profound, ahrefs: vi.fn() }, { deadline: 1_000, now }))
      .rejects.toMatchObject({ source: 'Profound', code: 'timeout' })
    expect(started.length).toBeLessThanOrEqual(4)
  })

  it('passes the deadline and clock to the Ahrefs reader', async () => {
    const profound = async (input: Parameters<typeof readProfoundVolume>[0]) =>
      readProfoundVolume(input, { key: 'test-key', fetcher: async () => profoundResponse([]) })
    const ahrefs = vi.fn(async () => ({ rows: [], usage: null, retrievedAt: null, country: 'us' }))
    const now = () => 0
    await readMappedDemand([{ promptId: '1', profoundTerm: 'gap', ahrefsKeyword: 'proxy' }], { month: '2026-10' },
      { profound, ahrefs }, { deadline: 1_000, now })
    expect(ahrefs).toHaveBeenCalledWith(['proxy'], { deadline: 1_000, now })
  })

  it('reports a missing Peec token as configuration', () => {
    const saved = process.env.PEEC_AI_CUSTOMER_TOKEN
    delete process.env.PEEC_AI_CUSTOMER_TOKEN
    try {
      expect(() => peecEvidenceClient({})).toThrow(EvidenceError)
      expect(() => peecEvidenceClient({})).toThrow(expect.objectContaining({ source: 'Peec', code: 'configuration' }))
    } finally {
      if (saved !== undefined) process.env.PEEC_AI_CUSTOMER_TOKEN = saved
    }
  })

  it('exports the batching the reader uses', () => {
    const long = '語'.repeat(200)
    expect(batches([long, long, long])).toHaveLength(1)
    expect(batches(Array<string>(9).fill(long))).toHaveLength(3)
  })
})
