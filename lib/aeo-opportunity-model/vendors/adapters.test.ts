// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PeecClient, type PeecClientOptions } from '../../aeo-outbound/peec'
import { loadEvidence, readPitchPrompts, type LoadDeps } from '../load'
import { allocateDemand, MODEL_RATES } from '../model'
import { suggestMatches, type SuggestDeps } from '../suggest'
import { batches, readAhrefsVolumes } from './ahrefs'
import type { KeptVolume, VolumeStore } from '../profound-volume-store'
import { readMappedDemand, STORE_BUDGET_MS } from './demand'
import { MARKETS, type MarketCode } from '../markets'
import { listPeecPitches, peecEvidenceClient, ENGINES_BUDGET_MS, readPeecDataWindow, readPeecEnginesWithData, readPeecPitch, readPeecVisibility } from './peec'
import { profoundMonthWindow, profoundSettingsKey, readProfoundVolume } from './profound'
import { EvidenceError } from './request'

const projects = [
  { id: 'pitch', name: 'Example Pitch', country_code: 'US', status: 'PITCH_ENDED' },
  { id: 'active', name: 'Unfinished', country_code: 'US', status: 'PITCH' },
  { id: 'other', name: 'Other Market', country_code: 'DE', status: 'PITCH_ENDED' },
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

type Answer = unknown | ((body: Record<string, unknown>) => Response | Promise<Response>)
const answer = async (a: Answer, body: Record<string, unknown>) => (typeof a === 'function' ? a(body) : Response.json(a))
const ownAnswer = { data: [observation('seen', 1, 2), observation('zero', 0, 3), observation('empty', 0, 0)] }
/** The brand ids a report request filters to (its `having`), or null for none. */
const havingOf = (body: unknown) => (body as { having?: { values: string[] }[] }).having?.[0]?.values ?? null

/**
 * `report` answers the own-brand report (its `having` lists the own brand), `rivals` the competitor report. A function
 * answer gets the request body. Every page after the first is empty.
 */
function peecFixture(report: Answer = ownAnswer, brandList: unknown[] = [brand], rivals: Answer = { data: [] }, clientOpts: Omit<PeecClientOptions, 'fetch'> = {}, channelList: unknown[] = [channel]) {
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (Number(body?.offset ?? url.searchParams.get('offset'))) return Response.json({ data: [] })
    switch (url.pathname.split('/').at(-1)) {
      case 'projects': return Response.json({ data: projects })
      case 'brands':
        if (!body) return Response.json({ data: brandList })
        return answer(havingOf(body)?.includes(brand.id) ? report : rivals, body)
      case 'model-channels': return Response.json({ data: channelList })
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
  return { client: new PeecClient('test-key', { fetch: fetcher, sleep: async () => {}, ...clientOpts }), fetcher }
}

const reportBodies = (fetcher: ReturnType<typeof peecFixture>['fetcher']) => fetcher.mock.calls
  .filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
const REPORT = {
  project_id: 'pitch', start_date: selection.startDate, end_date: selection.endDate, dimensions: ['prompt_id'],
  filters: [
    { field: 'country_code', operator: 'in', values: ['US'] },
    { field: 'model_channel_id', operator: 'in', values: [channel.id] },
  ],
}
const rivalAnswer = { data: [
  observation('seen', 1, 2, rivalA.id), observation('zero', 0, 2, rivalA.id), observation('foreign', 1, 1, rivalA.id),
  observation('seen', 3, 10, rivalB.id), observation('empty', 0, 0, rivalB.id),
  observation('empty', 0, 0, rivalC.id),
] }
const rivals = [brand, rivalA, rivalB, rivalC]
/** The whole own result for ownAnswer, as the 2db9d6f2 load gave it (only competitors added since). */
const OWN_RESULT = {
  source: 'Peec', projectId: 'pitch', brand: { id: brand.id, name: brand.name, domains: brand.domains },
  scope: { country: 'US', startDate: selection.startDate, endDate: selection.endDate, channels: [channel] },
  retrievedAt: '2026-12-08T12:00:00.000Z',
  rows: [
    { promptId: 'seen', text: 'Synthetic prompt', topic: 'Example topic', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 },
    { promptId: 'missing', text: 'Synthetic prompt', topic: 'Example topic', archived: false, visibility: null, visibleChats: null, totalChats: null },
    { promptId: 'empty', text: 'Synthetic prompt', topic: 'Example topic', archived: false, visibility: null, visibleChats: 0, totalChats: 0 },
    { promptId: 'zero', text: 'Synthetic prompt', topic: 'Example topic', archived: true, visibility: 0, visibleChats: 0, totalChats: 3 },
  ],
  observedCount: 2, zeroCount: 1, meanVisibility: 0.25,
}
const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
const manyRows = { data: Array.from({ length: 10_001 }, (_, i) => observation(`p${i}`, 1, 2, rivalA.id)) }

describe('Peec evidence', () => {
  afterEach(() => { vi.useRealTimers() })

  it('selects completed US pitches and distinguishes measured zeros from missing observations', async () => {
    const { client, fetcher } = peecFixture()
    expect(await listPeecPitches(client)).toEqual({ pitches: [{ id: 'pitch', name: 'Example Pitch', market: 'US' }], leftOut: { DE: 1 } })
    const pitch = await readPeecPitch(client, 'pitch')
    const result = await readPeecVisibility(client, pitch, selection)
    expect(result).toMatchObject({ observedCount: 2, zeroCount: 1, meanVisibility: 0.25 })
    expect(result.rows.map((row) => [row.promptId, row.visibility, row.totalChats])).toEqual([
      ['seen', 0.5, 2], ['missing', null, null], ['empty', null, 0], ['zero', 0, 3],
    ])
    expect(result.rows[3]).toMatchObject({ archived: true, topic: 'Example topic' })
    // The own report is the 2db9d6f2 request, own-brand `having` included. The pitch lists no competitor, so no second report.
    const reports = reportBodies(fetcher)
    expect(reports).toHaveLength(2)
    expect(reports[0]).toEqual({ ...REPORT, having: [{ field: 'brand_id', operator: 'in', values: [brand.id] }], limit: 500, offset: 0 })
    expect(reports[1].offset).toBe(3)
    fetcher.mockClear()
    await expect(readPeecVisibility(client, pitch, { ...selection, channelIds: ['unknown'] })).rejects.toMatchObject({ code: 'invalid_scope' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  // Click-through 2026-12-10: A Place for Mom's data is from September, so a window ending yesterday found nothing.
  it('finds the first and last US day the own brand has data, over the last 400 days to today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T15:00:00Z'))
    const day = (date: string, total: number) => ({ brand: { id: brand.id }, date, visibility_total: total })
    const { client, fetcher } = peecFixture({ data: [day('2026-09-29', 12), day('2026-09-17', 808), day('2026-10-02', 0)] })
    const pitch = await readPeecPitch(client, 'pitch')
    expect(await readPeecDataWindow(client, pitch)).toEqual({ startDate: '2026-09-17', endDate: '2026-09-29' })
    expect(reportBodies(fetcher)[0]).toEqual({
      project_id: 'pitch', start_date: '2025-11-06', end_date: '2026-12-10', dimensions: ['date'],
      filters: [{ field: 'country_code', operator: 'in', values: ['US'] }],
      having: [{ field: 'brand_id', operator: 'in', values: [brand.id] }], limit: 500, offset: 0,
    })
  })

  it('reads no window when no day has data, and refuses a row for another brand', async () => {
    const empty = peecFixture({ data: [{ brand: { id: brand.id }, date: '2026-09-17', visibility_total: 0 }] })
    expect(await readPeecDataWindow(empty.client, await readPeecPitch(empty.client, 'pitch'))).toBeNull()
    const other = peecFixture({ data: [{ brand: { id: 'rival-a' }, date: '2026-09-17', visibility_total: 3 }] })
    await expect(readPeecDataWindow(other.client, await readPeecPitch(other.client, 'pitch'))).rejects.toMatchObject({ code: 'invalid_response' })
    const bad = peecFixture({ data: [{ brand: { id: brand.id }, date: 'September', visibility_total: 3 }] })
    await expect(readPeecDataWindow(bad.client, await readPeecPitch(bad.client, 'pitch'))).rejects.toMatchObject({ code: 'invalid_response' })
  })

  describe('engines with answers', () => {
    const engineB = { id: 'engine-b', description: 'Second engine' }
    const window = { startDate: '2026-09-17', endDate: '2026-09-29' }
    const row = (id: string | null, total: number, brandId = brand.id) =>
      ({ brand: { id: brandId }, model_channel: id === null ? null : { id }, visibility_total: total })
    const engines = (report: Answer, opts: Omit<PeecClientOptions, 'fetch'> = {}) =>
      peecFixture(report, [brand], { data: [] }, opts, [channel, engineB])

    it('reads the engines the own brand has answers on, in the pitch order, in one report', async () => {
      const { client, fetcher } = engines({ data: [row('engine-b', 5), row('engine-a', 3), row(null, 4)] })
      const pitch = await readPeecPitch(client, 'pitch')
      expect(await readPeecEnginesWithData(client, pitch, window)).toEqual(['engine-a', 'engine-b'])
      expect(reportBodies(fetcher)[0]).toEqual({        project_id: 'pitch', start_date: '2026-09-17', end_date: '2026-09-29', dimensions: ['model_channel_id'],
        filters: [{ field: 'country_code', operator: 'in', values: ['US'] }],
        having: [{ field: 'brand_id', operator: 'in', values: [brand.id] }], limit: 500, offset: 0,
      })
    })

    it('leaves out engines with no answers and rows with no engine, and returns [] when none has answers', async () => {
      const some = engines({ data: [row('engine-a', 0), row('engine-b', 2)] })
      expect(await readPeecEnginesWithData(some.client, await readPeecPitch(some.client, 'pitch'), window)).toEqual(['engine-b'])
      const none = engines({ data: [row('engine-a', 0), row(null, 4)] })
      expect(await readPeecEnginesWithData(none.client, await readPeecPitch(none.client, 'pitch'), window)).toEqual([])
    })

    it('refuses a row for another brand or an engine the pitch does not have', async () => {
      const other = engines({ data: [row('engine-a', 3, 'rival-a')] })
      await expect(readPeecEnginesWithData(other.client, await readPeecPitch(other.client, 'pitch'), window))
        .rejects.toMatchObject({ code: 'invalid_response' })
      const unknown = engines({ data: [row('engine-z', 3)] })
      await expect(readPeecEnginesWithData(unknown.client, await readPeecPitch(unknown.client, 'pitch'), window))
        .rejects.toMatchObject({ code: 'invalid_response' })
    })

    it('gives up after ENGINES_BUDGET_MS on a client with no deadline', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      vi.setSystemTime(new Date('2026-12-14T12:00:00Z'))
      const { client } = engines(() => new Promise<Response>(() => {}), { now: () => Date.now() })
      const pitch = await readPeecPitch(client, 'pitch')
      const started = Date.now()
      const result = readPeecEnginesWithData(client, pitch, window).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(ENGINES_BUDGET_MS)
      expect(await result).toMatchObject({ code: 'timeout' })
      expect(Date.now() - started).toBeLessThanOrEqual(ENGINES_BUDGET_MS + 50)
    })
  })

  it('own parity: the same own answer gives the identical whole own result, with or without competitors', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(OWN_RESULT.retrievedAt))
    const alone = peecFixture()
    const own = await readPeecVisibility(alone.client, await readPeecPitch(alone.client, 'pitch'), selection)
    expect(own).toEqual({ ...OWN_RESULT, competitors: { status: 'none-tracked' } })
    const mixed = peecFixture(ownAnswer, rivals, rivalAnswer)
    const both = await readPeecVisibility(mixed.client, await readPeecPitch(mixed.client, 'pitch'), selection)
    expect({ ...both, competitors: undefined }).toEqual({ ...OWN_RESULT, competitors: undefined })
  })

  it('a pitch with no competitor brand makes no competitor call and reads none-tracked', async () => {
    const { client, fetcher } = peecFixture()
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    expect(result.competitors).toEqual({ status: 'none-tracked' })
    expect(reportBodies(fetcher).every((body) => havingOf(body)?.join() === brand.id)).toBe(true)
  })

  it('the competitor call is its own report on the same scope, filtered to the listed competitors', async () => {
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const pitch = await readPeecPitch(client, 'pitch')
    expect(pitch.competitorBrandIds).toEqual([rivalA.id, rivalB.id, rivalC.id])
    await readPeecVisibility(client, pitch, selection)
    // The two run at the same time, so their order is not part of the contract.
    const firstPages = reportBodies(fetcher).filter((body) => body.offset === 0)
    expect(firstPages).toHaveLength(2)
    expect(firstPages).toEqual(expect.arrayContaining([
      { ...REPORT, having: [{ field: 'brand_id', operator: 'in', values: [brand.id] }], limit: 500, offset: 0 },
      { ...REPORT, having: [{ field: 'brand_id', operator: 'in', values: [rivalA.id, rivalB.id, rivalC.id] }], limit: 500, offset: 0 },
    ]))
  })

  it('keeps a mean per competitor over the own rows\' prompts, with no names or ids', async () => {
    const { client } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    if (result.competitors.status !== 'observed') throw new Error('observed expected')
    // A: (0.5 + 0) / 2 = 0.25 (foreign is not in the rows). B: 0.3 (empty is null). C: no observed prompt, left out.
    expect(result.competitors.brands.map((row) => row.meanVisibility).sort()).toEqual([0.25, 0.3])
    expect(result.competitors.brands.every((row) => Object.keys(row).join() === 'meanVisibility')).toBe(true)
  })

  it('a competitor call that answers with no rows is observed with no brands', async () => {
    const { client } = peecFixture(ownAnswer, rivals, { data: [] })
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    expect(result.competitors).toEqual({ status: 'observed', brands: [] })
  })

  it.each([
    ['timeout', 'timeout', () => { throw abort() }],
    ['the row cap', 'incomplete', manyRows],
    ['HTTP 500', 'request_failed', () => new Response('down', { status: 500 })],
    ['invalid rows', 'invalid_response', { data: [{ brand: { id: rivalA.id } }] }],
    ['a row for an unlisted brand', 'invalid_response', { data: [observation('seen', 1, 2, 'stranger')] }],
    ['the own brand in the competitor report', 'invalid_response', { data: [observation('seen', 1, 2)] }],
    ['a row for an unknown prompt', 'invalid_response', { data: [observation('unlisted', 1, 2, rivalA.id)] }],
  ] as const)('a competitor call that fails on %s leaves the own load standing, unavailable', async (_, code, rivalReply) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(OWN_RESULT.retrievedAt))
    const { client } = peecFixture(ownAnswer, rivals, rivalReply as Answer)
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    expect(result).toEqual({ ...OWN_RESULT, competitors: { status: 'unavailable', code } })
  })

  it('an own report row for another brand is still invalid_response, and fails the load', async () => {
    const { client } = peecFixture({ data: [observation('seen', 1, 2), observation('seen', 1, 2, rivalA.id)] }, [brand, rivalA])
    const pitch = await readPeecPitch(client, 'pitch')
    await expect(readPeecVisibility(client, pitch, selection)).rejects.toMatchObject({ source: 'Peec', code: 'invalid_response' })
  })

  it('a failure of the own report still fails the load, whatever the competitor call does', async () => {
    const { client } = peecFixture(() => new Response('down', { status: 500 }), rivals, rivalAnswer)
    const pitch = await readPeecPitch(client, 'pitch')
    await expect(readPeecVisibility(client, pitch, selection)).rejects.toMatchObject({ source: 'Peec', code: 'request_failed' })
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

/** Competitor report requests: a POST to /reports/brands whose brand filter is not the own brand. */
const rivalRequests = (fetcher: ReturnType<typeof peecFixture>['fetcher']) => reportBodies(fetcher).filter((body) => !havingOf(body)?.includes(brand.id))
const SETUP_SCOPE = { ...selection, profoundMonth: '2026-10' }

describe('only the evidence load makes the competitor request (Task 4 fix round 1, H16)', () => {
  afterEach(() => { vi.useRealTimers() })

  it('{ competitors: false } makes no competitor request and its result has no competitor field', async () => {
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection, { competitors: false })
    expect(rivalRequests(fetcher)).toEqual([])
    expect(result).not.toHaveProperty('competitors')
    expect(result.rows.map((row) => row.promptId)).toEqual(['seen', 'missing', 'empty', 'zero'])
  })

  it('the prompts path (Edit matches) makes no competitor request', async () => {
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const deps = { peec: () => client, readPeecPitch, readPeecVisibility, now: () => 0 } as Pick<LoadDeps, 'peec' | 'readPeecPitch' | 'readPeecVisibility' | 'now'>
    const result = await readPitchPrompts({ projectId: 'pitch', scope: SETUP_SCOPE }, deps)
    expect(result.ok).toBe(true)
    expect(reportBodies(fetcher).length).toBeGreaterThan(0)
    expect(rivalRequests(fetcher)).toEqual([])
  })

  it('the suggest path makes no competitor request', async () => {
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const deps = {
      peec: () => client, readPeecPitch, readPeecVisibility, now: () => 0, log: () => {},
      readSetup: vi.fn(async () => null), saveSetup: vi.fn(async () => null),
      chat: vi.fn(async () => { throw new Error('no model in this test') }),
    } as unknown as SuggestDeps
    await suggestMatches({ projectId: 'pitch', scope: SETUP_SCOPE, staff: 'staff@avenuez.com', market: 'US' }, deps)
    expect(reportBodies(fetcher).length).toBeGreaterThan(0)
    expect(rivalRequests(fetcher)).toEqual([])
  })

  it('the evidence load still makes it, and reads its answer', async () => {
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalAnswer)
    const deps = {
      readSetup: vi.fn(async () => ({ projectId: 'pitch', scope: SETUP_SCOPE, matches: [], revision: 1, updatedBy: 'staff@avenuez.com', updatedAt: '2026-12-01T00:00:00.000Z' })),
      peec: () => client, readPeecPitch, readPeecVisibility,
      readMappedDemand: vi.fn(async () => ({ profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: [] })),
      now: () => 1_000_000, log: () => {},
    } as unknown as LoadDeps
    const result = await loadEvidence({ projectId: 'pitch', revision: 1, market: 'US' }, deps)
    if (!result.ok) throw new Error(result.error)
    expect(rivalRequests(fetcher).filter((body) => body.offset === 0)).toEqual([
      { ...REPORT, having: [{ field: 'brand_id', operator: 'in', values: [rivalA.id, rivalB.id, rivalC.id] }], limit: 500, offset: 0 },
    ])
    expect(result.evidence.competitors).toEqual({ status: 'observed', count: 2, topMeanVisibility: 0.3 })
  })

  it('a competitor call that reaches the shared deadline of the limited client reads unavailable, and the own rows stand', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(OWN_RESULT.retrievedAt))
    // The clock the client reads. The competitor report answers its first page only after the own reads have settled
    // (a real 30 ms wait), then moves the clock past the limited client's 30 s deadline, so the request for its next
    // page meets the shared deadline itself (PeecDeadlineError before any fetch), not a per-call AbortError.
    let clock = 0
    const rivalReply = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      clock = 31_000
      return Response.json(rivalAnswer)
    }
    const { client, fetcher } = peecFixture(ownAnswer, rivals, rivalReply, { now: () => clock })
    const result = await readPeecVisibility(client, await readPeecPitch(client, 'pitch'), selection)
    expect(result).toEqual({ ...OWN_RESULT, competitors: { status: 'unavailable', code: 'timeout' } })
    // One competitor page was fetched, and the second never went out.
    expect(rivalRequests(fetcher).map((body) => body.offset)).toEqual([0])
  })
})

const monthly = { country_code: 'USA', platform: 'chatgpt.com', matching_type: 'phrase_match', frequency: 'Month', date: '2026-10-01', volume: 0 }
const profoundResponse = (data: unknown[], truncated = false) => Response.json({
  info: { total_rows: data.length, truncated }, data,
})
const lookup = { market: 'US' as const, keyword: 'sample term', month: '2026-10' }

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
    const result = await readAhrefsVolumes(['test zero', 'TEST ZERO', 'test missing'], 'US', { key: 'test-key', fetcher })
    expect(result.rows.map((row) => row.volume)).toEqual([0, null])
    expect(result.usage).toEqual({ units: 50, requests: [{ units: 50, cache: 'no_cache' }] })
    const [called, init] = fetcher.mock.calls[0]
    const url = new URL(String(called))
    expect(url.pathname).toBe('/v3/keywords-explorer/overview')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ country: 'us', select: 'keyword,country,volume', limit: '2' })
    expect(init?.method).toBe('GET')
    fetcher.mockClear()
    await expect(readAhrefsVolumes([], 'US', { fetcher })).resolves.toMatchObject({ usage: null, rows: [] })
    await expect(readAhrefsVolumes(['bad,delimiter'], 'US', { fetcher })).rejects.toMatchObject({ code: 'invalid_scope' })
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
    const result = await readAhrefsVolumes([...terms, 'term 0'], 'US', { key: 'test-key', fetcher })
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
    const result = await readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher })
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
    await expect(readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher: failing })).rejects.toMatchObject({ code: 'rate_limited' })
    expect(failing).toHaveBeenCalledTimes(2)

    const unmetered = echoAhrefs((call): Record<string, string> => (call === 1 ? {} : { 'x-api-units-cost-total-actual': '50' }))
    const result = await readAhrefsVolumes(terms.slice(0, 60), 'US', { key: 'test-key', fetcher: unmetered })
    expect(result.usage).toEqual({ units: null, requests: [{ units: 50, cache: null }, { units: null, cache: null }] })
  })

  it('attaches the requests already sent to the error when a later batch fails', async () => {
    const terms = Array.from({ length: 150 }, (_, i) => `term ${i}`)
    const busy = echoAhrefs()
    busy.mockImplementationOnce(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50', 'x-api-cache': 'no_cache' } })
    }).mockResolvedValueOnce(new Response('busy', { status: 429 }))
    const sent = await readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher: busy }).catch((error: unknown) => error)
    expect(sent).toMatchObject({ code: 'rate_limited', usage: { units: null, requests: [{ units: 50, cache: 'no_cache' }, { units: null, cache: null }] } })

    const wrong = echoAhrefs()
    wrong.mockImplementationOnce(async (input) => {
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50' } })
    }).mockResolvedValueOnce(Response.json({ keywords: [{ keyword: 'term 0', country: 'us', volume: 1 }] }, { headers: { 'x-api-units-cost-total-actual': '50' } }))
    const decoded = await readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher: wrong }).catch((error: unknown) => error)
    expect(decoded).toMatchObject({ code: 'invalid_response', usage: { units: 100, requests: [{ units: 50, cache: null }, { units: 50, cache: null }] } })

    let clock = 0
    const late = echoAhrefs()
    late.mockImplementationOnce(async (input) => {
      clock = 2_000
      const keywords = new URL(String(input)).searchParams.get('keywords')!.split(',')
      return Response.json({ keywords: keywords.map((keyword) => ({ keyword, country: 'us', volume: 1 })) }, { headers: { 'x-api-units-cost-total-actual': '50' } })
    })
    const timedOut = await readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher: late, deadline: 1_000, now: () => clock }).catch((error: unknown) => error)
    expect(timedOut).toMatchObject({ code: 'timeout', usage: { units: 50, requests: [{ units: 50, cache: null }] } })
  })

  it('rejects a keyword echoed back from a different batch', async () => {
    const terms = Array.from({ length: 60 }, (_, i) => `term ${i}`)
    const fetcher = echoAhrefs()
    fetcher.mockResolvedValueOnce(Response.json({ keywords: [{ keyword: 'term 59', country: 'us', volume: 1 }] }))
    await expect(readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('refreshes demand when a pitch has more fallback keywords than one Ahrefs batch holds', async () => {
    const profound = (input: Parameters<typeof readProfoundVolume>[0]) =>
      readProfoundVolume(input, { key: 'test-key', fetcher: async () => profoundResponse([]) })
    const fetcher = echoAhrefs()
    const mappings = Array.from({ length: 75 }, (_, i) => ({ promptId: String(i), profoundTerm: `gap ${i}`, ahrefsKeyword: `proxy ${i}` }))
    const result = await readMappedDemand(mappings, { market: 'US', month: '2026-10' }, {
      profound, ahrefs: (terms, market) => readAhrefsVolumes(terms, market, { key: 'test-key', fetcher }),
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.rows.every((row) => row.ahrefsQueried && typeof row.ahrefsVolume === 'number')).toBe(true)
  })

  it('rejects an unexpected returned keyword or market', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      keywords: [{ keyword: 'different', country: 'ca', volume: 999 }],
    }))
    await expect(readAhrefsVolumes(['expected'], 'US', { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('uses Ahrefs only for approved fallback when Profound has no observation and counts a shared pool once', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(profoundResponse([monthly]))
      .mockResolvedValueOnce(profoundResponse([]))
    const profound = vi.fn((input) => readProfoundVolume(input, { key: 'test-key', fetcher }))
    const ahrefs = vi.fn((terms, market) => readAhrefsVolumes(terms, market, {
      key: 'test-key',
      fetcher: async () => Response.json({ keywords: [{ keyword: 'same proxy', country: 'us', volume: 1100 }] }),
    }))
    const mappings = [
      { promptId: '1', profoundTerm: 'zero', ahrefsKeyword: 'never query' },
      { promptId: '2', profoundTerm: 'missing', ahrefsKeyword: 'same proxy' },
      { promptId: '3', profoundTerm: 'MISSING', ahrefsKeyword: 'same proxy' },
      { promptId: '4', profoundTerm: null, ahrefsKeyword: null },
    ]
    const result = await readMappedDemand(mappings, { market: 'US', month: '2026-10' }, { profound, ahrefs })
    expect(profound).toHaveBeenCalledTimes(2)
    expect(ahrefs).toHaveBeenCalledTimes(1)
    expect(ahrefs).toHaveBeenCalledWith(['same proxy', 'same proxy'], 'US')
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
    const result = await readMappedDemand([{ promptId: '1', profoundTerm: null, ahrefsKeyword: 'protein powder' }], { market: 'US', month: '2026-10' }, { profound, ahrefs })
    expect(profound).toHaveBeenCalledTimes(0)
    expect(result.rows[0]).toMatchObject({ ahrefsVolume: 1000, ahrefsQueried: true })
  })

  it('does not spend Ahrefs units on a failed Profound lookup', async () => {
    const profound = vi.fn<typeof readProfoundVolume>().mockRejectedValue(new EvidenceError('Profound', 'timeout'))
    const ahrefs = vi.fn<typeof readAhrefsVolumes>()
    const mappings = [{ promptId: '1', profoundTerm: 'term', ahrefsKeyword: 'approved' }]
    await expect(readMappedDemand(mappings, { market: 'US', month: '2026-10' }, { profound, ahrefs })).rejects.toMatchObject({ code: 'timeout' })
    expect(ahrefs).not.toHaveBeenCalled()
  })
})

describe('readMappedDemand keeps Profound volumes', () => {
  afterEach(() => { vi.useRealTimers() })

  const MONTH = '2026-10'
  const ORG = '3f1c2a6e-8b4d-4c1e-9f2a-6d5b7c8e9a10'
  const RETRIEVED = '2026-11-02T10:00:00.000Z'
  const answerOf = (keyword: string, volume: number | null) => ({
    source: 'Profound', keyword,
    scope: { month: MONTH, region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match', ...profoundMonthWindow(MONTH), organizationId: ORG },
    retrievedAt: RETRIEVED, volume,
  }) as Awaited<ReturnType<typeof readProfoundVolume>>
  const answering = (volumes: Record<string, number | null>) =>
    vi.fn(async (input: Parameters<typeof readProfoundVolume>[0]) => answerOf(input.keyword, volumes[input.keyword] ?? null))
  const fakeStore = (kept: Record<string, KeptVolume> = {}) => ({
    readKept: vi.fn<VolumeStore['readKept']>(async (keys) => new Map(keys.flatMap((key) => (key in kept ? [[key, kept[key]] as const] : [])))),
    keep: vi.fn<VolumeStore['keep']>(async () => {}),
  })
  const noAhrefs = () => vi.fn(async () => ({ rows: [], usage: null, retrievedAt: null, country: 'us' }))
  const term = (promptId: string, profoundTerm: string, ahrefsKeyword: string | null = null) => ({ promptId, profoundTerm, ahrefsKeyword })
  const deferred = <T>() => {
    let resolve!: (value: T) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
  const keptKeys = (store: ReturnType<typeof fakeStore>) => store.keep.mock.calls.map(([row]) => row.keywordKey)

  it('uses kept answers, asks Profound only for the rest, and keeps each answer with a volume', async () => {
    const store = fakeStore({ a: { volume: 10, fetchedAt: '2026-11-20T00:00:00.000Z' } })
    const profound = answering({ b: 20, c: null })
    const ahrefs = vi.fn(async (terms: readonly string[]) => ({ rows: terms.map((keyword) => ({ keyword, volume: 5 })), usage: null, retrievedAt: null, country: 'us' }) as Awaited<ReturnType<typeof readAhrefsVolumes>>)
    const log = vi.fn()
    const result = await readMappedDemand([term('1', ' A '), term('2', 'b'), term('3', 'c', 'proxy c')], { market: 'US', month: MONTH, organizationId: ORG },
      { profound, ahrefs, store }, { log })
    // Issue #757: kept under the request settings, organization included. Spelled out so a format change is a decision.
    expect(store.readKept).toHaveBeenCalledWith(['a', 'b', 'c'], MONTH, `USA|chatgpt.com|phrase_match|${ORG}`)
    expect(profound.mock.calls.map(([input]) => input.keyword)).toEqual(['b', 'c'])
    expect(store.keep).toHaveBeenCalledTimes(1)
    expect(store.keep).toHaveBeenCalledWith({ keywordKey: 'b', month: MONTH, settingsKey: `USA|chatgpt.com|phrase_match|${ORG}`, volume: 20, fetchedAt: new Date(RETRIEVED) })
    expect(result.profoundStats).toEqual({ kept: 1, asked: 2 })
    expect(result.rows.map((row) => [row.profoundVolume, row.ahrefsQueried, row.ahrefsVolume])).toEqual([[10, false, null], [20, false, null], [null, true, 5]])
    expect(ahrefs).toHaveBeenCalledWith(['proxy c'], 'US')
    expect(result.profound).toContainEqual({ ...answerOf('A', 10), retrievedAt: '2026-11-20T00:00:00.000Z' })
    expect(log).not.toHaveBeenCalled()
  })

  it('treats terms differing only in case and spaces as one key', async () => {
    const store = fakeStore()
    const profound = answering({ 'running shoes': 30 })
    const result = await readMappedDemand([term('1', 'Running Shoes '), term('2', 'running shoes')], { market: 'US', month: MONTH },
      { profound, ahrefs: noAhrefs(), store })
    expect(store.readKept).toHaveBeenCalledWith(['running shoes'], MONTH, 'USA|chatgpt.com|phrase_match|-')
    expect(store.keep.mock.calls[0][0].settingsKey).toBe('USA|chatgpt.com|phrase_match|-')
    expect(profound).toHaveBeenCalledTimes(1)
    expect(keptKeys(store)).toEqual(['running shoes'])
    expect(result.profoundStats).toEqual({ kept: 0, asked: 1 })

    const warm = fakeStore({ 'running shoes': { volume: 30, fetchedAt: RETRIEVED } })
    const again = vi.fn<typeof readProfoundVolume>()
    const reloaded = await readMappedDemand([term('1', 'Running Shoes '), term('2', 'running shoes')], { market: 'US', month: MONTH },
      { profound: again, ahrefs: noAhrefs(), store: warm })
    expect(again).not.toHaveBeenCalled()
    expect(reloaded.rows.map((row) => row.profoundVolume)).toEqual([30, 30])
    expect(reloaded.profoundStats).toEqual({ kept: 1, asked: 0 })
  })

  it('on a 429, every term that answered, in flight or not, is kept before rate_limited is thrown', async () => {
    const store = fakeStore()
    const pending = new Map(['t1', 't2', 't3', 't4'].map((keyword) => [keyword, deferred<ReturnType<typeof answerOf>>()]))
    const profound = vi.fn((input: Parameters<typeof readProfoundVolume>[0]) => pending.get(input.keyword)!.promise)
    const ahrefs = noAhrefs()
    let settled = false
    const read = readMappedDemand(['t1', 't2', 't3', 't4'].map((keyword, i) => term(String(i), keyword, 'proxy')), { market: 'US', month: MONTH },
      { profound, ahrefs, store }).finally(() => { settled = true })
    const outcome = read.catch((error: unknown) => error)
    await flush()
    expect(profound).toHaveBeenCalledTimes(4)
    pending.get('t2')!.reject(new EvidenceError('Profound', 'rate_limited', 429, '30'))
    await flush()
    expect(settled).toBe(false)
    // t1's keep finishes only after the 429, so the rethrow has to wait for it, not just for it to start.
    const slowKeep = deferred<void>()
    store.keep.mockImplementation(async (row) => { if (row.keywordKey === 't1') await slowKeep.promise })
    for (const keyword of ['t1', 't3', 't4']) pending.get(keyword)!.resolve(answerOf(keyword, 7))
    await flush()
    expect(keptKeys(store).sort()).toEqual(['t1', 't3', 't4'])
    expect(settled).toBe(false)
    slowKeep.resolve()
    const error = await outcome
    expect(error).toBeInstanceOf(EvidenceError)
    expect(error).toMatchObject({ code: 'rate_limited', retryAfter: '30', profoundStats: { kept: 0, asked: 4 } })
    expect(ahrefs).not.toHaveBeenCalled()
  })

  it('starts no new term after the first failure', async () => {
    const store = fakeStore()
    const keywords = ['t1', 't2', 't3', 't4', 't5', 't6']
    const pending = new Map(keywords.map((keyword) => [keyword, deferred<ReturnType<typeof answerOf>>()]))
    const profound = vi.fn((input: Parameters<typeof readProfoundVolume>[0]) => pending.get(input.keyword)!.promise)
    const outcome = readMappedDemand(keywords.map((keyword, i) => term(String(i), keyword)), { market: 'US', month: MONTH }, { profound, ahrefs: noAhrefs(), store })
      .catch((error: unknown) => error)
    await flush()
    pending.get('t1')!.reject(new EvidenceError('Profound', 'timeout'))
    await flush()
    for (const keyword of ['t2', 't3', 't4']) pending.get(keyword)!.resolve(answerOf(keyword, 1))
    expect(await outcome).toMatchObject({ code: 'timeout', profoundStats: { kept: 0, asked: 4 } })
    expect(profound.mock.calls.map(([input]) => input.keyword)).toEqual(['t1', 't2', 't3', 't4'])
    expect(keptKeys(store).sort()).toEqual(['t2', 't3', 't4'])
  })

  it('a kept read that fails or passes STORE_BUDGET_MS asks every term', async () => {
    const failing = fakeStore()
    failing.readKept.mockRejectedValue(new Error('relation "aeo_opportunity_profound_volumes" does not exist'))
    const log = vi.fn()
    const profound = answering({ x: 1, y: 2 })
    const result = await readMappedDemand([term('1', 'x'), term('2', 'y')], { market: 'US', month: MONTH }, { profound, ahrefs: noAhrefs(), store: failing }, { log })
    expect(profound).toHaveBeenCalledTimes(2)
    expect(result.profoundStats).toEqual({ kept: 0, asked: 2 })
    expect(log.mock.calls).toEqual([['[aeo-opportunity-model] profound_kept_read_failed month=2026-10']])

    vi.useFakeTimers()
    const hanging = fakeStore()
    hanging.readKept.mockReturnValue(new Promise(() => {}))
    const slowLog = vi.fn()
    const asked = answering({ x: 1, y: 2 })
    let done = false
    const read = readMappedDemand([term('1', 'x'), term('2', 'y')], { market: 'US', month: MONTH }, { profound: asked, ahrefs: noAhrefs(), store: hanging }, { log: slowLog })
      .finally(() => { done = true })
    await vi.advanceTimersByTimeAsync(STORE_BUDGET_MS - 1)
    expect(asked).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    const slow = await read
    expect(done).toBe(true)
    expect(asked).toHaveBeenCalledTimes(2)
    expect(slow.profoundStats).toEqual({ kept: 0, asked: 2 })
    expect(slowLog.mock.calls).toEqual([['[aeo-opportunity-model] profound_kept_read_failed month=2026-10']])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a keep that fails or never settles does not fail the read, and is abandoned at STORE_BUDGET_MS', async () => {
    vi.useFakeTimers()
    const store = fakeStore()
    store.keep.mockImplementation(async (row) => {
      if (row.keywordKey === 'fails') throw new Error('connection refused')
      if (row.keywordKey === 'hangs') await new Promise(() => {})
    })
    const log = vi.fn()
    let done = false
    const read = readMappedDemand([term('1', 'fails'), term('2', 'hangs'), term('3', 'works')], { market: 'US', month: MONTH },
      { profound: answering({ fails: 1, hangs: 2, works: 3 }), ahrefs: noAhrefs(), store }, { log }).finally(() => { done = true })
    await vi.advanceTimersByTimeAsync(STORE_BUDGET_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const result = await read
    expect(result.rows.map((row) => row.profoundVolume)).toEqual([1, 2, 3])
    expect(result.profoundStats).toEqual({ kept: 0, asked: 3 })
    expect(log.mock.calls).toEqual([['[aeo-opportunity-model] profound_keep_failed month=2026-10 count=2']])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('still returns when the table is missing, logging one read failure and one keep failure (review focus 5)', async () => {
    const store = fakeStore()
    const missing = () => new Error('relation "aeo_opportunity_profound_volumes" does not exist')
    store.readKept.mockRejectedValue(missing())
    store.keep.mockRejectedValue(missing())
    const log = vi.fn()
    const result = await readMappedDemand([term('1', 'secret one'), term('2', 'secret two'), term('3', 'secret null', 'proxy')], { market: 'US', month: MONTH },
      { profound: answering({ 'secret one': 1, 'secret two': 2 }), ahrefs: noAhrefs(), store }, { log })
    expect(result.rows.map((row) => row.profoundVolume)).toEqual([1, 2, null])
    expect(result.profoundStats).toEqual({ kept: 0, asked: 3 })
    expect(log.mock.calls).toEqual([
      ['[aeo-opportunity-model] profound_kept_read_failed month=2026-10'],
      ['[aeo-opportunity-model] profound_keep_failed month=2026-10 count=2'],
    ])
    expect(log.mock.calls.flat().join('\n')).not.toMatch(/secret|relation/)
  })

  it('logs a malformed month as invalid, never the raw value', async () => {
    const store = fakeStore()
    store.readKept.mockRejectedValue(new Error('down'))
    const log = vi.fn()
    await readMappedDemand([term('1', 'x')], { market: 'US', month: '2026-10<script>' }, { profound: answering({ x: 1 }), ahrefs: noAhrefs(), store }, { log })
    expect(store.readKept).toHaveBeenCalledWith(['x'], '2026-10<script>', 'USA|chatgpt.com|phrase_match|-')
    expect(log.mock.calls).toEqual([['[aeo-opportunity-model] profound_kept_read_failed month=invalid']])
  })

  it('profoundSettingsKey names every request setting the answer depends on, in a fixed order', () => {
    expect(profoundSettingsKey('US')).toBe('USA|chatgpt.com|phrase_match|-')
    expect(profoundSettingsKey('US', ORG)).toBe(`USA|chatgpt.com|phrase_match|${ORG}`)
    expect(profoundSettingsKey('US', ORG)).not.toBe(profoundSettingsKey('US'))
  })

  it('with no store the read behaves as today', async () => {
    const profound = answering({ x: 4 })
    const log = vi.fn()
    const result = await readMappedDemand([term('1', 'x'), term('2', 'y', 'proxy')], { market: 'US', month: MONTH }, { profound, ahrefs: noAhrefs() }, { log })
    expect(profound).toHaveBeenCalledTimes(2)
    expect(result.rows.map((row) => [row.profoundVolume, row.ahrefsQueried])).toEqual([[4, false], [null, true]])
    expect(result.profoundStats).toEqual({ kept: 0, asked: 2 })
    expect(log).not.toHaveBeenCalled()
  })

  it('does not read the store when there are no Profound terms', async () => {
    const store = fakeStore()
    const result = await readMappedDemand([{ promptId: '1', profoundTerm: null, ahrefsKeyword: 'proxy' }], { market: 'US', month: MONTH },
      { profound: vi.fn<typeof readProfoundVolume>(), ahrefs: noAhrefs(), store })
    expect(store.readKept).not.toHaveBeenCalled()
    expect(result.profoundStats).toEqual({ kept: 0, asked: 0 })
  })

  it('wraps an unexpected Profound failure as request_failed and carries the counts', async () => {
    const profound = vi.fn<typeof readProfoundVolume>().mockRejectedValue(new TypeError('boom'))
    const error = await readMappedDemand([term('1', 'x')], { market: 'US', month: MONTH }, { profound, ahrefs: noAhrefs(), store: fakeStore() })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(EvidenceError)
    expect(error).toMatchObject({ source: 'Profound', code: 'request_failed', profoundStats: { kept: 0, asked: 1 } })
  })

  it('does not count a term skipped at the deadline as asked', async () => {
    const started: string[] = []
    const profound = vi.fn(async (input: Parameters<typeof readProfoundVolume>[0]) => {
      started.push(input.keyword)
      return answerOf(input.keyword, null)
    })
    const now = () => (started.length >= 1 ? 2_000 : 0)
    const mappings = Array.from({ length: 10 }, (_, i) => term(String(i), `term ${i}`))
    const error = await readMappedDemand(mappings, { market: 'US', month: MONTH }, { profound, ahrefs: vi.fn() }, { deadline: 1_000, now })
      .catch((e: unknown) => e)
    expect(error).toMatchObject({ source: 'Profound', code: 'timeout', profoundStats: { kept: 0, asked: started.length } })
  })

  it('an Ahrefs error after the Profound phase keeps its usage and gains the Profound counts', async () => {
    const store = fakeStore({ a: { volume: 0, fetchedAt: RETRIEVED } })
    const failure = new EvidenceError('Ahrefs', 'rate_limited', 429)
    failure.usage = { units: null, requests: [{ units: null, cache: null }] }
    const ahrefs = vi.fn(async () => { throw failure })
    const error = await readMappedDemand([term('1', 'a'), term('2', 'b', 'proxy')], { market: 'US', month: MONTH },
      { profound: answering({}), ahrefs, store }).catch((e: unknown) => e)
    expect(error).toBe(failure)
    expect(error).toMatchObject({ source: 'Ahrefs', code: 'rate_limited', usage: failure.usage, profoundStats: { kept: 1, asked: 1 } })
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
    await expect(readAhrefsVolumes(terms, 'US', { key: 'test-key', fetcher, deadline: 1_000, now }))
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
    await expect(readMappedDemand(mappings, { market: 'US', month: '2026-10' }, { profound, ahrefs: vi.fn() }, { deadline: 1_000, now }))
      .rejects.toMatchObject({ source: 'Profound', code: 'timeout' })
    expect(started.length).toBeLessThanOrEqual(4)
  })

  it('passes the deadline and clock to the Ahrefs reader', async () => {
    const profound = async (input: Parameters<typeof readProfoundVolume>[0]) =>
      readProfoundVolume(input, { key: 'test-key', fetcher: async () => profoundResponse([]) })
    const ahrefs = vi.fn(async () => ({ rows: [], usage: null, retrievedAt: null, country: 'us' }))
    const now = () => 0
    await readMappedDemand([{ promptId: '1', profoundTerm: 'gap', ahrefsKeyword: 'proxy' }], { market: 'US', month: '2026-10' },
      { profound, ahrefs }, { deadline: 1_000, now })
    expect(ahrefs).toHaveBeenCalledWith(['proxy'], 'US', { deadline: 1_000, now })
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

// Spec 2026-12-15 section 4: the pitch's country reaches every vendor. A UK or Canada pitch read with a U.S. filter
// anywhere would look fine and be wrong, so each request is spelled out here.
describe('countries', () => {
  const pitchIn = (country: string | null, promptCountry = country) => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      if (Number(body?.offset ?? url.searchParams.get('offset'))) return Response.json({ data: [] })
      switch (url.pathname.split('/').at(-1)) {
        case 'projects': return Response.json({ data: [{ id: 'pitch', name: 'Example Pitch', country_code: country, status: 'PITCH_ENDED' }] })
        case 'brands': return Response.json({ data: body ? [] : [brand, rivalA] })
        case 'model-channels': return Response.json({ data: [channel] })
        case 'topics': return Response.json({ data: [] })
        case 'prompts': return Response.json({ data: url.searchParams.get('is_archived') === 'true' ? []
          : [prompt('home', { user_location: { country: promptCountry }, topic: null }), prompt('elsewhere', { user_location: { country: 'FR' }, topic: null })] })
        default: throw new Error('Unexpected fixture request')
      }
    })
    return { client: new PeecClient('test-key', { fetch: fetcher, sleep: async () => {} }), fetcher }
  }

  it.each([['GB', 'GB'], ['CA', 'CA'], ['US', 'US'], [null, 'US']] as const)('reads a %s pitch from Peec as %s in every report', async (country, market) => {
    const { client, fetcher } = pitchIn(country, market)
    const pitch = await readPeecPitch(client, 'pitch')
    expect(pitch.market).toBe(market)
    const window = { startDate: selection.startDate, endDate: selection.endDate }
    await readPeecDataWindow(client, pitch)
    await readPeecEnginesWithData(client, pitch, window)
    const result = await readPeecVisibility(client, pitch, selection)
    // The window, the engines, the own report and the competitor report.
    const filters = reportBodies(fetcher).map((body) => (body.filters as { field: string }[]).find((f) => f.field === 'country_code'))
    expect(filters.length).toBeGreaterThanOrEqual(4)
    for (const filter of filters) expect(filter).toEqual({ field: 'country_code', operator: 'in', values: [market] })
    // Only the prompts asked in the pitch's own country.
    expect(result.rows.map((row) => row.promptId)).toEqual(['home'])
    expect(result.scope.country).toBe(market)
  })

  it('counts pitches in a country it does not cover by code, with no name, and says so when one is opened', async () => {
    const { client } = pitchIn('DE')
    const listed = await listPeecPitches(client)
    expect(listed).toEqual({ pitches: [], leftOut: { DE: 1 } })
    expect(JSON.stringify(listed)).not.toContain('Example Pitch')
    await expect(readPeecPitch(client, 'pitch')).rejects.toMatchObject({ source: 'Peec', code: 'unsupported_country' })
    await expect(readPeecPitch(client, 'gone')).rejects.toMatchObject({ source: 'Peec', code: 'invalid_scope' })
  })

  const CODES: [MarketCode, string, string][] = [['US', 'USA', 'us'], ['GB', 'UK', 'gb'], ['CA', 'CAN', 'ca']]

  it.each(CODES)('asks Profound for %s as %s and refuses an answer for another country', async (market, region) => {
    const row = { ...monthly, volume: 7 }
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(profoundResponse([{ ...row, country_code: region }]))
      .mockResolvedValueOnce(profoundResponse([{ ...row, country_code: region === 'USA' ? 'UK' : 'USA' }]))
    const result = await readProfoundVolume({ ...lookup, market }, { key: 'test-key', fetcher })
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).regions).toEqual([region])
    expect(result).toMatchObject({ volume: 7, scope: { region } })
    await expect(readProfoundVolume({ ...lookup, market }, { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it.each(CODES)('asks Ahrefs for %s (%s) as %s and refuses an answer for another country', async (market, _region, country) => {
    const row = { keyword: 'term', volume: 5 }
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ keywords: [{ ...row, country }] }))
      .mockResolvedValueOnce(Response.json({ keywords: [{ ...row, country: country === 'us' ? 'gb' : 'us' }] }))
    const result = await readAhrefsVolumes(['term'], market, { key: 'test-key', fetcher })
    expect(new URL(String(fetcher.mock.calls[0][0])).searchParams.get('country')).toBe(country)
    expect(result.country).toBe(country)
    await expect(readAhrefsVolumes(['term'], market, { key: 'test-key', fetcher })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('never serves a volume kept for one country to another', () => {
    expect(CODES.map(([market]) => profoundSettingsKey(market))).toEqual([
      'USA|chatgpt.com|phrase_match|-', 'UK|chatgpt.com|phrase_match|-', 'CAN|chatgpt.com|phrase_match|-',
    ])
  })

  it('reads kept, fresh and fallback volumes for the one country asked for', async () => {
    const readKept = vi.fn<VolumeStore['readKept']>(async () => new Map([['kept', { volume: 3, fetchedAt: '2026-11-02T10:00:00.000Z' }]]))
    const keep = vi.fn<VolumeStore['keep']>(async () => {})
    const profound = vi.fn(async (input: Parameters<typeof readProfoundVolume>[0]) => readProfoundVolume(input, {
      key: 'test-key',
      fetcher: async () => profoundResponse(input.keyword === 'fresh' ? [{ ...monthly, country_code: MARKETS[input.market].profound, volume: 9 }] : []),
    }))
    const ahrefs = vi.fn(async (terms: readonly string[], market: MarketCode) => readAhrefsVolumes(terms, market, {
      key: 'test-key', fetcher: async () => Response.json({ keywords: [{ keyword: 'proxy', country: MARKETS[market].ahrefs, volume: 4 }] }),
    }))
    const result = await readMappedDemand([
      { promptId: '1', profoundTerm: 'kept', ahrefsKeyword: null },
      { promptId: '2', profoundTerm: 'fresh', ahrefsKeyword: null },
      { promptId: '3', profoundTerm: 'missing', ahrefsKeyword: 'proxy' },
    ], { market: 'GB', month: '2026-10' }, { profound, ahrefs, store: { readKept, keep } })
    expect(readKept).toHaveBeenCalledWith(['kept', 'fresh', 'missing'], '2026-10', 'UK|chatgpt.com|phrase_match|-')
    expect(keep).toHaveBeenCalledWith(expect.objectContaining({ keywordKey: 'fresh', settingsKey: 'UK|chatgpt.com|phrase_match|-' }))
    expect(profound.mock.calls.map(([input]) => input.market)).toEqual(['GB', 'GB'])
    expect(ahrefs).toHaveBeenCalledWith(['proxy'], 'GB')
    expect(result.profound.map((row) => row.scope.region)).toEqual(['UK', 'UK', 'UK'])
    expect(result.rows.map((row) => [row.profoundVolume, row.ahrefsVolume])).toEqual([[3, null], [9, null], [null, 4]])
  })
})
