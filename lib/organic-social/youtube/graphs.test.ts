// lib/organic-social/youtube/graphs.test.ts
// Spec 4.4: one DAILY GRAPH request per YouTube graph over the UTC month; an unreported day is a gap, never a filled 0.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const { dashClientFor, getGraphData } = vi.hoisted(() => ({ dashClientFor: vi.fn(), getGraphData: vi.fn() }))
vi.mock('../base', async (importOriginal) => ({ ...(await importOriginal<typeof import('../base')>()), dashClientFor }))
vi.mock('../graph-guard', () => ({ getGraphData }))

import { buildTrendSeries } from '../trend-series'
import { getFollowerGraph } from '../followers'
import { getEngagementTrend } from '../trends'
import { EXTRA_DAILY_GRAPHS, channelGraphTitle, getChannelDailyGraph } from './graphs'

const answer = (metric: string, daily: Record<string, number | null>) => ({ data: { metrics: { [metric]: { ALL_CHANNELS: daily } } } })

beforeEach(() => {
  dashClientFor.mockReset(); getGraphData.mockReset()
  dashClientFor.mockResolvedValue({ client: {}, brandId: 7, channels: ['INSTAGRAM', 'YOUTUBE'] })
})

describe("gapFill 'skip'", () => {
  test('a null day and an absent day both give no point; reported values keep their days', () => {
    const s = buildTrendSeries([{ label: 'YouTube', daily: { '2026-11-01': 3, '2026-11-02': null, '2026-11-04': 0, '2026-11-05': -2 } }], { gapFill: 'skip' })
    expect(s.points).toEqual([{ date: '2026-11-01', YouTube: 3 }, { date: '2026-11-04', YouTube: 0 }, { date: '2026-11-05', YouTube: -2 }])
  })
  test("'zero' still fills a null day with 0 (every other channel's flow graphs)", () => {
    const s = buildTrendSeries([{ label: 'Instagram', daily: { '2026-11-01': 3, '2026-11-02': null } }])
    expect(s.points.map((p) => p.Instagram)).toEqual([3, 0])
  })
})

describe('the YouTube graphs skip unreported days, every other channel is unchanged', () => {
  test('net new subscribers: SUBSCRIBERS_NET_NEW, UTC month, a null day is a gap', async () => {
    getGraphData.mockResolvedValue(answer('SUBSCRIBERS_NET_NEW', { '2026-11-01': 4, '2026-11-02': null }))
    const s = await getFollowerGraph('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'netNewFollowers', 'utc')
    expect(getGraphData.mock.calls[0][1]).toMatchObject({ channels: ['YOUTUBE'], metrics: ['SUBSCRIBERS_NET_NEW'], reportType: 'GRAPH', timeScale: 'DAILY', startDate: '2026-11-01', endDate: '2026-11-30' })
    expect(s).toEqual({ channels: ['YouTube'], points: [{ date: '2026-11-01', YouTube: 4 }] })
  })
  test('engagements: ENGAGEMENTS, a null day is a gap', async () => {
    getGraphData.mockResolvedValue(answer('ENGAGEMENTS', { '2026-11-01': null, '2026-11-02': 9 }))
    const s = await getEngagementTrend('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'utc')
    expect(getGraphData.mock.calls[0][1]).toMatchObject({ metrics: ['ENGAGEMENTS'] })
    expect(s.points).toEqual([{ date: '2026-11-02', YouTube: 9 }])
  })
  test('Instagram net new still fills a null day with 0', async () => {
    getGraphData.mockResolvedValue(answer('NET_NEW_FOLLOWERS', { '2026-11-01': 4, '2026-11-02': null }))
    const s = await getFollowerGraph('c', 'custom:2026-11-01,2026-11-30', 'INSTAGRAM', 'netNewFollowers', 'utc')
    expect(s.points.map((p) => p.Instagram)).toEqual([4, 0])
  })
})

describe('getChannelDailyGraph', () => {
  test('one DAILY GRAPH request for the metric, UTC month, the channel alone, gaps kept', async () => {
    getGraphData.mockResolvedValue(answer('AVG_VIEW_DURATION', { '2026-11-01': 42.5, '2026-11-03': null }))
    const s = await getChannelDailyGraph('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'AVG_VIEW_DURATION')
    expect(getGraphData).toHaveBeenCalledTimes(1)
    expect(getGraphData.mock.calls[0][1]).toEqual({ brandId: 7, channels: ['YOUTUBE'], reportType: 'GRAPH', timeScale: 'DAILY',
      metrics: ['AVG_VIEW_DURATION'], startDate: '2026-11-01', endDate: '2026-11-30' })
    expect(s).toEqual({ channels: ['YouTube'], points: [{ date: '2026-11-01', YouTube: 42.5 }] })
  })
  // PR 779 review: a metric left out used to draw as a quiet month with nothing logged. gate.test.ts covers that it now fails.
  test('a metric with no reported day is an empty series, not an error', async () => {
    getGraphData.mockResolvedValue(answer('VIEWS', {}))
    expect(await getChannelDailyGraph('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'VIEWS')).toEqual({ channels: ['YouTube'], points: [] })
  })
  test('a channel outside the allowlist throws, as every scoped getter does', async () => {
    dashClientFor.mockResolvedValue({ client: {}, brandId: 7, channels: ['INSTAGRAM'] })
    await expect(getChannelDailyGraph('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'VIEWS')).rejects.toThrow()
  })
  test('a failed request throws (the part shows its fallback card)', async () => {
    getGraphData.mockRejectedValue(new Error('503'))
    await expect(getChannelDailyGraph('c', 'custom:2026-11-01,2026-11-30', 'YOUTUBE', 'VIEWS')).rejects.toThrow('503')
  })
})

test('the extra graphs and titles come from the contract, YouTube only', () => {
  expect(EXTRA_DAILY_GRAPHS.YOUTUBE).toEqual([
    { chart: 'avg-view-duration', metric: 'AVG_VIEW_DURATION', title: 'Avg. View Duration Over Time', format: 'duration' },
    { chart: 'video-views', metric: 'VIEWS', title: 'Video Views Over Time', format: 'number' },
  ])
  expect(Object.keys(EXTRA_DAILY_GRAPHS)).toEqual(['YOUTUBE'])
  expect(channelGraphTitle('YOUTUBE', 'followers')).toBe('YouTube Subscribers Net New Over Time')
  expect(channelGraphTitle('YOUTUBE', 'engagements')).toBe('YouTube Engagements Over Time')
  expect(channelGraphTitle('INSTAGRAM', 'followers')).toBeNull()
})
