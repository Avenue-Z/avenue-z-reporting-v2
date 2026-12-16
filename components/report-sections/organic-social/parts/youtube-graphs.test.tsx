// The YouTube tab's four graphs in the kit (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.3 and 4.4): the
// follower part draws net new, avg view duration and video views, each in its own kit card with its own notes, hides and
// analysis box; the engagement part draws engagements. Every other channel's graphs are unchanged.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return { ...actual, ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => cloneElement(children, { width: 800, height: 300 }) }
})
const { charts } = vi.hoisted(() => ({ charts: [] as Record<string, unknown>[] }))
vi.mock('@/components/charts/line-chart', async () => {
  const actual = await vi.importActual<typeof import('@/components/charts/line-chart')>('@/components/charts/line-chart')
  return { ...actual, LineChart: (p: Parameters<typeof actual.LineChart>[0]) => { charts.push(p as unknown as Record<string, unknown>); return <actual.LineChart {...p} /> } }
})
vi.mock('@/lib/organic-social/followers', () => import('./__mocks__/followers'))
vi.mock('@/lib/organic-social/trends', () => import('./__mocks__/trends'))
const { getChannelDailyGraph } = vi.hoisted(() => ({ getChannelDailyGraph: vi.fn() }))
vi.mock('@/lib/organic-social/youtube/graphs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/organic-social/youtube/graphs')>()), getChannelDailyGraph,
}))
const { graphPosts } = vi.hoisted(() => ({ graphPosts: vi.fn() }))
vi.mock('@/lib/organic-social/graph-posts', () => ({ graphPosts }))
const { getAnnotationHides } = vi.hoisted(() => ({ getAnnotationHides: vi.fn(async () => new Set<string>()) }))
vi.mock('@/lib/organic-social/annotation-hides/select', () => ({ getAnnotationHides }))
const { getChartNotes } = vi.hoisted(() => ({ getChartNotes: vi.fn(async () => [] as unknown[]) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ id: 'client-uuid', slug: 'fixture-client', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } } })),
  getCommentaryForViewPrefix: vi.fn(async () => []),
}))
vi.mock('../social-listening/analysis', () => ({ SlAnalysis: (p: { viewKey: string }) => <div data-box={p.viewKey} /> }))
vi.mock('@/app/actions/organic-social', () => ({ setAnnotationHiddenAction: vi.fn(async () => ({ ok: true })) }))

import { getFollowerGraph } from '@/lib/organic-social/followers'
import { getEngagementTrend } from '@/lib/organic-social/trends'
import { hideKey } from '@/lib/organic-social/annotation-hides/apply'
import type { TrendSeries } from '@/lib/organic-social/types'
import { FollowerSectionV2 } from './follower-graph'
import { engagementTrendV3, followerGraphV3 } from './trends-kit'
import { FollowerGraph } from '../follower-graph'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import kit from '../design/kit.module.css'

const NOV = { ...FIXTURE_ORGANIC_SOCIAL_CTX, dateRange: 'custom:2026-11-01,2026-11-30', channel: 'YOUTUBE' as const,
  role: 'INTERNAL_ADMIN', email: 'thomas@avenuez.com', chartBoxes: { role: 'INTERNAL_ADMIN', email: 'thomas@avenuez.com', preview: false } }
const series = (label: string, values: Record<string, number>): TrendSeries => ({ channels: [label], points: Object.entries(values).map(([date, v]) => ({ date, [label]: v })) })
const NET_NEW = series('YouTube', { '2026-11-03': 4, '2026-11-09': 12, '2026-11-18': 7 })
const DURATION = series('YouTube', { '2026-11-03': 42.5, '2026-11-09': 30, '2026-11-18': 125.4 })
const VIEWS = series('YouTube', { '2026-11-03': 900, '2026-11-09': 1200, '2026-11-18': 300 })

const r = { id: 'x', version: 0, label: 'x' } as never
const kitDraw = async (v: { render: (c: never, r: never) => ReactNode }, ctx: object) => {
  const k = (v.render(ctx as never, r) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>).props.children
  return render(<>{await (k.type as (p: object) => Promise<ReactNode>)(k.props)}</>).container
}
const titles = (el: HTMLElement) => [...el.querySelectorAll(`.${kit.card} h2`)].map((h) => h.textContent)
const boxes = (el: HTMLElement) => [...el.querySelectorAll('[data-box]')].map((b) => b.getAttribute('data-box'))
const labelsOf = (i: number) => ((charts[i].callouts as { label: string }[] | undefined) ?? []).map((c) => c.label)

beforeEach(() => {
  vi.clearAllMocks()
  charts.length = 0
  vi.mocked(getFollowerGraph).mockResolvedValue(NET_NEW as never)
  vi.mocked(getEngagementTrend).mockResolvedValue(series('YouTube', { '2026-11-03': 16, '2026-11-09': 8 }) as never)
  getChannelDailyGraph.mockImplementation(async (_s: string, _d: string, _c: string, metric: string) => (metric === 'AVG_VIEW_DURATION' ? DURATION : VIEWS))
  graphPosts.mockResolvedValue([])
})

describe('the YouTube follower part', () => {
  test('three kit cards with the outline titles, each followed by its own analysis box', async () => {
    const el = await kitDraw(followerGraphV3, NOV)
    expect(titles(el)).toEqual(['YouTube Subscribers Net New Over Time', 'YouTube Avg. View Duration Over Time', 'YouTube Video Views Over Time'])
    expect(boxes(el)).toEqual(['organic-social:chart:youtube:followers', 'organic-social:chart:youtube:avg-view-duration', 'organic-social:chart:youtube:video-views'])
    expect(getFollowerGraph).toHaveBeenCalledWith('fixture-client', NOV.dateRange, 'YOUTUBE', 'netNewFollowers', 'utc')
    expect(getChannelDailyGraph.mock.calls.map((c) => c.slice(2))).toEqual([['YOUTUBE', 'AVG_VIEW_DURATION'], ['YOUTUBE', 'VIEWS']])
  })
  test('the duration graph formats its axis, hover and peak labels as durations; the others are unchanged', async () => {
    await kitDraw(followerGraphV3, NOV)
    expect(charts).toHaveLength(3)
    expect(charts[1].valueFormat).toBe('duration')
    expect('valueFormat' in charts[0] && charts[0].valueFormat !== undefined).toBe(false)
    expect('valueFormat' in charts[2] && charts[2].valueFormat !== undefined).toBe(false)
    expect(labelsOf(0)).toEqual(['11/9 | +12 Subscribers', '11/18 | +7 Subscribers'])
    expect(labelsOf(1)).toEqual(['11/3 | 42.5s Avg. View Duration', '11/18 | 2m:5s Avg. View Duration'])
    expect(labelsOf(2)).toEqual(['11/3 | 900 Views', '11/9 | 1,200 Views'])
  })
  test('each graph takes its own hides: a hide on the duration graph mutes that graph only', async () => {
    getAnnotationHides.mockResolvedValue(new Set([hideKey('avg-view-duration', '2026-11-18')]))
    await kitDraw(followerGraphV3, NOV)
    const muted = (i: number) => ((charts[i].callouts as { x: string; muted: boolean }[]) ?? []).filter((c) => c.muted).map((c) => c.x)
    expect(muted(1)).toEqual(['2026-11-18'])
    expect(muted(0)).toEqual([])
    expect(muted(2)).toEqual([])
  })
  test('a failed extra graph shows its own fallback card; the others still draw', async () => {
    getChannelDailyGraph.mockImplementation(async (_s: string, _d: string, _c: string, metric: string) => { if (metric === 'VIEWS') throw new Error('503'); return DURATION })
    const el = await kitDraw(followerGraphV3, NOV)
    expect(titles(el)).toEqual(['YouTube Subscribers Net New Over Time', 'YouTube Avg. View Duration Over Time'])
    expect(el.textContent).toContain("Couldn't load this section.")
  })
})

describe('the YouTube engagement part', () => {
  test('titled from the outline, with its box', async () => {
    const el = await kitDraw(engagementTrendV3, NOV)
    expect(titles(el)).toEqual(['YouTube Engagements Over Time'])
    expect(boxes(el)).toEqual(['organic-social:chart:youtube:engagements'])
    expect(labelsOf(0)).toEqual(['11/3 | 16 Engagements', '11/9 | 8 Engagements'])
  })
})

describe('every other channel is unchanged', () => {
  test('Instagram: one FollowerGraph titled as today, no extra request', async () => {
    vi.mocked(getFollowerGraph).mockResolvedValue(series('Instagram', { '2026-11-03': 4 }) as never)
    const out = await FollowerSectionV2({ ...NOV, channel: 'INSTAGRAM' }) as ReactElement<{ title: string }>
    expect(out.type).toBe(FollowerGraph)
    expect(out.props.title).toBe('Instagram Follower Growth Graph')
    expect(getChannelDailyGraph).not.toHaveBeenCalled()
  })
  test('Instagram engagement graph keeps its title', async () => {
    vi.mocked(getEngagementTrend).mockResolvedValue(series('Instagram', { '2026-11-03': 4 }) as never)
    const el = await kitDraw(engagementTrendV3, { ...NOV, channel: 'INSTAGRAM' })
    expect(titles(el)).toEqual(['Instagram Engagement Graph'])
  })
})
