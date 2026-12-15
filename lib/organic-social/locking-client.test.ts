import { beforeEach, describe, expect, test, vi } from 'vitest'
import { completeContent, completeReportsData, lockKey, lockingClient, withLockedBaseline, type DashReader } from './locking-client'
import { lockedFrom, priorParams, requestKey } from './lock-day'
import { youtubeMonthGateParams, youtubeMonthProofParams } from './youtube/gate'
import { CONTRACT_VERSION, RAW } from './youtube/contract'
import { ytdConfig, ytdLockedMonths } from './ytd'
import { buildPlatformHeadline } from './headline-build'
import { normalizePost } from './top-content'
import { CHANNELS, PLATFORM_KPIS } from './metrics'
import { outlineSpecsFor } from './outline-layout'
import type { ReportsDataParams } from '@/lib/dash-social/types'

const BRAND = 7
const OPTS = { clientId: 'c1', slug: 'client-a', settled: '2026-09-30', from: null, late: () => false }
const SEPT: ReportsDataParams = {
  brandId: BRAND, channels: ['INSTAGRAM'], metrics: ['TOTAL_FOLLOWERS', 'TOTAL_ENGAGEMENTS'],
  startDate: '2026-09-01T04:00:00Z', endDate: '2026-09-30T04:00:00Z',
  contextStartDate: '2026-08-01T04:00:00Z', contextEndDate: '2026-08-31T04:00:00Z',
  reportType: 'TOTAL_GROUPED_METRIC', aggregateBy: 'BRAND', requirePosts: true,
}
const LIVE: ReportsDataParams = { ...SEPT, startDate: '2026-10-01T04:00:00Z', endDate: '2026-10-19T04:00:00Z', contextStartDate: '2026-09-01T04:00:00Z', contextEndDate: '2026-09-19T04:00:00Z' }
const total = (followers: number, context: number | null) => ({ data: { [BRAND]: { metrics: {
  TOTAL_FOLLOWERS: { value: followers, context, context_change: null },
  TOTAL_ENGAGEMENTS: { value: 40, context: 20, context_change: 100 },
} } } })
const graphParams: ReportsDataParams = { ...SEPT, reportType: 'GRAPH', metrics: ['TOTAL_FOLLOWERS'], timeScale: 'DAILY' }
const graph = { data: { metrics: { TOTAL_FOLLOWERS: { ALL_CHANNELS: { '2026-09-01': 5, '2026-09-02': 6 } } } } }
const mediaParams = { ...SEPT, reportType: 'MULTI_METRIC_MEDIA_TYPE', metrics: ['VIEWS'] } as unknown as ReportsDataParams
const media = { data: { [BRAND]: { metrics: {} }, reel: { metrics: { VIEWS: { ALL_CHANNELS: { value: 3, context: 2, context_change: 50 } } } } } }
const contentParams = { brandId: BRAND, channel: 'INSTAGRAM', metric: 'TOTAL_ENGAGEMENTS', startDate: '2026-09-01', endDate: '2026-09-30', limit: 500 }
const content = { data: { content: [{ id: 1, source: 'INSTAGRAM', type: 'IMAGE', source_created_at: '2026-09-02T00:00:00Z', instagram: { caption: 'a post', sum_total_engagements: 10, views: 100 } }] } }

const innerFake = () => ({ getReportsData: vi.fn(), getContent: vi.fn(), getMedia: vi.fn() }) as unknown as DashReader & { getReportsData: ReturnType<typeof vi.fn>; getContent: ReturnType<typeof vi.fn>; getMedia: ReturnType<typeof vi.fn> }
const depsFake = () => ({
  read: vi.fn(async (_clientId: string, _key: string): Promise<{ response: unknown } | null> => null),
  write: vi.fn(async (_clientId: string, _key: string, _periodEnd: string, response: unknown): Promise<unknown> => response),
  // The reader the capture goes through: a second client whose fetches cannot be served from
  // Next's data cache. Separate from `inner` on purpose, so a test can prove which one was used.
  capture: innerFake(),
})
let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}) })

test('a locked month: the first read stores Dash\'s answer, the next read never reaches Dash', async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  const c = lockingClient(inner, OPTS, deps)
  expect(await c.getReportsData(SEPT)).toEqual(total(100, 80))
  expect(deps.capture.getReportsData).toHaveBeenCalledTimes(1)
  expect(deps.write).toHaveBeenCalledTimes(1)
  expect(deps.write.mock.calls[0][2]).toBe('2026-09-30')
  // Only this request is stored: the prior month is not, so the compare value stays Dash's.
  const own = requestKey('getReportsData', SEPT as unknown as Record<string, unknown>)
  deps.read.mockImplementation(async (_c, key) => (key === own ? { response: total(100, 80) } : null))
  expect(await c.getReportsData(SEPT)).toEqual(total(100, 80))
  expect(deps.capture.getReportsData).toHaveBeenCalledTimes(1)
})

test('never locked: the live month, a client with nothing settled, or a request with no end date', async () => {
  for (const [opts, params] of [[OPTS, LIVE], [{ ...OPTS, settled: null }, SEPT], [OPTS, { ...SEPT, endDate: undefined } as unknown as ReportsDataParams]] as const) {
    const inner = innerFake(); const deps = depsFake()
    inner.getReportsData.mockResolvedValue(total(1, 1))
    expect(await lockingClient(inner, opts, deps).getReportsData(params)).toEqual(total(1, 1))
    expect(inner.getReportsData).toHaveBeenCalledTimes(1)
    expect(deps.read).not.toHaveBeenCalled()
    expect(deps.write).not.toHaveBeenCalled()
  }
})

test('fail closed: a Dash error, a lock read failure and a lock write failure all propagate, and nothing is stored', async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockRejectedValueOnce(new Error('dash down'))
  await expect(lockingClient(inner, OPTS, deps).getReportsData(SEPT)).rejects.toThrow('dash down')
  expect(deps.write).not.toHaveBeenCalled()
  const deps2 = depsFake(); deps2.read.mockRejectedValueOnce(new Error('no table'))
  await expect(lockingClient(innerFake(), OPTS, deps2).getReportsData(SEPT)).rejects.toThrow('no table')
  const inner3 = innerFake(); const deps3 = depsFake()
  deps3.capture.getReportsData.mockResolvedValue(total(5, 4)); deps3.write.mockRejectedValueOnce(new Error('write failed'))
  await expect(lockingClient(inner3, OPTS, deps3).getReportsData(SEPT)).rejects.toThrow('write failed')
})

test('an incomplete answer is served, never stored, and warned once', async () => {
  const cases: [string, ReportsDataParams, unknown][] = [
    ['no brand entry', SEPT, { data: {} }],
    ['a requested metric missing', SEPT, { data: { [BRAND]: { metrics: { TOTAL_FOLLOWERS: { value: 1, context: null, context_change: null } } } } }],
    ['no data.metrics on a graph', graphParams, { data: {} }],
    ['a graph metric missing', graphParams, { data: { metrics: {} } }],
    ['no brand entry on a media answer', mediaParams, { data: { reel: { metrics: {} } } }],
  ]
  for (const [, params, answer] of cases) {
    const inner = innerFake(); const deps = depsFake()
    deps.capture.getReportsData.mockResolvedValue(answer)
    warn.mockClear()
    expect(await lockingClient(inner, OPTS, deps).getReportsData(params)).toEqual(answer)
    expect(deps.write).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/^\[organic-social\] lock skipped \(incomplete answer\) slug=client-a period_end=2026-09-30 key=[0-9a-f]{12}$/)
  }
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getContent.mockResolvedValue({ data: {} })
  expect(await lockingClient(inner, OPTS, deps).getContent(contentParams)).toEqual({ data: {} })
  expect(deps.write).not.toHaveBeenCalled()
})

test('a graph answer whose metric has no ALL_CHANNELS is incomplete: the readers need that key', async () => {
  const inner = innerFake(); const deps = depsFake()
  const shallow = { data: { metrics: { TOTAL_FOLLOWERS: {} } } }
  deps.capture.getReportsData.mockResolvedValue(shallow)
  warn.mockClear()
  expect(await lockingClient(inner, OPTS, deps).getReportsData(graphParams)).toEqual(shallow)
  expect(deps.write).not.toHaveBeenCalled()
  expect(warn.mock.calls[0][0]).toContain('lock skipped (incomplete answer)')
  expect(completeReportsData(graphParams, shallow)).toBe(false)
  expect(completeReportsData(graphParams, { data: { metrics: { TOTAL_FOLLOWERS: { ALL_CHANNELS: {} } } } })).toBe(true)
})

test('a lock store failure is logged with the slug before it propagates, so an outage is visible', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const deps = depsFake(); deps.read.mockRejectedValueOnce(new Error('no table'))
  await expect(lockingClient(innerFake(), OPTS, deps).getReportsData(SEPT)).rejects.toThrow('no table')
  expect(err).toHaveBeenCalledTimes(1)
  expect(err.mock.calls[0][0]).toMatch(/^\[organic-social\] lock store read failed slug=client-a period_end=2026-09-30 key=[0-9a-f]{12}$/)
  err.mockClear()
  const inner2 = innerFake(); const deps2 = depsFake()
  deps2.capture.getReportsData.mockResolvedValue(total(5, 4)); deps2.write.mockRejectedValueOnce(new Error('write failed'))
  await expect(lockingClient(inner2, OPTS, deps2).getReportsData(SEPT)).rejects.toThrow('write failed')
  expect(err.mock.calls[0][0]).toContain('lock store write failed slug=client-a')
  err.mockRestore()
})

test('a media answer with the brand entry but no reels is complete: no reels is a real answer', async () => {
  const inner = innerFake(); const deps = depsFake()
  const noReels = { data: { [BRAND]: { metrics: {} } } }
  deps.capture.getReportsData.mockResolvedValue(noReels)
  warn.mockClear()
  expect(await lockingClient(inner, OPTS, deps).getReportsData(mediaParams)).toEqual(noReels)
  expect(deps.write).toHaveBeenCalledTimes(1)
  expect(warn).not.toHaveBeenCalled()
})

test('Top Content locks the same way, and a complete answer is stored', async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getContent.mockResolvedValue(content)
  const c = lockingClient(inner, OPTS, deps)
  expect(await c.getContent(contentParams)).toEqual(content)
  expect(deps.write).toHaveBeenCalledTimes(1)
  const own = requestKey('getContent', contentParams as unknown as Record<string, unknown>)
  deps.read.mockImplementation(async (_c, key) => (key === own ? { response: content } : null))
  expect(await c.getContent(contentParams)).toEqual(content)
  expect(deps.capture.getContent).toHaveBeenCalledTimes(1)
})

test('when another request stored this lock first, the stored winner is what every reader gets', async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  deps.write.mockResolvedValueOnce(total(999, 80))
  expect(await lockingClient(inner, OPTS, deps).getReportsData(SEPT)).toEqual(total(999, 80))
})

test('a capture after the lock day warns once, on the capture only', async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  const c = lockingClient(inner, { ...OPTS, late: () => true }, deps)
  await c.getReportsData(SEPT)
  const lateLines = warn.mock.calls.map((a) => String(a[0])).filter((l) => l.startsWith('[organic-social] late lock'))
  expect(lateLines).toHaveLength(1)
  expect(lateLines[0]).toMatch(/^\[organic-social\] late lock slug=client-a period_end=2026-09-30 key=[0-9a-f]{12}$/)
  warn.mockClear()
  const own = requestKey('getReportsData', SEPT as unknown as Record<string, unknown>)
  deps.read.mockImplementation(async (_c, key) => (key === own ? { response: total(100, 80) } : null))
  await c.getReportsData(SEPT)
  expect(warn.mock.calls.filter((a) => String(a[0]).includes('late lock'))).toHaveLength(0)
})

test("a locked month compares against the prior month's locked value, not Dash's", async () => {
  const inner = innerFake(); const deps = depsFake()
  const august = total(90, 70)
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  const own = requestKey('getReportsData', SEPT as unknown as Record<string, unknown>)
  deps.read.mockImplementation(async (_c, key) => (key === own ? null : { response: august }))
  const answer = await lockingClient(inner, OPTS, deps).getReportsData(SEPT) as unknown as ReturnType<typeof total>
  expect(answer.data[BRAND].metrics.TOTAL_FOLLOWERS).toEqual({ value: 100, context: 90, context_change: null })
  expect(answer.data[BRAND].metrics.TOTAL_ENGAGEMENTS.context).toBe(40)
})

test("without the prior month stored, Dash's own compare value is kept", async () => {
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  const answer = await lockingClient(inner, OPTS, deps).getReportsData(SEPT) as unknown as ReturnType<typeof total>
  expect(answer.data[BRAND].metrics.TOTAL_FOLLOWERS.context).toBe(80)
})

test('withLockedBaseline clears context_change, so no stale percentage sits beside a new baseline', () => {
  expect(withLockedBaseline({ value: 40, context: 20, context_change: 100 }, { value: 40 }))
    .toEqual({ value: 40, context: 40, context_change: null })
  expect(withLockedBaseline({ value: 40, context: 20 }, { value: 40 })).toEqual({ value: 40, context: 40 })
})

test('withLockedBaseline only touches value/context pairs the prior answer also has', () => {
  expect(withLockedBaseline({ a: { value: 2, context: 1 }, b: 'x' }, { a: { value: 9 } })).toEqual({ a: { value: 2, context: 9 }, b: 'x' })
  expect(withLockedBaseline({ a: { value: 2, context: 1 } }, {})).toEqual({ a: { value: 2, context: 1 } })
  expect(withLockedBaseline([1, 2], { 0: 5 })).toEqual([1, 2])
  expect(withLockedBaseline(media, { [BRAND]: {} })).toEqual(media)
})

test('a stored answer read back from jsonb builds the same tiles, graph series and posts', () => {
  const round = <T>(x: T): T => JSON.parse(JSON.stringify(x))
  const m = total(100, 80).data[BRAND].metrics
  expect(buildPlatformHeadline('INSTAGRAM', round(m), ['followers', 'engagements'], true))
    .toEqual(buildPlatformHeadline('INSTAGRAM', m, ['followers', 'engagements'], true))
  // The getters read this exact path for a graph (followers.ts, trends.ts).
  expect(round(graph).data.metrics.TOTAL_FOLLOWERS.ALL_CHANNELS).toEqual(graph.data.metrics.TOTAL_FOLLOWERS.ALL_CHANNELS)
  const raw = content.data.content[0] as never
  expect(normalizePost(round(raw), 'INSTAGRAM')).toEqual(normalizePost(raw, 'INSTAGRAM'))
})

test('getMedia is never locked, and no log line carries the response, the brand id or the config', async () => {
  const inner = innerFake(); const deps = depsFake()
  inner.getMedia.mockResolvedValue({ data: { media: [] } })
  const c = lockingClient(inner, OPTS, deps)
  await c.getMedia({ brandId: BRAND, startDate: '2026-09-01', endDate: '2026-09-30' })
  expect(inner.getMedia).toHaveBeenCalledTimes(1)
  expect(deps.read).not.toHaveBeenCalled()
  inner.getReportsData.mockResolvedValue({ data: {} })
  await c.getReportsData(SEPT)
  for (const call of warn.mock.calls) {
    const line = String(call[0])
    expect(line).not.toContain(String(BRAND))
    expect(line).not.toContain('TOTAL_FOLLOWERS')
    expect(line).not.toContain('metrics')
  }
})

test('the completeness rules are exported and pure', () => {
  expect(completeReportsData(SEPT, total(1, 1))).toBe(true)
  expect(completeReportsData(SEPT, { data: {} })).toBe(false)
  expect(completeReportsData(SEPT, null)).toBe(false)
  expect(completeReportsData(graphParams, graph)).toBe(true)
  expect(completeContent(content)).toBe(true)
  expect(completeContent({ data: { content: 'nope' } })).toBe(false)
  expect(completeContent(null)).toBe(false)
})

// --- The capture must not be servable from Next's data cache (Paul, 2026-09-23) -------------
// Dash calls carry `next: { revalidate: 3600 }`. On a dynamic request Next serves an expired
// entry stale and revalidates behind it (patch-fetch.js:722-744), so the FIRST capture could
// store an answer Dash gave days earlier and lock it forever. The capture therefore reads
// through its own uncached reader; every other read stays cached, which is what keeps the
// pages fast.

test('the capture reads through the uncached reader, so a stale cached answer can never be locked', async () => {
  const inner = innerFake(); const deps = depsFake()
  // What the data cache would hand back: a stale answer, still perfectly well formed.
  inner.getReportsData.mockResolvedValue(total(1, 1))
  deps.capture.getReportsData.mockResolvedValue(total(100, 80))
  const c = lockingClient(inner, OPTS, deps)
  expect(await c.getReportsData(SEPT)).toEqual(total(100, 80))
  expect(inner.getReportsData).not.toHaveBeenCalled()
  expect(deps.capture.getReportsData).toHaveBeenCalledTimes(1)
  expect(deps.write.mock.calls[0][3]).toEqual(total(100, 80))
})

test('a month that is not locked yet still reads through the cached reader', async () => {
  const inner = innerFake(); const deps = depsFake()
  inner.getReportsData.mockResolvedValue(total(1, 1))
  expect(await lockingClient(inner, OPTS, deps).getReportsData(LIVE)).toEqual(total(1, 1))
  expect(inner.getReportsData).toHaveBeenCalledTimes(1)
  expect(deps.capture.getReportsData).not.toHaveBeenCalled()
})

test('a lock hit reads through neither: the stored answer is the answer', async () => {
  const inner = innerFake(); const deps = depsFake()
  const own = requestKey('getReportsData', SEPT as unknown as Record<string, unknown>)
  deps.read.mockImplementation(async (_c, key) => (key === own ? { response: total(100, 80) } : null))
  expect(await lockingClient(inner, OPTS, deps).getReportsData(SEPT)).toEqual(total(100, 80))
  expect(inner.getReportsData).not.toHaveBeenCalled()
  expect(deps.capture.getReportsData).not.toHaveBeenCalled()
})

test('a capture that throws stores nothing and says which client and month failed', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockRejectedValueOnce(new Error('dash down'))
  await expect(lockingClient(inner, OPTS, deps).getReportsData(SEPT)).rejects.toThrow('dash down')
  expect(deps.write).not.toHaveBeenCalled()
  // Without this line a capture failure is silent: the sweep is a cron, and its pages return 200
  // even when a part errors, so nothing else reports that a month went uncaptured.
  expect(err).toHaveBeenCalledTimes(1)
  expect(err.mock.calls[0][0]).toMatch(/^\[organic-social\] lock capture failed slug=client-a period_end=2026-09-30 key=[0-9a-f]{12}$/)
  err.mockRestore()
})

test('the capture path covers content too, not just reports data', async () => {
  const inner = innerFake(); const deps = depsFake()
  inner.getContent.mockResolvedValue({ data: { content: [] } })
  deps.capture.getContent.mockResolvedValue(content)
  expect(await lockingClient(inner, OPTS, deps).getContent(contentParams)).toEqual(content)
  expect(inner.getContent).not.toHaveBeenCalled()
  expect(deps.capture.getContent).toHaveBeenCalledTimes(1)
})

// Plan 2026-09-24-qa-fixes §3 (F3): an account-level metric that comes back null is a transient blank
// from Dash, never a quiet month, so the answer must not lock. Every number here is invented.
const TILES: ReportsDataParams = { ...SEPT, metrics: ['TOTAL_FOLLOWERS', 'NET_NEW_FOLLOWERS', 'VIEWS', 'TOTAL_ENGAGEMENTS', 'PROFILE_VIEWS', 'PAGE_VIEWS_ALL_POSTS'] }
const tm = (value: number | null, context: number | null = value) => ({ value, context, context_change: null })
const tiles = (over: Record<string, unknown>) => ({ data: { [BRAND]: { metrics: {
  TOTAL_FOLLOWERS: tm(500, 490), NET_NEW_FOLLOWERS: tm(10, 8), VIEWS: tm(900, 800), TOTAL_ENGAGEMENTS: tm(40, 30),
  PROFILE_VIEWS: tm(60, 50), PAGE_VIEWS_ALL_POSTS: tm(70, 65), ...over,
} } } })

test('a blank account-level number is never locked: served, not stored, warned once', async () => {
  const blanks: [string, unknown][] = [
    ['NET_NEW_FOLLOWERS value null', tiles({ NET_NEW_FOLLOWERS: tm(null, null) })],
    ['TOTAL_FOLLOWERS value null', tiles({ TOTAL_FOLLOWERS: tm(null, 490) })],
    ['PROFILE_VIEWS value null', tiles({ PROFILE_VIEWS: tm(null, 50) })],
    ['PAGE_VIEWS_ALL_POSTS value null', tiles({ PAGE_VIEWS_ALL_POSTS: tm(null, 65) })],
    ['NET_NEW_FOLLOWERS a bare null', tiles({ NET_NEW_FOLLOWERS: null })],
  ]
  for (const [name, answer] of blanks) {
    expect(completeReportsData(TILES, answer), name).toBe(false)
    const inner = innerFake(); const deps = depsFake()
    deps.capture.getReportsData.mockResolvedValue(answer)
    warn.mockClear()
    expect(await lockingClient(inner, OPTS, deps).getReportsData(TILES), name).toEqual(answer)
    expect(deps.write, name).not.toHaveBeenCalled()
    expect(warn, name).toHaveBeenCalledTimes(1)
  }
})

test('an all-null tiles answer is a blank for a connected account, so it does not lock', () => {
  const allNull = tiles(Object.fromEntries(TILES.metrics.map((k) => [k, tm(null, null)])))
  expect(completeReportsData(TILES, allNull)).toBe(false)
})

// Guard: breaks if any null became incomplete, or if `!= null` became a truthy check (a 0 is a quiet
// month's normal answer, not a blank).
test('a quiet month still locks: post-level metrics null, account-level numbers present, zeros included', async () => {
  const quiet = tiles({ VIEWS: tm(null, null), TOTAL_ENGAGEMENTS: tm(null, null), NET_NEW_FOLLOWERS: tm(0, 0), PROFILE_VIEWS: tm(0, 3) })
  expect(completeReportsData(TILES, quiet)).toBe(true)
  const inner = innerFake(); const deps = depsFake()
  deps.capture.getReportsData.mockResolvedValue(quiet)
  await lockingClient(inner, OPTS, deps).getReportsData(TILES)
  expect(deps.write).toHaveBeenCalledTimes(1)
})

// Guard: breaks if any null became incomplete.
test('a request asking for no account-level metric keeps the key-presence rule', () => {
  const params: ReportsDataParams = { ...SEPT, metrics: ['VIEWS', 'TOTAL_ENGAGEMENTS'] }
  const answer = { data: { [BRAND]: { metrics: { VIEWS: tm(null, null), TOTAL_ENGAGEMENTS: tm(5, 4) } } } }
  expect(completeReportsData(params, answer)).toBe(true)
})

// Guard: breaks if the prior value were required too, which would stop an account's first month
// (no prior) from ever locking.
test('an account-level number with a value but no prior value still locks', () => {
  expect(completeReportsData(TILES, tiles({ NET_NEW_FOLLOWERS: tm(10, null) }))).toBe(true)
})

// Guard (Paul, #266): ACCOUNT_METRICS is kept by hand, apart from the KPI specs. If a follower or
// profile-views tile moved to a metric name the list does not hold, a blank on it would lock as 0
// again with nothing failing. This walks every tile that asks for one: every channel, both basis
// columns, the shared tiles (PLATFORM_KPIS) and the outline tiles (outlineSpecsFor) alike.
test('every follower and profile-views tile, on every channel and basis, is guarded against a blank', () => {
  const ACCOUNT_KEYS = ['followers', 'netNewFollowers', 'profileViews']
  const tiles = CHANNELS.flatMap((channel) => [...PLATFORM_KPIS[channel], ...outlineSpecsFor(channel)]
    .filter((spec) => ACCOUNT_KEYS.includes(spec.key))
    .flatMap((spec) => Object.values(spec.metric).map((metric) => ({ channel, key: spec.key, metric }))))
  expect(new Set(tiles.map((t) => t.channel))).toEqual(new Set(CHANNELS))
  for (const { channel, key, metric } of tiles) {
    const name = `${channel} ${key} ${metric}`
    const params: ReportsDataParams = { ...SEPT, channels: [channel], metrics: [metric] }
    const answer = (value: number | null) => ({ data: { [BRAND]: { metrics: { [metric]: tm(value, 5) } } } })
    expect(completeReportsData(params, answer(null)), name).toBe(false)
    expect(completeReportsData(params, answer(3)), name).toBe(true)
  }
})

test('4.2c: a request ending before the first lockable day reads live and is never stored; one ending in it locks as before', async () => {
  const opts = { ...OPTS, from: '2026-09-01' }
  const AUG: ReportsDataParams = { ...SEPT, startDate: '2026-08-01T04:00:00Z', endDate: '2026-08-31T04:00:00Z', contextStartDate: '2026-07-01T04:00:00Z', contextEndDate: '2026-07-31T04:00:00Z' }
  const inner = innerFake(); const deps = depsFake()
  inner.getReportsData.mockResolvedValue(total(1, 1))
  inner.getContent.mockResolvedValue(content)
  expect(await lockingClient(inner, opts, deps).getReportsData(AUG)).toEqual(total(1, 1))
  expect(await lockingClient(inner, opts, deps).getContent({ ...contentParams, startDate: '2026-08-01', endDate: '2026-08-31' })).toEqual(content)
  expect(deps.read).not.toHaveBeenCalled()
  expect(deps.write).not.toHaveBeenCalled()
  expect(deps.capture.getReportsData).not.toHaveBeenCalled()
  expect(deps.capture.getContent).not.toHaveBeenCalled()
  // September ends on or after the first lockable day: captured, stored, and its baseline read from the store as today.
  const inner2 = innerFake(); const deps2 = depsFake()
  deps2.capture.getReportsData.mockResolvedValue(total(5, 4))
  await lockingClient(inner2, opts, deps2).getReportsData(SEPT)
  expect(inner2.getReportsData).not.toHaveBeenCalled()
  expect(deps2.write).toHaveBeenCalledTimes(1)
  const prior = { ...SEPT, startDate: '2026-08-01T04:00:00Z', endDate: '2026-08-31T04:00:00Z', contextStartDate: '2026-07-01T04:00:00Z', contextEndDate: '2026-07-31T04:00:00Z' }
  expect(deps2.read.mock.calls.map((c) => c[1])).toEqual([
    requestKey('getReportsData', SEPT as unknown as Record<string, unknown>),
    requestKey('getReportsData', prior as unknown as Record<string, unknown>),
  ])
})

test('spec §7 lock requests: with firstMonth 2026-07 and the floor at January, @4\'s January to June requests read live and write nothing; July onward locks', async () => {
  const RM = { firstMonth: '2026-07', clientMonths: 1 }
  const opts = { ...OPTS, settled: '2026-09-30', from: lockedFrom(RM) }
  // ytd-review@4's months on the September view, sent as Dash windows the way isoRangeTz does (base.ts: T04:00:00Z),
  // whole months with no comparison.
  const months = ytdLockedMonths('custom:2026-09-01,2026-09-30', 'custom:2026-08-01,2026-08-31', ytdConfig(RM)!, '2026-10-13')!
  const request = (dateRange: string): ReportsDataParams => {
    const [start, end] = dateRange.slice('custom:'.length).split(',')
    return { brandId: BRAND, channels: ['INSTAGRAM'], metrics: ['TOTAL_FOLLOWERS', 'TOTAL_ENGAGEMENTS'], startDate: `${start}T04:00:00Z`, endDate: `${end}T04:00:00Z`, reportType: 'TOTAL_GROUPED_METRIC', aggregateBy: 'BRAND', requirePosts: true }
  }
  const inner = innerFake(); const deps = depsFake()
  inner.getReportsData.mockResolvedValue(total(1, null))
  deps.capture.getReportsData.mockResolvedValue(total(2, null))
  const c = lockingClient(inner, opts, deps)
  for (const m of months) await c.getReportsData(request(m.dateRange))
  const startOf = (call: unknown[]) => String((call[0] as ReportsDataParams).startDate).slice(0, 7)
  expect(months.map((m) => m.key)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'])
  expect(inner.getReportsData.mock.calls.map(startOf)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'])
  expect(deps.capture.getReportsData.mock.calls.map(startOf)).toEqual(['2026-07', '2026-08', '2026-09'])
  expect(deps.write.mock.calls.map((w) => w[2])).toEqual(['2026-07-31', '2026-08-31', '2026-09-30'])
  expect(deps.read).toHaveBeenCalledTimes(3)
})

// ---- YouTube (spec 2026-12-14-youtube-tab-design.md 4.7): a month locks only once Dash has reported its last day, and only
// an answer that passes the contract. Every other channel is exactly as above.
describe('YouTube locking', () => {
  const NOV_OPTS = { ...OPTS, settled: '2026-11-30' }
  const gate = youtubeMonthGateParams(BRAND, '2026-11-30')
  const gateKey = lockKey('getReportsData', gate as unknown as Record<string, unknown>)
  const gateAnswer = (last: number | null) => ({ data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { '2026-11-29': 3, ...(last === null ? {} : { '2026-11-30': last }) } } } } })
  const views: ReportsDataParams = { brandId: BRAND, channels: ['YOUTUBE'], reportType: 'GRAPH', timeScale: 'DAILY', metrics: ['VIEWS'], startDate: '2026-11-01', endDate: '2026-11-30' }
  const viewsAnswer = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': 10, '2026-11-30': 12 } } } } }
  const ytContent = { brandId: BRAND, channel: 'YOUTUBE', metric: 'TOTAL_VIDEO_VIEWS', startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', limit: 500, sortOrder: 'DESC' as const }

  test('a YouTube key carries the contract version; no other channel key does', () => {
    const ig = { ...SEPT } as unknown as Record<string, unknown>
    expect(lockKey('getReportsData', ig)).toBe(requestKey('getReportsData', ig))
    const yt = views as unknown as Record<string, unknown>
    expect(lockKey('getReportsData', yt)).toBe(requestKey('getReportsData', { ...yt, contract: CONTRACT_VERSION }))
    expect(lockKey('getReportsData', yt)).not.toBe(requestKey('getReportsData', yt))
    expect(lockKey('getContent', ytContent)).toBe(requestKey('getContent', { ...ytContent, contract: CONTRACT_VERSION }))
  })

  test('the gate request is stored only when its series holds the last day', async () => {
    const inner = innerFake(); const deps = depsFake()
    deps.capture.getReportsData.mockResolvedValueOnce(gateAnswer(null)).mockResolvedValueOnce(gateAnswer(0))
    const c = lockingClient(inner, NOV_OPTS, deps)
    expect(await c.getReportsData(gate)).toEqual(gateAnswer(null))
    expect(deps.write).not.toHaveBeenCalled()
    expect(await c.getReportsData(gate)).toEqual(gateAnswer(0))
    expect(deps.write).toHaveBeenCalledTimes(1)
    expect(deps.write.mock.calls[0][1]).toBe(gateKey)
  })

  test('before the gate is stored, every other YouTube request of the month is served live and not stored', async () => {
    const inner = innerFake(); const deps = depsFake()
    inner.getReportsData.mockResolvedValue(viewsAnswer)
    inner.getContent.mockResolvedValue({ data: { content: [] } })
    const c = lockingClient(inner, NOV_OPTS, deps)
    expect(await c.getReportsData(views)).toEqual(viewsAnswer)
    expect(await c.getContent(ytContent)).toEqual({ data: { content: [] } })
    expect(deps.capture.getReportsData).not.toHaveBeenCalled()
    expect(deps.capture.getContent).not.toHaveBeenCalled()
    expect(deps.write).not.toHaveBeenCalled()
    expect(warn.mock.calls.filter((x) => String(x[0]).startsWith('[organic-social] lock skipped (youtube month incomplete)'))).toHaveLength(2)
  })

  test('once the gate is stored, a YouTube request finds it and is stored too', async () => {
    const inner = innerFake(); const deps = depsFake()
    deps.read.mockImplementation(async (_c, key) => (key === gateKey ? { response: gateAnswer(1) } : null))
    deps.capture.getReportsData.mockResolvedValue(viewsAnswer)
    const c = lockingClient(inner, NOV_OPTS, deps)
    expect(await c.getReportsData(views)).toEqual(viewsAnswer)
    expect(deps.write).toHaveBeenCalledTimes(1)
    expect(deps.write.mock.calls[0][1]).toBe(lockKey('getReportsData', views as unknown as Record<string, unknown>))
  })

  // Final review, 2026-12-14: the gate proves only that subscribers reached the month's last day. Each of the other graphs
  // must hold its own last day too, or a metric Dash reports a day later would lock a month missing its last point.
  test('a YouTube graph is stored only when its own series holds the last day, even with the gate stored', async () => {
    const inner = innerFake(); const deps = depsFake()
    deps.read.mockImplementation(async (_c, key) => (key === gateKey ? { response: gateAnswer(1) } : null))
    const noLast = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': 10 } } } } }
    const nullLast = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': 10, '2026-11-30': null } } } } }
    deps.capture.getReportsData.mockResolvedValueOnce(noLast).mockResolvedValueOnce(nullLast).mockResolvedValueOnce(viewsAnswer)
    const c = lockingClient(inner, NOV_OPTS, deps)
    expect(await c.getReportsData(views)).toEqual(noLast)
    expect(await c.getReportsData(views)).toEqual(nullLast)
    expect(deps.write).not.toHaveBeenCalled()
    await c.getReportsData(views)
    expect(deps.write).toHaveBeenCalledTimes(1)
  })

  // PR 779 review (blocking): the tiles are month totals, so they can be short of the last day with nothing in them to show
  // it. Stored short they would disagree with the graphs for good and become the next month's comparison.
  const proofKeys = youtubeMonthProofParams(BRAND, '2026-11-30').map((p) => lockKey('getReportsData', p as unknown as Record<string, unknown>))
  const ytTiles: ReportsDataParams = { brandId: BRAND, channels: ['YOUTUBE'], reportType: 'TOTAL_GROUPED_METRIC', aggregateBy: 'BRAND', requirePosts: true,
    metrics: RAW.tiles.fields.map((f) => f.name), startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z' }
  const tilesAnswer = (over: Record<string, number | null> = {}) => ({ data: { [BRAND]: { data_type: 'BRAND',
    metrics: Object.fromEntries(RAW.tiles.fields.map((f) => [f.name, { value: f.name in over ? over[f.name] : 1000, context: null }])) } } })
  const tilesKey = lockKey('getReportsData', ytTiles as unknown as Record<string, unknown>)
  /** A store that keeps what is written, as the real one does. */
  const keeping = (deps: ReturnType<typeof depsFake>, stored: string[]) => {
    const rows = new Map<string, unknown>(stored.map((k) => [k, gateAnswer(1)]))
    deps.read.mockImplementation(async (_c, key) => (rows.has(key) ? { response: rows.get(key) } : null))
    deps.write.mockImplementation(async (_c, key, _e, res) => { rows.set(key, res); return res })
    return rows
  }

  /** The daily answer that proves the totals (issue 786): each metric's value on the month's last day. */
  const proofAnswer = (over: Record<string, number | null | undefined> = {}) => ({ data: { metrics: Object.fromEntries(
    ['VIEWS', 'AVG_VIEW_DURATION', 'ESTIMATED_SECONDS_WATCHED'].map((m) => [m, { ALL_CHANNELS: { '2026-11-29': 9, ...(m in over && over[m] === undefined ? {} : { '2026-11-30': m in over ? over[m] : 9 }) } }])) } })
  const isProof = (p: ReportsDataParams) => p.reportType === 'GRAPH' && p.metrics.includes('ESTIMATED_SECONDS_WATCHED')
  /** Dash at capture: the proof, then the tiles (or any other report). */
  const capturing = (deps: ReturnType<typeof depsFake>, report: unknown, proof: unknown = proofAnswer()) =>
    deps.capture.getReportsData.mockImplementation(async (p) => (isProof(p) ? proof : report) as never)

  test('the tiles and the video list wait for the Video Views and Engagements graphs, not the month gate alone', async () => {
    for (const stored of [[gateKey], [gateKey, proofKeys[0]], [gateKey, proofKeys[1]], proofKeys]) {
      const inner = innerFake(); const deps = depsFake()
      keeping(deps, stored)
      inner.getReportsData.mockResolvedValue(tilesAnswer()); inner.getContent.mockResolvedValue({ data: { content: [] } })
      const c = lockingClient(inner, NOV_OPTS, deps)
      expect(await c.getReportsData(ytTiles)).toEqual(tilesAnswer())
      await c.getContent(ytContent)
      expect(deps.capture.getReportsData).not.toHaveBeenCalled()
      expect(deps.capture.getContent).not.toHaveBeenCalled()
      expect(deps.write).not.toHaveBeenCalled()
    }
    const inner = innerFake(); const deps = depsFake()
    const rows = keeping(deps, [gateKey, ...proofKeys])
    capturing(deps, tilesAnswer()); deps.capture.getContent.mockResolvedValue({ data: { content: [] } })
    const c = lockingClient(inner, NOV_OPTS, deps)
    await c.getReportsData(ytTiles); await c.getContent(ytContent)
    expect([...rows.keys()].slice(3)).toEqual([tilesKey, lockKey('getContent', ytContent)])
  })

  test("the review's case: views reach Nov 29 first, then Nov 30 arrives; the stored tile is the whole month", async () => {
    const inner = innerFake(); const deps = depsFake()
    const rows = keeping(deps, [gateKey, proofKeys[1]])
    const short = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-29': 1000 } } } } }
    const whole = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-29': 1000, '2026-11-30': 500 } } } } }
    let dash = { graph: short, tiles: tilesAnswer({ VIEWS: 1000 }) }
    const read = async (p: ReportsDataParams) => (isProof(p) ? proofAnswer() : p.reportType === 'GRAPH' ? dash.graph : dash.tiles) as never
    inner.getReportsData.mockImplementation(read); deps.capture.getReportsData.mockImplementation(read)
    const c = lockingClient(inner, NOV_OPTS, deps)
    const render = async () => { await c.getReportsData(views); return c.getReportsData(ytTiles) }
    expect(await render()).toEqual(tilesAnswer({ VIEWS: 1000 }))
    expect(rows.has(tilesKey)).toBe(false)
    dash = { graph: whole, tiles: tilesAnswer({ VIEWS: 1500 }) }
    expect(await render()).toEqual(tilesAnswer({ VIEWS: 1500 }))
    expect(rows.get(tilesKey)).toEqual(tilesAnswer({ VIEWS: 1500 }))
  })

  test('a month with a day of negative engagements still locks its graph, its tiles and its list', async () => {
    const inner = innerFake(); const deps = depsFake()
    const rows = keeping(deps, [gateKey, proofKeys[0]])
    const graph = { data: { metrics: { ENGAGEMENTS: { ALL_CHANNELS: { '2026-11-03': -2, '2026-11-30': 4 } } } } }
    deps.capture.getReportsData.mockImplementation(async (p) => (isProof(p) ? proofAnswer() : p.reportType === 'GRAPH' ? graph : tilesAnswer({ TOTAL_DISLIKES: -1 })) as never)
    const c = lockingClient(inner, NOV_OPTS, deps)
    await c.getReportsData({ ...views, metrics: ['ENGAGEMENTS'] })
    await c.getReportsData(ytTiles)
    expect([...rows.keys()].slice(2)).toEqual([proofKeys[1], tilesKey])
  })

  // The graphs prove the month has numbers, so a Data tile without one is a blank from Dash, not a quiet month.
  test('tiles with a blank Data value are never stored; a blank Posts value (no new videos) or an average of no views is fine', async () => {
    const stores = async (over: Record<string, number | null>) => {
      const deps = depsFake()
      const rows = keeping(deps, [gateKey, ...proofKeys])
      capturing(deps, tilesAnswer(over))
      await lockingClient(innerFake(), NOV_OPTS, deps).getReportsData(ytTiles)
      return rows.has(tilesKey)
    }
    for (const m of ['SUBSCRIBERS_TOTAL', 'SUBSCRIBERS_NET_NEW', 'AVG_VIEW_DURATION', 'ENGAGEMENTS', 'ESTIMATED_SECONDS_WATCHED', 'VIEWS']) expect(await stores({ [m]: null }), m).toBe(false)
    expect(await stores({ TOTAL_VIDEO_VIEWS: null, TOTAL_LIKES: null })).toBe(true)
    expect(await stores({ VIEWS: 0, AVG_VIEW_DURATION: null })).toBe(true)
  })

  // PR 779 review, round 2 (issue 786): no stored graph shows the last day of Watch Time, or an Avg. View Duration that is
  // blank for a reason, so a total could lock short of it. The month's own days are asked for right before the capture.
  describe('Watch Time and Avg. View Duration must hold the last day before the tiles and the list are stored', () => {
    const run = async (proof: unknown) => {
      const inner = innerFake(); const deps = depsFake()
      const rows = keeping(deps, [gateKey, ...proofKeys])
      inner.getReportsData.mockResolvedValue(tilesAnswer({ VIEWS: 7 })); inner.getContent.mockResolvedValue({ data: { content: [] } })
      if (typeof proof === 'function') deps.capture.getReportsData.mockImplementation(async (p) => { if (isProof(p)) return (proof as () => never)(); return tilesAnswer() as never })
      else capturing(deps, tilesAnswer(), proof)
      deps.capture.getContent.mockResolvedValue({ data: { content: [] } })
      const c = lockingClient(inner, NOV_OPTS, deps)
      const shown = [await c.getReportsData(ytTiles), await c.getContent(ytContent)]
      return { rows: [...rows.keys()].slice(3), shown, inner, deps }
    }
    const both = [tilesKey, lockKey('getContent', ytContent)]

    test("the review's case: Views holds Nov 30, Watch Time stops at Nov 29, so both stay live; a day later both lock", async () => {
      for (const last of [undefined, null]) {
        const r = await run(proofAnswer({ ESTIMATED_SECONDS_WATCHED: last }))
        expect(r.rows).toEqual([])
        expect(r.shown).toEqual([tilesAnswer({ VIEWS: 7 }), { data: { content: [] } }])
        expect(r.deps.capture.getContent).not.toHaveBeenCalled()
        expect(warn.mock.calls.filter((x) => String(x[0]).startsWith('[organic-social] lock skipped (youtube month incomplete)'))).toHaveLength(2)
        warn.mockClear()
      }
      expect((await run(proofAnswer())).rows).toEqual(both)
    })

    test('an Avg. View Duration blank on a day with views waits; on a day with no views it is real and locks', async () => {
      expect((await run(proofAnswer({ AVG_VIEW_DURATION: null }))).rows).toEqual([])
      expect((await run(proofAnswer({ VIEWS: 0, AVG_VIEW_DURATION: null }))).rows).toEqual(both)
      expect((await run(proofAnswer({ VIEWS: 0, AVG_VIEW_DURATION: null, ESTIMATED_SECONDS_WATCHED: null }))).rows).toEqual(both)
      for (const views of [null, undefined]) expect((await run(proofAnswer({ VIEWS: views }))).rows).toEqual([])
    })

    test('a watch time of 0 is a number; an answer of any other shape proves nothing', async () => {
      expect((await run(proofAnswer({ ESTIMATED_SECONDS_WATCHED: 0 }))).rows).toEqual(both)
      for (const bad of [null, {}, { data: {} }, { data: { metrics: {} } }, { data: { metrics: { VIEWS: { ALL_CHANNELS: null } } } }, proofAnswer({ ESTIMATED_SECONDS_WATCHED: '9' as never })]) {
        expect((await run(bad)).rows, JSON.stringify(bad)).toEqual([])
      }
    })

    test('it is read fresh, before the capture, for the whole month, and never stored itself', async () => {
      const { deps, inner } = await run(proofAnswer())
      const sent = deps.capture.getReportsData.mock.calls.map((x) => x[0])
      expect(sent.map(isProof)).toEqual([true, false, true])
      expect(sent[0]).toEqual({ brandId: BRAND, channels: ['YOUTUBE'], reportType: 'GRAPH', timeScale: 'DAILY', metrics: ['VIEWS', 'AVG_VIEW_DURATION', 'ESTIMATED_SECONDS_WATCHED'], startDate: '2026-11-01', endDate: '2026-11-30' })
      expect(inner.getReportsData).not.toHaveBeenCalled()
      expect(deps.write).toHaveBeenCalledTimes(2)
    })

    test('a failed proof never takes the page down: live numbers, nothing stored, one line each with no brand id', async () => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      const r = await run(() => { throw new Error(`502 at https://dash.example/data?brand_ids=${BRAND}`) })
      expect(r.rows).toEqual([])
      expect(r.shown).toEqual([tilesAnswer({ VIEWS: 7 }), { data: { content: [] } }])
      const lines = err.mock.calls.map((x) => x.map(String).join(' '))
      expect(lines).toHaveLength(2)
      for (const l of lines) { expect(l).toContain('[organic-social] lock proof failed slug='); expect(l).not.toContain('brand_ids') }
      err.mockRestore()
    })

    test('a graph, and a month already stored, ask for no proof', async () => {
      const deps = depsFake()
      keeping(deps, [gateKey, proofKeys[1], tilesKey])
      deps.capture.getReportsData.mockResolvedValue(viewsAnswer)
      const c = lockingClient(innerFake(), NOV_OPTS, deps)
      await c.getReportsData(views); await c.getReportsData(ytTiles)
      expect(deps.capture.getReportsData.mock.calls.filter((x) => isProof(x[0]))).toEqual([])
    })
  })

  // Dash's answer for a brand whose account went away between the graphs' lock and the tiles': no number, so never stored.
  test('tiles from a brand no longer connected are never stored', async () => {
    const deps = depsFake()
    const rows = keeping(deps, [gateKey, ...proofKeys])
    const gone = { data: { [BRAND]: { data_type: 'BRAND', disconnected_channels: ['YOUTUBE'], metrics: Object.fromEntries(RAW.tiles.fields.map((f) => [f.name, { YOUTUBE: { value: null, context: null, context_change: null } }])) } } }
    capturing(deps, gone)
    expect(await lockingClient(innerFake(), NOV_OPTS, deps).getReportsData(ytTiles)).toEqual(gone)
    expect(rows.has(tilesKey)).toBe(false)
  })

  test('an answer is stored only when it holds the brand asked for', async () => {
    const deps = depsFake()
    const rows = keeping(deps, [gateKey, ...proofKeys])
    capturing(deps, { data: { ...tilesAnswer().data, [BRAND]: { data_type: 'BRAND', metrics: { ...tilesAnswer().data[BRAND].metrics, VIEWS: { value: -5, context: null } } }, 1: tilesAnswer().data[BRAND] } })
    await lockingClient(innerFake(), NOV_OPTS, deps).getReportsData(ytTiles)
    expect(rows.has(tilesKey)).toBe(false)
  })

  test('an answer failing the contract is never stored', async () => {
    const inner = innerFake(); const deps = depsFake()
    deps.read.mockImplementation(async (_c, key) => ([gateKey, ...proofKeys].includes(key) ? { response: gateAnswer(1) } : null))
    const bad = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': -1 } } } } }
    deps.capture.getReportsData.mockResolvedValue(bad)
    deps.capture.getContent.mockResolvedValue({ data: { content: [{ id: 1 }] } })
    const c = lockingClient(inner, NOV_OPTS, deps)
    await c.getReportsData(views)
    await c.getContent(ytContent)
    expect(deps.write).not.toHaveBeenCalled()
  })

  test('the prior-period baseline is read under the YouTube key', async () => {
    const inner = innerFake(); const deps = depsFake()
    const tiles: ReportsDataParams = { ...SEPT, channels: ['YOUTUBE'], metrics: ['SUBSCRIBERS_TOTAL'], startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', contextStartDate: '2026-10-01T04:00:00Z', contextEndDate: '2026-10-31T04:00:00Z' }
    const prior = priorParams(tiles as unknown as Record<string, unknown>)!
    const own = lockKey('getReportsData', tiles as unknown as Record<string, unknown>)
    deps.read.mockImplementation(async (_c, key) => (key === own ? { response: { data: { [BRAND]: { metrics: { SUBSCRIBERS_TOTAL: { value: 9, context: 1 } } } } } }
      : key === lockKey('getReportsData', prior) ? { response: { data: { [BRAND]: { metrics: { SUBSCRIBERS_TOTAL: { value: 7, context: 0 } } } } } } : null))
    const c = lockingClient(inner, NOV_OPTS, deps)
    expect(await c.getReportsData(tiles)).toEqual({ data: { [BRAND]: { metrics: { SUBSCRIBERS_TOTAL: { value: 9, context: 7 } } } } })
  })
})
