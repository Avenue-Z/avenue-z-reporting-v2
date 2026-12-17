// The YouTube tab against its outline (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 2a, 4.3 and 5): APFM's
// pinned parts, in APFM's order, through the real part registry and the real getters, on a recording Dash client that
// answers with synthetic data. Every outline element Jasmine kept is on the page, in contract order, with its value; nothing
// else is, the five she removed on 2026-12-16 included. The commentary and recommendations boxes are the shared header every tab draws and are not part of it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import { Suspense, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement: clone } = await import('react')
  return { ...actual, ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) => clone(children, { width: 800, height: 300 }) }
})
const { getClientBySlug, readLock, writeLock } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(),
  readLock: vi.fn(async (_c: string, _k: string): Promise<{ response: unknown } | null> => null),
  writeLock: vi.fn(async (_c: string, _k: string, _p: string, response: unknown): Promise<unknown> => response),
}))
vi.mock('@/lib/db/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/queries')>()),
  getClientBySlug, getCommentaryForViewPrefix: vi.fn(async () => []),
}))
vi.mock('@/lib/organic-social/response-lock-store', () => ({ readLock, writeLock }))
vi.mock('@/lib/organic-social/tile-sheets', () => ({ loadTileSheets: vi.fn(async () => null) }))
vi.mock('@/lib/organic-social/annotation-hides/select', () => ({ getAnnotationHides: vi.fn(async () => new Set<string>()) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes: vi.fn(async () => []) }))
vi.mock('./social-listening/analysis', () => ({ SlAnalysis: () => null }))
vi.mock('@/app/actions/organic-social', () => ({ setAnnotationHiddenAction: vi.fn(async () => ({ ok: true })) }))

import { DashApiError, DashSocialClient } from '@/lib/dash-social/client'
import type { ReportsDataParams } from '@/lib/dash-social/types'
import { ExportModeProvider } from '@/components/export/export-mode'
import { cardFields, drawnGraphs, drawnTiles, elementById, moreStats, tiles } from '@/lib/organic-social/youtube/contract'
import { getPlatformHeadlines } from '@/lib/organic-social/headlines'
import { getFollowerGraph } from '@/lib/organic-social/followers'
import { getEngagementTrend } from '@/lib/organic-social/trends'
import { fetchTopContent } from '@/lib/organic-social/top-content'
import { ORGANIC_SOCIAL_PARTS } from './parts/registry'
import { buildOrganicSocialCtx } from './ctx'
import kit from './design/kit.module.css'

const BRAND = 98765
const NOV = 'custom:2026-11-01,2026-11-30'
const OCT = 'custom:2026-10-01,2026-10-31'
type ContentParams = Parameters<DashSocialClient['getContent']>[0]
const APFM = {
  id: 'c1', slug: 'apfm',
  dashSocialConfig: { brandId: BRAND, channels: ['instagram', 'youtube'], designFrom: '2026-11', channelStartMonth: { youtube: '2026-11' }, reportingMonths: { firstMonth: '2026-10' } },
}
/** APFM's platform tab, spec 4.3: ytd-review@5, platform-headlines@4, follower-graph@3, engagement-trend@3,
 *  engagement-breakdown@2, top-content@4. */
const ORDER: [string, number][] = [['ytd-review', 5], ['platform-headlines', 4], ['follower-graph', 3], ['engagement-trend', 3], ['engagement-breakdown', 2], ['top-content', 4]]

const MORE = {
  card_click_rate: 0.034, card_clicks: 12, card_impressions: 1500, card_teaser_click_rate: 0.005, card_teaser_clicks: 3,
  card_teaser_impressions: 640, subscribers_gained: 21, subscribers_lost: 2, est_seconds_watched: 3725, est_premium_seconds_watched: 45,
  likes: 88, dislikes: 1, premium_views: 17, comments: 6, shares: 4, videos_added_to_playlist: 5, avg_view_percentage: 0.4567,
}
const MORE_TEXT = ['3.40%', '12', '1,500', '0.50%', '3', '640', '21', '2', '1h:2m', '45s', '88', '1', '17', '6', '4', '5', '45.67%']
const video = (id: number, views: number, short: boolean, length: number) => ({
  id, source: 'YOUTUBE', type: 'VIDEO', source_created_at: '2026-11-03T23:30:00', // as Dash sends it: UTC, no offset
  image: { sizes: { medium_square: { url: `https://cdn.example.com/m${id}.jpg` }, original: { url: `https://cdn.example.com/o${id}.jpg` } } },
  youtube: { views, engagements: views / 10, avg_view_duration: 30.5, duration: length, is_short: short, title: `Video ${id}`,
    caption: `Video ${id} caption`, youtube_link: `https://youtube.com/watch?v=${id}`, ...MORE },
})
const CONTENT = { data: { content: [video(1, 900, true, 31), video(2, 40, false, 3725)], [String(BRAND)]: { name: 'APFM Channel', avatar: 'https://cdn.example.com/avatar.jpg', data_type: 'BRAND' } } }

let requests: (ReportsDataParams | ContentParams)[]
let failWhen: (p: ReportsDataParams | ContentParams) => boolean

beforeEach(() => {
  process.env.DASH_API_TOKEN = 'test-token'
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-20T15:00:00Z'))
  requests = []; failWhen = () => false
  getClientBySlug.mockResolvedValue(APFM)
  readLock.mockReset(); readLock.mockResolvedValue(null); writeLock.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(DashSocialClient.prototype, 'getReportsData').mockImplementation(async (p) => {
    requests.push(p)
    if (failWhen(p)) throw new DashApiError(`400 at https://dash.example/reports?brand_id=${BRAND}`)
    if (p.reportType === 'GRAPH') return { data: { metrics: Object.fromEntries(p.metrics.map((m) => [m, { ALL_CHANNELS: { '2026-11-03': 4, '2026-11-09': 12, '2026-11-30': 7 } }])) } } as never
    return { data: { [BRAND]: { data_type: 'BRAND', metrics: Object.fromEntries(p.metrics.map((m, i) => [m, { value: 100 + i, context: 90 + i, context_change: null }])) } } } as never
  })
  vi.spyOn(DashSocialClient.prototype, 'getContent').mockImplementation(async (p) => {
    requests.push(p)
    if (failWhen(p)) throw new DashApiError(`400 at https://dash.example/content?brand_id=${BRAND}`)
    return (p.channel === 'YOUTUBE' ? CONTENT : { data: { content: [] } }) as never
  })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

/** The tree as the server sends it: Suspense opened and every async server component awaited, at any depth. */
async function resolveDeep(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveDeep))
  if (!isValidElement(node)) return node
  const el = node as ReactElement<Record<string, unknown>>
  if (el.type === Suspense) return resolveDeep(el.props.children as ReactNode)
  if (typeof el.type === 'function' && el.type.constructor.name === 'AsyncFunction') {
    return resolveDeep(await (el.type as (p: unknown) => Promise<ReactNode>)(el.props))
  }
  const props: Record<string, unknown> = {}
  for (const k of ['children', 'card']) if (el.props[k] !== undefined) props[k] = await resolveDeep(el.props[k] as ReactNode)
  const box = el.props.box
  if (box && typeof box === 'object' && 'node' in box) props.box = { ...box, node: await resolveDeep((box as { node: ReactNode }).node) }
  return Object.keys(props).length ? cloneElement(el, props) : el
}

async function drawTab(opts: { exporting?: boolean } = {}) {
  const ctx = { ...buildOrganicSocialCtx({ clientSlug: 'apfm', dateRange: NOV, compareRange: OCT, channel: 'YOUTUBE', role: 'CLIENT_VIEWER' }) }
  const r = { id: 'x', version: 0, label: 'x' } as never
  const parts = await Promise.all(ORDER.map(async ([id, v], i) => <div key={i} data-part={id}>{await resolveDeep(ORGANIC_SOCIAL_PARTS[id][v].render(ctx as never, r))}</div>))
  const tree = <>{parts}</>
  return render(opts.exporting ? <ExportModeProvider>{tree}</ExportModeProvider> : tree).container
}

const text = (els: Iterable<Element>) => [...els].map((e) => e.textContent?.trim() ?? '')
const part = (el: HTMLElement, id: string) => el.querySelector(`[data-part="${id}"]`) as HTMLElement
const tileTitles = (el: HTMLElement) => text(el.querySelectorAll(`.${kit.kpi} .${kit.t}`))
const ERROR = "Couldn't load this section."
const EMPTY = 'No data for this period.'

describe('every outline element she kept, in contract order, and nothing else', () => {
  test('the twelve tiles: four under Data, eight under the Posts label', async () => {
    const el = await drawTab()
    expect(text(el.querySelectorAll('h3'))).toEqual(['Data', 'Posts Published During Reporting Period'])
    expect(tileTitles(part(el, 'platform-headlines'))).toEqual(drawnTiles('data').map((e) => e.label))
    expect(tileTitles(part(el, 'engagement-breakdown'))).toEqual(drawnTiles('posts').map((e) => e.label))
    expect(tileTitles(el)).toEqual([...drawnTiles('data'), ...drawnTiles('posts')].map((e) => e.label))
    expect(part(el, 'ytd-review').textContent).toBe('')
  })

  // Her words, 2026-12-16, written out here so that this does not lean on the contract's flags.
  test('what she removed is gone, and what shares its name elsewhere stays', async () => {
    const el = await drawTab()
    for (const t of ['Avg. View Duration', 'Watch Time']) {
      expect(tileTitles(part(el, 'platform-headlines'))).not.toContain(t)
      expect(tileTitles(part(el, 'engagement-breakdown'))).toContain(t)
    }
    for (const t of ['Avg. Percentage Viewed', 'Dislikes']) {
      expect(tileTitles(el)).not.toContain(t)
      expect(text(el.querySelectorAll('[data-more] dt')).filter((x) => x === t)).toHaveLength(4) // the four cards' More stats
    }
    expect(text(el.querySelectorAll('h2'))).not.toContain('YouTube Avg. View Duration Over Time')
    expect(el.querySelectorAll(`.${kit.card} h2`)).toHaveLength(3)
  })

  test('the three graphs, then the two lists, are the only headings', async () => {
    const el = await drawTab()
    const graphTitles = drawnGraphs().map((e) => `YouTube ${e.label}`)
    expect(text(el.querySelectorAll(`.${kit.card} h2`))).toEqual(graphTitles)
    expect(text(el.querySelectorAll('[data-yt-list] h2'))).toEqual([elementById('V1').label, elementById('V2').label])
    expect(text(el.querySelectorAll('h2'))).toEqual([...graphTitles, elementById('V1').label, elementById('V2').label])
  })

  test('the lists keep Dash order: top is DESC, lowest is the tail reversed', async () => {
    const el = await drawTab()
    const ids = (list: Element) => [...list.querySelectorAll('[data-post-id]')].map((c) => c.getAttribute('data-post-id'))
    const [top, lowest] = [...el.querySelectorAll('[data-yt-list]')]
    expect(ids(top)).toEqual(['1', '2'])
    expect(ids(lowest)).toEqual(['2', '1'])
  })

  test('each card: C1 to C11 with their values, and only C8 to C10 as metrics', async () => {
    const el = await drawTab()
    const card = el.querySelector('[data-yt-list] [data-post-id="1"]') as HTMLElement
    const imgs = [...card.querySelectorAll('img')].map((i) => i.getAttribute('src'))
    expect(imgs).toContain('https://cdn.example.com/m1.jpg') // C1
    expect(imgs).toContain('https://cdn.example.com/avatar.jpg') // C5
    expect(card.textContent).toContain('0:31') // C2
    expect(card.querySelector('[aria-label="Short"]')).not.toBeNull() // C3
    expect(card.textContent).toContain('Nov 3, 2026 6:30 PM') // C4, New York
    expect(card.textContent).toContain('APFM Channel') // C6
    expect(card.textContent).toContain('Video 1 caption') // C7
    expect(card.querySelector('a[href="https://youtube.com/watch?v=1"]')).not.toBeNull() // C11
    const rows = [...card.querySelectorAll('[data-metric]')].map((m) => [...m.querySelectorAll('span')].map((s) => s.textContent))
    expect(rows).toEqual([['Avg. View Duration', '30.5s'], ['Engagements', '90'], ['Video Views', '900']]) // C8 to C10
    expect(rows.map((r) => r[0])).toEqual(cardFields().filter((e) => ['C8', 'C9', 'C10'].includes(e.id)).map((e) => e.label))
    const other = el.querySelector('[data-yt-list] [data-post-id="2"]') as HTMLElement
    expect(other.textContent).toContain('1:02:05')
    expect(other.querySelector('[aria-label="Video"]')).not.toBeNull()
  })

  test('More stats on every card: M1 to M17 in order with their values', async () => {
    const el = await drawTab()
    const cards = el.querySelectorAll('[data-yt-list] [data-post-id]')
    expect(cards).toHaveLength(4)
    for (const c of cards) {
      const rows = [...c.querySelectorAll('[data-more]')]
      expect(rows.map((r) => r.getAttribute('data-more'))).toEqual(moreStats().map((e) => e.id))
      expect(text(rows.map((r) => r.querySelector('dt')!))).toEqual(moreStats().map((e) => e.label))
      expect(text(rows.map((r) => r.querySelector('dd')!))).toEqual(MORE_TEXT)
    }
  })

  // The Data block and the Posts row each ask for the tiles; the requests are identical, so React.cache makes them one per
  // render on the server (it does not dedupe outside a server render, so this test sees each).
  test('the tab asks for one tiles answer, three graphs and one content answer, all YouTube', async () => {
    await drawTab()
    const reports = requests.filter((p): p is ReportsDataParams => 'reportType' in p)
    const tileReqs = reports.filter((p) => p.reportType === 'TOTAL_GROUPED_METRIC')
    expect(tileReqs).toHaveLength(2)
    expect(tileReqs[1]).toEqual(tileReqs[0])
    // All 16 still: the request is part of a stored month's key, and the last day's check reads two of the four not drawn.
    expect([...tileReqs[0].metrics].sort()).toEqual([...tiles('data'), ...tiles('posts')].map((e) => e.source.metric).sort())
    expect(reports.filter((p) => p.reportType === 'GRAPH').map((p) => p.metrics[0]).sort()).toEqual(drawnGraphs().map((e) => e.source.metric).sort())
    // The lists and the peak posts behind the graphs (graph-posts.ts) read the same YouTube answer: one per render on the server.
    const content = requests.filter((p) => 'channel' in p)
    expect(content.length).toBeGreaterThan(0)
    for (const c of content) expect(c).toEqual(content[0])
    expect(requests.every((p) => ('channels' in p ? p.channels : [(p as ContentParams).channel]).every((c: string) => c === 'YOUTUBE'))).toBe(true)
  })
})

test('Overview for a client naming YouTube sends no YouTube request', async () => {
  await Promise.all([
    getPlatformHeadlines('apfm', NOV, OCT, null),
    getFollowerGraph('apfm', NOV, null),
    getEngagementTrend('apfm', NOV, null),
    fetchTopContent('apfm', NOV, null),
  ])
  expect(requests.length).toBeGreaterThan(0)
  for (const p of requests) expect(JSON.stringify(p)).not.toContain('YOUTUBE')
})

describe('the PDF export', () => {
  test('each graph card, the Posts row and each row of cards are their own blocks; More stats print open', async () => {
    const el = await drawTab({ exporting: true })
    const blocks = [...el.querySelectorAll('[data-export-block]')]
    for (const t of drawnGraphs().map((e) => `YouTube ${e.label}`)) {
      // The whole graph, and inside it the chart alone (the pages break there only when the graph is taller than a page).
      const own = blocks.filter((b) => b.querySelector('h2')?.textContent === t && b.querySelectorAll('h2').length === 1)
      expect(own).toHaveLength(2)
      expect(own[0].querySelectorAll('ul[aria-label="Annotations"] > li').length).toBeGreaterThan(0)
      expect(own[1].querySelector('ul[aria-label="Annotations"]')).toBeNull()
    }
    const posts = blocks.find((b) => b.querySelector('h3')?.textContent === 'Posts Published During Reporting Period')!
    expect(tileTitles(posts as HTMLElement)).toEqual(drawnTiles('posts').map((e) => e.label))
    const rows = [...el.querySelectorAll('[data-yt-list] > [data-export-block]')]
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.querySelectorAll('[data-post-id]').length === 2)).toBe(true)
    const details = [...el.querySelectorAll('[data-yt-list] details')] as HTMLDetailsElement[]
    expect(details).toHaveLength(4)
    expect(details.every((d) => d.open)).toBe(true)
  })
})

describe('failure rows (spec section 5)', () => {
  const graphCards = (el: HTMLElement) => text(el.querySelectorAll(`.${kit.card} h2`))

  test('the tiles request fails: the Data block and the Posts row show the error card, the graphs and lists render', async () => {
    failWhen = (p) => 'reportType' in p && p.reportType === 'TOTAL_GROUPED_METRIC'
    const el = await drawTab()
    expect(part(el, 'platform-headlines').textContent).toContain(ERROR)
    expect(part(el, 'engagement-breakdown').textContent).toContain(ERROR)
    expect(tileTitles(el)).toEqual([])
    expect(graphCards(el)).toHaveLength(3)
    expect(el.querySelectorAll('[data-yt-list] [data-post-id]')).toHaveLength(4)
  })

  test('one graph fails: its card shows the error, the other two render', async () => {
    failWhen = (p) => 'reportType' in p && p.reportType === 'GRAPH' && p.metrics[0] === 'VIEWS'
    const el = await drawTab()
    expect(graphCards(el)).toEqual(drawnGraphs().filter((e) => e.id !== 'G3').map((e) => `YouTube ${e.label}`))
    expect(part(el, 'follower-graph').textContent).toContain(ERROR)
    expect(part(el, 'engagement-trend').textContent).not.toContain(ERROR)
  })

  test('the posts request fails: the lists show the error card, the tiles and graphs render', async () => {
    failWhen = (p) => 'channel' in p && p.channel === 'YOUTUBE'
    const el = await drawTab()
    expect(part(el, 'top-content').textContent).toContain(ERROR)
    expect(el.querySelectorAll('[data-yt-list]')).toHaveLength(0)
    expect(tileTitles(el)).toHaveLength(12)
    expect(graphCards(el)).toHaveLength(3)
  })

  // PR 779 review, round 2 (issue 786): the answers Dash gives a brand with no YouTube account, read 2026-12-15.
  test('no YouTube connected in Dash: the tiles show no data, the graphs and lists their empty state, no error card', async () => {
    const brand = { data_type: 'BRAND', name: 'APFM', avatar: null, disconnected_channels: ['YOUTUBE'], errors: ['platform_not_connected_for_report_channels'] }
    vi.mocked(DashSocialClient.prototype.getReportsData).mockImplementation(async (p) => (p.reportType === 'GRAPH'
      ? { data: { [BRAND]: brand } }
      : { data: { [BRAND]: { ...brand, metrics: Object.fromEntries(p.metrics.map((m) => [m, { YOUTUBE: { value: null, context: null, context_change: null } }])) } } }) as never)
    vi.mocked(DashSocialClient.prototype.getContent).mockResolvedValue({ data: { content: [], [String(BRAND)]: brand } } as never)
    const el = await drawTab()
    expect(el.textContent).not.toContain(ERROR)
    expect(tileTitles(el)).toEqual([])
    expect(part(el, 'platform-headlines').textContent).toContain(EMPTY)
    expect(part(el, 'engagement-breakdown').textContent).toContain(EMPTY)
    expect(graphCards(el)).toEqual(drawnGraphs().map((e) => `YouTube ${e.label}`))
    expect(part(el, 'follower-graph').textContent!.split(EMPTY)).toHaveLength(3)
    expect(part(el, 'engagement-trend').textContent!.split(EMPTY)).toHaveLength(2)
    expect(part(el, 'top-content').textContent!.split(EMPTY)).toHaveLength(3)
    expect(writeLock).not.toHaveBeenCalled()
    const warned = vi.mocked(console.warn).mock.calls.map((c) => c.map(String).join(' '))
    for (const p of ['tiles', 'followers', 'video-views', 'engagements', 'posts']) expect(warned, p).toContain(`[organic-social] youtube not connected in Dash slug=apfm part=${p}`)
    expect(vi.mocked(console.error)).not.toHaveBeenCalled()
    for (const l of warned) expect(l).not.toContain(String(BRAND))
  })

  test('a Dash 4xx is logged with the slug, channel and part, never the brand id', async () => {
    failWhen = (p) => 'reportType' in p && p.reportType === 'TOTAL_GROUPED_METRIC'
    await drawTab()
    const lines = vi.mocked(console.error).mock.calls.map((c) => c.map(String).join(' '))
    expect(lines).toContain('[organic-social] youtube part failed slug=apfm channel=YOUTUBE part=tiles status=400')
    for (const l of [...lines, ...vi.mocked(console.warn).mock.calls.map((c) => c.map(String).join(' '))]) expect(l).not.toContain(String(BRAND))
  })

  test('a lock store outage shows each part its error card', async () => {
    readLock.mockRejectedValue(new Error('neon down'))
    const el = await drawTab()
    for (const id of ['platform-headlines', 'engagement-breakdown', 'top-content']) expect(part(el, id).textContent).toContain(ERROR)
    expect(graphCards(el)).toEqual([])
  })
})
