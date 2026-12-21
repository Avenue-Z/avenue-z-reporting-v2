// lib/organic-social/youtube/gate.test.ts
// The YouTube contract gate (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.7 and 5): every Dash answer and
// every built value checked against the contract, a violation logged without a brand id or a value, then thrown.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { dashClientFor, getReportsData, getContent } = vi.hoisted(() => ({ dashClientFor: vi.fn(), getReportsData: vi.fn(), getContent: vi.fn() }))
vi.mock('../base', async (importOriginal) => ({ ...(await importOriginal<typeof import('../base')>()), dashClientFor }))

import { DashApiError, DashAuthError, DashTimeoutError } from '@/lib/dash-social/client'
import { OUTPUTS, moreStats } from './contract'
import { YoutubeContractError, assertYoutubeAnswer, assertYoutubeOutput, logYoutubeFailure, youtubeMonthGateParams, youtubeMonthProofParams } from './gate'
import { getFollowerGraph } from '../followers'
import { getEngagementTrend } from '../trends'
import { getOutlineKpis } from '../outline-headlines'
import { getChannelDailyGraph } from './graphs'
import { getYoutubeVideoAnswer } from './videos'

const BRAND = 4242
const RANGE = 'custom:2026-11-01,2026-11-30'
const VIEWS_REQ = { brandId: BRAND, startDate: '2026-11-01', endDate: '2026-11-30', metrics: ['VIEWS'] }
let err: ReturnType<typeof vi.spyOn>
let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  err = vi.spyOn(console, 'error').mockImplementation(() => {})
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  getReportsData.mockReset(); getContent.mockReset(); dashClientFor.mockReset()
  dashClientFor.mockResolvedValue({ client: { getReportsData, getContent }, brandId: BRAND, channels: ['INSTAGRAM', 'YOUTUBE'] })
})
afterEach(() => { err.mockRestore(); warn.mockRestore() })
const TILE_METRICS = ['SUBSCRIBERS_TOTAL', 'SUBSCRIBERS_NET_NEW', 'AVG_VIEW_DURATION', 'ENGAGEMENTS', 'ESTIMATED_SECONDS_WATCHED', 'VIEWS',
  'TOTAL_VIDEO_VIEWS', 'TOTAL_AVG_VIEW_DURATION', 'TOTAL_AVG_VIEW_PERCENTAGE', 'TOTAL_ESTIMATED_SECONDS_WATCHED', 'TOTAL_ENGAGEMENTS', 'TOTAL_LIKES',
  'TOTAL_DISLIKES', 'TOTAL_COMMENTS', 'TOTAL_SHARES', 'TOTAL_VIDEOS_ADDED_TO_PLAYLIST']
const logged = () => [...err.mock.calls, ...warn.mock.calls].map((c) => c.join(' ')).join('\n')

describe('assertYoutubeAnswer', () => {
  test('a broken rule logs element, field and rule (no brand id, no value) and throws YoutubeContractError', () => {
    const bad = { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': -98765 } } } } }
    let thrown: unknown
    try { assertYoutubeAnswer('graph', bad, VIEWS_REQ, { slug: 'apfm', part: 'video-views' }) } catch (e) { thrown = e }
    expect(thrown).toBeInstanceOf(YoutubeContractError)
    expect(thrown).toMatchObject({ element: 'G3', field: 'VIEWS', rule: 'min' })
    expect(logged()).toBe('[organic-social] youtube contract violation slug=apfm part=video-views element=G3 field=VIEWS rule=min')
    expect(logged()).not.toContain('98765')
  })
  test('a good answer passes silently', () => {
    assertYoutubeAnswer('graph', { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': 3 } } } } }, VIEWS_REQ, { slug: 's', part: 'p' })
    expect(err).not.toHaveBeenCalled()
  })
})

describe('assertYoutubeOutput', () => {
  test('OUTPUTS holds exactly the three drawn values', () => {
    expect(Object.keys(OUTPUTS).sort()).toEqual(['graphs', 'tiles', 'videos'])
  })
  test('an undefined optional key is absent, not a wrong kind; an extra key fails', () => {
    assertYoutubeOutput('tiles', { key: 'a', label: 'A', value: 1, format: 'number', delta: undefined }, { slug: 's', part: 'tiles' })
    expect(() => assertYoutubeOutput('tiles', { key: 'a', label: 'A', value: 1, format: 'number', extra: 1 }, { slug: 's', part: 'tiles' }))
      .toThrow(YoutubeContractError)
  })
})

describe('logYoutubeFailure', () => {
  test('the status from the leading digits, never the message (it holds the URL with the brand id)', () => {
    logYoutubeFailure(new DashApiError(`404 at https://dash.example/reports?brand_ids=${BRAND}`), { slug: 'apfm', part: 'tiles' })
    logYoutubeFailure(new DashAuthError(`403 from https://dash.example/reports?brand_ids=${BRAND}`), { slug: 'apfm', part: 'tiles' })
    logYoutubeFailure(new DashTimeoutError(), { slug: 'apfm', part: 'posts' })
    logYoutubeFailure(new YoutubeContractError('V1', 'data.content', 'required'), { slug: 'apfm', part: 'posts' })
    logYoutubeFailure(new Error(`boom ${BRAND}`), { slug: 'apfm', part: 'posts' })
    expect(err.mock.calls.map((c) => c.join(' '))).toEqual([
      '[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=tiles status=404',
      '[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=tiles status=403',
      '[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=posts status=timeout',
      '[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=posts status=contract',
      '[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=posts status=error',
    ])
    expect(logged()).not.toContain(String(BRAND))
  })
})

describe('youtubeMonthGateParams', () => {
  test("exactly the request the net new graph sends for that month", async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { '2026-11-30': 2 } } } } })
    await getFollowerGraph('gate-1', RANGE, 'YOUTUBE', 'netNewFollowers', 'utc')
    expect(youtubeMonthGateParams(BRAND, '2026-11-30')).toEqual(getReportsData.mock.calls[0][0])
    expect(youtubeMonthGateParams(BRAND, '2026-02-28').endDate).toBe('2026-02-28')
  })
  // PR 779 review: the tiles and the video list wait for these two graphs, so their keys must be the ones the graphs store.
  test('the proof graphs: exactly the requests the Video Views and Engagements graphs send for that month', async () => {
    getReportsData.mockImplementation(async (p: { metrics: string[] }) => ({ data: { metrics: { [p.metrics[0]]: { ALL_CHANNELS: { '2026-11-30': 2 } } } } }))
    await getChannelDailyGraph('gate-2', RANGE, 'YOUTUBE', 'VIEWS')
    await getEngagementTrend('gate-2', RANGE, 'YOUTUBE', 'utc')
    expect(youtubeMonthProofParams(BRAND, '2026-11-30')).toEqual(getReportsData.mock.calls.map((c) => c[0]))
  })
})

describe('the YouTube getters run every answer and every built value through the gate', () => {
  const failsWith = async (p: Promise<unknown>, part: string) => {
    await expect(p).rejects.toBeInstanceOf(YoutubeContractError)
    expect(logged()).toContain(`youtube part failed slug=`)
    expect(logged()).toContain(`part=${part} status=contract`)
    expect(logged()).not.toContain(String(BRAND))
  }
  test('extra daily graph: a negative view count', async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': -1 } } } } })
    await failsWith(getChannelDailyGraph('g-1', RANGE, 'YOUTUBE', 'VIEWS'), 'video-views')
  })
  test('net new graph and engagements graph on YouTube', async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { 'bad-day': 1 } } } } })
    await failsWith(getFollowerGraph('g-2', RANGE, 'YOUTUBE', 'netNewFollowers', 'utc'), 'followers')
    getReportsData.mockResolvedValue({ data: { metrics: { ENGAGEMENTS: { ALL_CHANNELS: { '2026-11-01': '3' } } } } })
    await failsWith(getEngagementTrend('g-3', RANGE, 'YOUTUBE', 'utc'), 'engagements')
  })
  test('a day of negative engagements is drawn, not an error card', async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { ENGAGEMENTS: { ALL_CHANNELS: { '2026-11-01': 4, '2026-11-02': -3 } } } } })
    expect((await getEngagementTrend('g-5', RANGE, 'YOUTUBE', 'utc')).points).toEqual([{ date: '2026-11-01', YouTube: 4 }, { date: '2026-11-02', YouTube: -3 }])
    expect(err).not.toHaveBeenCalled()
  })
  test('every graph getter: a metric left out, a renamed series and a day outside the month are each a violation', async () => {
    const graphs: [string, string, (slug: string) => Promise<unknown>][] = [
      ['SUBSCRIBERS_NET_NEW', 'followers', (s) => getFollowerGraph(s, RANGE, 'YOUTUBE', 'netNewFollowers', 'utc')],
      ['ENGAGEMENTS', 'engagements', (s) => getEngagementTrend(s, RANGE, 'YOUTUBE', 'utc')],
      ['VIEWS', 'video-views', (s) => getChannelDailyGraph(s, RANGE, 'YOUTUBE', 'VIEWS')],
      // Not drawn since 2026-12-16, so it has no chart name left to log. Its rule stays in the contract.
      ['AVG_VIEW_DURATION', 'AVG_VIEW_DURATION', (s) => getChannelDailyGraph(s, RANGE, 'YOUTUBE', 'AVG_VIEW_DURATION')],
    ]
    for (const [metric, part, run] of graphs) {
      const answers = { out: {}, renamed: { [metric]: { YOUTUBE: { '2026-11-01': 1 } } }, outside: { [metric]: { ALL_CHANNELS: { '2026-12-01': 1 } } } }
      for (const [name, metrics] of Object.entries(answers)) {
        getReportsData.mockResolvedValue({ data: { metrics } })
        await failsWith(run(`${metric}-${name}`), part)
      }
    }
  })
  // The old follower graph asks for the subscriber total, which the tab never draws as a graph.
  test('a graph metric outside the contract is refused', async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { SUBSCRIBERS_TOTAL: { ALL_CHANNELS: { '2026-11-01': 5 } } } } })
    await failsWith(getFollowerGraph('g-6', RANGE, 'YOUTUBE'), 'followers')
  })
  test('tiles: the entry of the brand asked for is the one checked and drawn', async () => {
    const entry = (value: number) => ({ data_type: 'BRAND', metrics: Object.fromEntries(TILE_METRICS.map((m) => [m, { value, context: null }])) })
    getReportsData.mockResolvedValue({ data: { 1: entry(5), [BRAND]: { ...entry(5), metrics: { ...entry(5).metrics, VIEWS: { value: -5, context: null } } } } })
    await failsWith(getOutlineKpis('t-3', RANGE, null, 'YOUTUBE'), 'tiles')
  })
  test('the same graphs on Instagram are not gated', async () => {
    getReportsData.mockResolvedValue({ data: { metrics: { NET_NEW_FOLLOWERS: { ALL_CHANNELS: { '2026-11-01': -4 } } } } })
    const s = await getFollowerGraph('g-4', RANGE, 'INSTAGRAM', 'netNewFollowers', 'utc')
    expect(s.points).toEqual([{ date: '2026-11-01', Instagram: -4 }])
  })
  test('videos: a post without its youtube object', async () => {
    getContent.mockResolvedValue({ data: { content: [{ id: 1, source: 'YOUTUBE', source_created_at: '2026-11-03T00:00:00Z' }] } })
    await failsWith(getYoutubeVideoAnswer('v-1', RANGE), 'posts')
  })
  test('videos: a post with no id fails the built-value check', async () => {
    const yt = Object.fromEntries([['views', 1], ['engagements', 1], ['avg_view_duration', 1], ['duration', 1], ['is_short', false], ['caption', 'c'], ['youtube_link', null],
      ...moreStats().map((e) => [e.source.field!.replace('youtube.', ''), null])])
    getContent.mockResolvedValue({ data: { content: [{ id: 0, source_created_at: '2026-11-03T00:00:00Z', youtube: yt }], [BRAND]: { name: 'B', avatar: null } } })
    await expect(getYoutubeVideoAnswer('v-2', RANGE)).rejects.toBeInstanceOf(YoutubeContractError)
  })
  test('tiles: a missing metric is a contract violation on YouTube', async () => {
    getReportsData.mockResolvedValue({ data: { [BRAND]: { data_type: 'BRAND', metrics: {} } } })
    await failsWith(getOutlineKpis('t-1', RANGE, null, 'YOUTUBE'), 'tiles')
  })
  test('tiles: a good answer builds and passes the output check', async () => {
    const metrics = Object.fromEntries(TILE_METRICS.map((m) => [m, { value: 5, context: null }]))
    getReportsData.mockResolvedValue({ data: { [BRAND]: { data_type: 'BRAND', metrics } } })
    const k = await getOutlineKpis('t-2', RANGE, null, 'YOUTUBE')
    expect(Object.keys(k.kpis).length).toBeGreaterThan(10)
    expect(err).not.toHaveBeenCalled()
  })
  test('a 4xx from Dash logs through the failure line, no brand id', async () => {
    getContent.mockRejectedValue(new DashApiError(`400 at https://dash.example/x?brand_ids=${BRAND}`))
    await expect(getYoutubeVideoAnswer('v-3', RANGE)).rejects.toBeInstanceOf(DashApiError)
    expect(logged()).toContain('youtube part failed slug=v-3 channel=YOUTUBE part=posts status=400')
    expect(logged()).not.toContain(String(BRAND))
  })
})

test('More stats are in the video output check', () => {
  expect(OUTPUTS.videos.find((f) => f.name === 'more')!.fields!.map((f) => f.name)).toEqual(moreStats().map((e) => e.id))
})
