import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// The YouTube tab's lock keys for a fixed month (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.7), pinned
// as lock-key-pin.test.ts pins the other channels' (Paul, PR 256): the keys the GETTERS hand the lock store, not keys
// recomputed here. If a hash below changes, a YouTube request changed shape or CONTRACT_VERSION moved, and every stored
// YouTube month recaptures from live Dash. Decide that deliberately, then update the pin.

const { getClientBySlug, readLock, writeLock } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(),
  readLock: vi.fn(async (_clientId: string, _key: string): Promise<{ response: unknown } | null> => null),
  writeLock: vi.fn(async (_c: string, _k: string, _p: string, response: unknown): Promise<unknown> => response),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug }))
vi.mock('../response-lock-store', () => ({ readLock, writeLock }))

import { DashSocialClient } from '@/lib/dash-social/client'
import { getOutlineKpis } from '../outline-headlines'
import { getFollowerGraph } from '../followers'
import { getEngagementTrend } from '../trends'
import { lockKey } from '../locking-client'
import { CONTRACT_VERSION, tiles } from './contract'
import { getChannelDailyGraph } from './graphs'
import { youtubeMonthGateParams, youtubeMonthProofParams, youtubeTotalsProofParams } from './gate'
import { getYoutubeVideoAnswer } from './videos'

const MONTH = 'custom:2026-11-01,2026-11-30'
const COMPARE = 'custom:2026-10-01,2026-10-31'
const CLIENT = { id: 'c1', slug: 'client-yt', dashSocialConfig: { brandId: 7, channels: ['instagram', 'youtube'], reportingMonths: { firstMonth: '2026-10' } } }
const GATE = lockKey('getReportsData', youtubeMonthGateParams(7, '2026-11-30') as unknown as Record<string, unknown>)
const PROOF = youtubeMonthProofParams(7, '2026-11-30').map((p) => lockKey('getReportsData', p as unknown as Record<string, unknown>))
let params: Record<string, unknown>[]

beforeEach(() => {
  process.env.DASH_API_TOKEN = 'test-token'
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T14:00:00Z'))
  params = []
  getClientBySlug.mockResolvedValue(CLIENT)
  readLock.mockClear(); writeLock.mockClear()
  // The month's gate and its two proof graphs are stored, so every request captures and the tiles read their compare baseline too.
  readLock.mockImplementation(async (_c, key) => ([GATE, ...PROOF].includes(key) ? { response: { data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { '2026-11-30': 1 } } } } } } : null))
  // Contract-correct answers built from the request, so each one is stored and no read path returns early.
  vi.spyOn(DashSocialClient.prototype, 'getReportsData').mockImplementation(async (p) => {
    params.push(p as unknown as Record<string, unknown>)
    if (p.reportType === 'GRAPH') return { data: { metrics: Object.fromEntries(p.metrics.map((m) => [m, { ALL_CHANNELS: { '2026-11-30': 1 } }])) } } as never
    return { data: { 7: { data_type: 'BRAND', metrics: Object.fromEntries(p.metrics.map((m) => [m, { value: 1, context: 1, context_change: 0 }])) } } } as never
  })
  vi.spyOn(DashSocialClient.prototype, 'getContent').mockImplementation(async (p) => {
    params.push(p as unknown as Record<string, unknown>)
    return { data: { content: [] } } as never
  })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const keysFrom = async (run: () => Promise<unknown>): Promise<string[]> => {
  readLock.mockClear(); params = []
  await run()
  return readLock.mock.calls.map((c) => String(c[1]))
}

test('the contract version is part of every YouTube key', () => {
  expect(CONTRACT_VERSION).toBe('1.2.0')
})

test('tiles: one request for all 16, its key, the gate, the two graphs it waits for, then the compare baseline', async () => {
  const keys = await keysFrom(() => getOutlineKpis('client-yt', MONTH, COMPARE, 'YOUTUBE'))
  // The last day's proof goes first (youtubeTotalsProofParams). It has no key: it is never read from or written to the store.
  expect(params).toHaveLength(2)
  expect(params[0]).toEqual(youtubeTotalsProofParams(7, '2026-11-30'))
  expect(params[1]).toMatchObject({ brandId: 7, channels: ['YOUTUBE'], reportType: 'TOTAL_GROUPED_METRIC', aggregateBy: 'BRAND', requirePosts: true,
    startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', contextStartDate: '2026-10-01T04:00:00Z', contextEndDate: '2026-10-31T04:00:00Z' })
  expect([...(params[1].metrics as string[])].sort()).toEqual([...tiles('data'), ...tiles('posts')].map((e) => e.source.metric).sort())
  expect(keys).toEqual(PIN.tiles)
})

test('the net new graph is the gate itself: one key', async () => {
  const keys = await keysFrom(() => getFollowerGraph('client-yt', MONTH, 'YOUTUBE', 'netNewFollowers', 'utc'))
  expect(keys).toEqual([GATE])
  expect(GATE).toBe(PIN.gate)
})

test('the other three graphs: their key, then the gate', async () => {
  readLock.mockImplementation(async (_c, key) => (key === GATE ? { response: {} } : null)) // the gate alone: the proof graphs are these graphs
  expect(await keysFrom(() => getEngagementTrend('client-yt', MONTH, 'YOUTUBE', 'utc'))).toEqual([PIN.engagements, GATE])
  expect(params[0]).toMatchObject({ metrics: ['ENGAGEMENTS'], startDate: '2026-11-01', endDate: '2026-11-30' })
  expect(await keysFrom(() => getChannelDailyGraph('client-yt', MONTH, 'YOUTUBE', 'AVG_VIEW_DURATION'))).toEqual([PIN.avgViewDuration, GATE])
  expect(await keysFrom(() => getChannelDailyGraph('client-yt', MONTH, 'YOUTUBE', 'VIEWS'))).toEqual([PIN.videoViews, GATE])
})

test('the videos: their key, the gate, then the two graphs they wait for', async () => {
  const keys = await keysFrom(() => getYoutubeVideoAnswer('client-yt', MONTH))
  expect(params).toHaveLength(2)
  expect(params[0]).toEqual(youtubeTotalsProofParams(7, '2026-11-30'))
  expect(params[1]).toEqual({ brandId: 7, channel: 'YOUTUBE', metric: 'TOTAL_VIDEO_VIEWS', startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', limit: 500, sortOrder: 'DESC' })
  expect(keys).toEqual([PIN.videos, GATE, PIN.videoViews, PIN.engagements])
})

const PIN = {
  tiles: ['4be46a27e5273334fbfe674b0cd75bb9246828f72c1a3cc297f506bb027678ae', 'f9de463f4b6a53fda81db4771bd7477e9c0a35d8a4717378300ae4a149e8a2a0',
    'c6bdaed90cfd2b0cba41fa0b5596b41bceffdb3917ec81422f6010f67cf6fbd9', '5066c8b8f0c5adc1d9f15f8e443a86ca8799263507075d7e35457957069ad2df',
    'c7f10c9196a21d18deb2177d600da24d2769d9375de01a67dfdd56b335cd942f'],
  gate: 'f9de463f4b6a53fda81db4771bd7477e9c0a35d8a4717378300ae4a149e8a2a0',
  engagements: '5066c8b8f0c5adc1d9f15f8e443a86ca8799263507075d7e35457957069ad2df',
  avgViewDuration: 'c16b99e45b827320bd5aa5722f31db4dc046aa9a22c4c010078e98eba8ed1ac5',
  videoViews: 'c6bdaed90cfd2b0cba41fa0b5596b41bceffdb3917ec81422f6010f67cf6fbd9',
  videos: '8c3612197bb27aae326b41162ceb0357f3f5adbac2ea181d5ad60dd175c10ceb',
}
