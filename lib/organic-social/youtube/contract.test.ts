// lib/organic-social/youtube/contract.test.ts
// Strictness tests 1 and 4 of spec 2026-12-14-youtube-tab-design.md section 4.8: the outline is pinned element by element,
// and every RAW and OUTPUTS rule rejects a sample that breaks it.
import { describe, it, expect } from 'vitest'
import { OUTLINE, RAW, OUTPUTS, CONTRACT_VERSION, tiles, graphs, cardFields, moreStats, drawnTiles, drawnGraphs, elementById, validateRaw, youtubeNotConnected, validateOutput, sampleOutput } from './contract'

// [id, the outline's words, the Dash source]. Spec sections 2, 2a and 4.5.
const PINNED: [string, string, string][] = [
  ['A1', 'Subscribers', 'SUBSCRIBERS_TOTAL'],
  ['A2', 'Subscribers - net new', 'SUBSCRIBERS_NET_NEW'],
  ['A3', 'Avg. view duration', 'AVG_VIEW_DURATION'],
  ['A4', 'Engagements', 'ENGAGEMENTS'],
  ['A5', 'Watch time', 'ESTIMATED_SECONDS_WATCHED'],
  ['A6', 'Video views', 'VIEWS'],
  ['G1', 'Subscribers - net new over time', 'SUBSCRIBERS_NET_NEW'],
  ['G2', 'Avg. view duration over time', 'AVG_VIEW_DURATION'],
  ['G3', 'Video views over time', 'VIEWS'],
  ['G4', 'Engagements over time', 'ENGAGEMENTS'],
  ['P1', 'Video views', 'TOTAL_VIDEO_VIEWS'],
  ['P2', 'Avg. view duration', 'TOTAL_AVG_VIEW_DURATION'],
  ['P3', 'Avg. percentage viewed', 'TOTAL_AVG_VIEW_PERCENTAGE'],
  ['P4', 'Watch time', 'TOTAL_ESTIMATED_SECONDS_WATCHED'],
  ['P5', 'Engagements', 'TOTAL_ENGAGEMENTS'],
  ['P6', 'Likes', 'TOTAL_LIKES'],
  ['P7', 'Dislikes', 'TOTAL_DISLIKES'],
  ['P8', 'Comments', 'TOTAL_COMMENTS'],
  ['P9', 'Shares', 'TOTAL_SHARES'],
  ['P10', 'Added to playlist', 'TOTAL_VIDEOS_ADDED_TO_PLAYLIST'],
  ['V1', 'Top performing posts', 'TOTAL_VIDEO_VIEWS'],
  ['V2', 'Lowest performing posts', 'TOTAL_VIDEO_VIEWS'],
  ['C1', 'Thumbnail', 'image.sizes'],
  ['C2', 'Length', 'youtube.duration'],
  ['C3', 'Shorts or video icon', 'youtube.is_short'],
  ['C4', 'Publish date and time', 'source_created_at'],
  ['C5', 'Account avatar', 'data[brandId].avatar'],
  ['C6', 'Account name', 'data[brandId].name'],
  ['C7', 'Title and description', 'youtube.caption'],
  ['C8', 'Avg. view duration', 'youtube.avg_view_duration'],
  ['C9', 'Engagements', 'youtube.engagements'],
  ['C10', 'Video views', 'youtube.views'],
  ['C11', 'Post URL', 'youtube.youtube_link'],
  ['M1', 'Card click rate', 'youtube.card_click_rate'],
  ['M2', 'Card clicks', 'youtube.card_clicks'],
  ['M3', 'Card impressions', 'youtube.card_impressions'],
  ['M4', 'Card teaser click rate', 'youtube.card_teaser_click_rate'],
  ['M5', 'Card teaser clicks', 'youtube.card_teaser_clicks'],
  ['M6', 'Card teaser impressions', 'youtube.card_teaser_impressions'],
  ['M7', 'Subscribers gained', 'youtube.subscribers_gained'],
  ['M8', 'Subscribers lost', 'youtube.subscribers_lost'],
  ['M9', 'Watch time', 'youtube.est_seconds_watched'],
  ['M10', 'Premium watch time', 'youtube.est_premium_seconds_watched'],
  ['M11', 'Likes', 'youtube.likes'],
  ['M12', 'Dislikes', 'youtube.dislikes'],
  ['M13', 'Premium views', 'youtube.premium_views'],
  ['M14', 'Comments', 'youtube.comments'],
  ['M15', 'Shares', 'youtube.shares'],
  ['M16', 'Added to playlist', 'youtube.videos_added_to_playlist'],
  ['M17', 'Avg. percentage viewed', 'youtube.avg_view_percentage'],
]

// Spec 4.2's key column, in order.
const TILE_KEYS = {
  data: ['followers', 'netNewFollowers', 'avgViewDuration', 'engagements', 'watchTime', 'exposure'],
  posts: ['postVideoViews', 'postAvgViewDuration', 'postAvgPercentViewed', 'postWatchTime', 'postEngagements', 'likes', 'dislikes', 'comments', 'shares', 'playlistAdds'],
}

describe('the outline is pinned', () => {
  it('has exactly the 50 elements of the dashboard, in order, with their words and Dash sources', () => {
    expect(OUTLINE.map((e) => [e.id, e.outline, e.source.metric ?? e.source.field])).toEqual(PINNED)
  })
  it('ids are unique', () => {
    expect(new Set(OUTLINE.map((e) => e.id)).size).toBe(OUTLINE.length)
  })
  it('slices have the outline counts', () => {
    expect(tiles('data')).toHaveLength(6)
    expect(tiles('posts')).toHaveLength(10)
    expect(graphs()).toHaveLength(4)
    expect(cardFields()).toHaveLength(11)
    expect(moreStats()).toHaveLength(17)
  })
  // Her words: "Avg. View Duration and Watch Time from the top data set", "YouTube Avg. View Duration Over Time graph", and
  // "avg percentage viewed and dislikes" from the Posts row.
  it('the five elements Jasmine removed on 2026-12-16 are marked, and only those are not drawn', () => {
    expect(OUTLINE.filter((e) => e.removed).map((e) => [e.id, e.removed])).toEqual(['A3', 'A5', 'G2', 'P3', 'P7'].map((id) => [id, 'Jasmine, 2026-12-16']))
    expect(drawnTiles('data').map((e) => e.id)).toEqual(['A1', 'A2', 'A4', 'A6'])
    expect(drawnTiles('posts').map((e) => e.id)).toEqual(['P1', 'P2', 'P4', 'P5', 'P6', 'P8', 'P9', 'P10'])
    expect(drawnGraphs().map((e) => e.id)).toEqual(['G1', 'G3', 'G4'])
  })
  it('a removed element keeps its place in the raw answers, so the tiles request and every stored month key stay', () => {
    expect(RAW.tiles.fields.map((x) => x.element)).toEqual([...tiles('data'), ...tiles('posts')].map((e) => e.id))
    expect(RAW.graph.series.map((x) => x.element)).toEqual(['G1', 'G2', 'G3', 'G4'])
  })
  it('only Dislikes is lower is better', () => {
    expect(OUTLINE.filter((e) => e.lowerIsBetter).map((e) => e.id)).toEqual(['P7'])
  })
  it('every tile carries spec 4.2 key, label and format', () => {
    expect(tiles('data').map((e) => e.key)).toEqual(TILE_KEYS.data)
    expect(tiles('posts').map((e) => e.key)).toEqual(TILE_KEYS.posts)
    expect(tiles('data').map((e) => e.label)).toEqual(['Subscribers', 'Subscribers - Net New', 'Avg. View Duration', 'Engagements', 'Watch Time', 'Video Views'])
    expect(tiles('posts').map((e) => e.label)).toEqual(['Video Views', 'Avg. View Duration', 'Avg. Percentage Viewed', 'Watch Time', 'Engagements', 'Likes', 'Dislikes', 'Comments', 'Shares', 'Added to Playlist'])
    expect([...tiles('data'), ...tiles('posts')].map((e) => e.format)).toEqual([
      'number', 'number', 'duration', 'number', 'duration', 'number',
      'number', 'duration', 'percent', 'duration', 'number', 'number', 'number', 'number', 'number', 'number',
    ])
  })
  it('graphs carry spec 4.3 titles and the graph report', () => {
    expect(graphs().map((e) => e.label)).toEqual(['Subscribers Net New Over Time', 'Avg. View Duration Over Time', 'Video Views Over Time', 'Engagements Over Time'])
    expect(graphs().every((e) => e.source.report === 'GRAPH')).toBe(true)
    expect(graphs().map((e) => e.format)).toEqual(['number', 'duration', 'number', 'number'])
  })
  it('More stats carry spec 4.5 labels and formats in the xlsx order', () => {
    expect(moreStats().map((e) => e.label)).toEqual([
      'Card Click Rate', 'Card Clicks', 'Card Impressions', 'Card Teaser Click Rate', 'Card Teaser Clicks', 'Card Teaser Impressions',
      'Subscribers Gained', 'Subscribers Lost', 'Watch Time', 'Premium Watch Time', 'Likes', 'Dislikes', 'Premium Views', 'Comments',
      'Shares', 'Added to Playlist', 'Avg. Percentage Viewed',
    ])
    expect(moreStats().map((e) => e.format)).toEqual([
      'percent', 'number', 'number', 'percent', 'number', 'number', 'number', 'number', 'duration', 'duration',
      'number', 'number', 'number', 'number', 'number', 'number', 'percent',
    ])
  })
  it('every element says where it is in her exports', () => {
    for (const e of OUTLINE) expect(e.where, e.id).toMatch(/pdf|xlsx/)
  })
  it('has a semver contract version', () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

// ---- strictness 4: every rule rejects ----

const BRAND = '1'
/** The request behind each answer: our brand, November, and for a graph the metric asked for. */
const REQ = { brandId: 1, startDate: '2026-11-01', endDate: '2026-11-30' }
const check = (answer: 'tiles' | 'graph' | 'content', value: unknown, metrics: string[] = ['VIEWS']) => validateRaw(answer, value, { ...REQ, metrics })
const tileMetrics = [...tiles('data'), ...tiles('posts')].map((e) => e.source.metric!)
const goodTiles = () => ({
  data: { [BRAND]: { data_type: 'BRAND', metrics: Object.fromEntries(tileMetrics.map((m) => [m, { value: 5, context: 4, context_change: 0.25 }])) } },
})
// The shape Dash sends and every graph getter reads: data.metrics[METRIC].ALL_CHANNELS[day] (followers.ts:9).
const goodGraph = () => ({ data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-01': 10, '2026-11-02': null } as Record<string, number | null> } } } })
const goodVideo = () => ({
  id: 7,
  source: 'YOUTUBE',
  source_created_at: '2026-11-03T14:05:00Z',
  image: { sizes: { original: { url: 'https://example.test/a.jpg' } } },
  youtube: {
    duration: 754, is_short: false, caption: 'A title', avg_view_duration: 31.5, engagements: 4, views: 100, youtube_link: 'https://example.test/v',
    ...Object.fromEntries(moreStats().map((e) => [e.source.field!.replace('youtube.', ''), 0])),
  },
})
const goodContent = () => ({ data: { content: [goodVideo()], [BRAND]: { name: 'Brand', avatar: 'https://example.test/b.jpg' } } })

describe('RAW rules reject', () => {
  it('accepts well-formed answers, and Dash may add keys', () => {
    expect(check('tiles', goodTiles())).toEqual({ ok: true })
    expect(check('graph', goodGraph())).toEqual({ ok: true })
    const c = goodContent()
    ;(c.data.content[0].youtube as Record<string, unknown>).something_new = 'x'
    expect(check('content', c)).toEqual({ ok: true })
  })
  // PR 779 review: Dash sent all 17 on every one of 346 real videos, so a missing one is a changed format, not a quiet video.
  it('every More stats field and card metric must be there; null is allowed', () => {
    for (const e of moreStats()) {
      const c = goodContent()
      delete (c.data.content[0].youtube as Record<string, unknown>)[e.source.field!.replace('youtube.', '')]
      expect(check('content', c), e.id).toMatchObject({ ok: false, element: e.id, field: e.source.field, rule: 'required' })
      setPath(c.data.content[0], e.source.field!, null)
      expect(check('content', c), e.id).toEqual({ ok: true })
    }
    const c = goodContent()
    delete (c.data.content[0].youtube as Record<string, unknown>).views
    expect(check('content', c)).toMatchObject({ ok: false, element: 'C10', field: 'youtube.views', rule: 'required' })
  })
  it('every RAW number rule with a minimum rejects a value below it', () => {
    for (const s of RAW.tiles.fields) {
      if (s.min === undefined) continue
      const t = goodTiles()
      t.data[BRAND].metrics[s.name].value = s.min - 1
      expect(check('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'min' })
    }
    for (const s of RAW.content.post) {
      if (s.min === undefined) continue
      const c = goodContent()
      setPath(c.data.content[0], s.name, s.min - 1)
      expect(check('content', c), s.name).toMatchObject({ ok: false, field: s.name, rule: 'min' })
    }
  })
  // PR 779 review: Dash sends negative days when viewers take a like back (read 2026-12-15, 24 months).
  it('net new, engagements, likes and dislikes may be negative; every other count may not', () => {
    const signed = ['SUBSCRIBERS_NET_NEW', 'ENGAGEMENTS', 'TOTAL_ENGAGEMENTS', 'TOTAL_LIKES', 'TOTAL_DISLIKES']
    expect(RAW.tiles.fields.filter((s) => s.min === undefined).map((s) => s.name).sort()).toEqual([...signed].sort())
    expect(RAW.graph.series.filter((s) => s.min === undefined).map((s) => s.name).sort()).toEqual(['ENGAGEMENTS', 'SUBSCRIBERS_NET_NEW'])
    expect(RAW.content.post.filter((s) => s.kind === 'number' && s.min === undefined).map((s) => s.name).sort())
      .toEqual(['youtube.dislikes', 'youtube.engagements', 'youtube.likes'])
    const t = goodTiles()
    for (const m of signed) t.data[BRAND].metrics[m] = { value: -1, context: -2, context_change: 0 }
    expect(check('tiles', t)).toEqual({ ok: true })
    expect(check('graph', { data: { metrics: { ENGAGEMENTS: { ALL_CHANNELS: { '2026-11-03': -1 } } } } }, ['ENGAGEMENTS'])).toEqual({ ok: true })
    const c = goodContent()
    for (const x of ['engagements', 'likes', 'dislikes']) setPath(c.data.content[0], `youtube.${x}`, -1)
    expect(check('content', c)).toEqual({ ok: true })
    const v = sampleOutput('videos')
    expect(validateOutput('videos', { ...v, engagements: -1, more: { ...(v.more as object), M11: -1, M12: -1 } })).toEqual({ ok: true })
  })
  // The unit is a fraction: equal to clicks over impressions on all 70 channel days with card clicks (read 2026-12-15).
  it('the two card click rates are fractions, 1 at most; percentage viewed has no top', () => {
    for (const id of ['M1', 'M4']) {
      const field = elementById(id).source.field!
      const c = goodContent()
      setPath(c.data.content[0], field, 1)
      expect(check('content', c), id).toEqual({ ok: true })
      setPath(c.data.content[0], field, 2.5)
      expect(check('content', c), id).toMatchObject({ ok: false, element: id, field, rule: 'max' })
      const v = sampleOutput('videos')
      expect(validateOutput('videos', { ...v, more: { ...(v.more as object), [id]: 2.5 } }), id).toMatchObject({ ok: false, field: `more.${id}`, rule: 'max' })
    }
    const c = goodContent()
    setPath(c.data.content[0], elementById('M17').source.field!, 1.4)
    expect(check('content', c)).toEqual({ ok: true })
  })
  it('the brand checked is the brand asked for, never the first one in the answer', () => {
    const other = { data_type: 'BRAND', metrics: goodTiles().data[BRAND].metrics }
    const t = { data: { 0: other, ...goodTiles().data } } as ReturnType<typeof goodTiles>
    t.data[BRAND].metrics.VIEWS.value = -5
    expect(check('tiles', t)).toMatchObject({ ok: false, field: 'VIEWS', rule: 'min' })
    expect(check('tiles', { data: { 0: other } })).toMatchObject({ ok: false, field: 'data[brandId]', rule: 'required' })
    const notOurs = goodContent() as { data: Record<string, unknown> }
    notOurs.data[0] = notOurs.data[BRAND]
    delete notOurs.data[BRAND]
    expect(check('content', notOurs)).toMatchObject({ ok: false, field: 'data[brandId]', rule: 'required' })
  })
  it('the account name and avatar keys must be there when there are videos; an empty month needs none', () => {
    for (const k of ['name', 'avatar']) {
      const c = goodContent()
      delete (c.data[BRAND] as Record<string, unknown>)[k]
      expect(check('content', c), k).toMatchObject({ ok: false, field: `data[brandId].${k}`, rule: 'required' })
    }
    expect(check('content', { data: { content: [] } })).toEqual({ ok: true })
  })
  it('videos must arrive most viewed first; ties and a null view count pass', () => {
    const at = (...views: (number | null)[]) => {
      const c = goodContent()
      c.data.content = views.map((v, i) => { const p = goodVideo(); p.id = i + 1; (p.youtube as Record<string, unknown>).views = v; return p })
      return c
    }
    expect(check('content', at(9, 9, null, 4))).toEqual({ ok: true })
    expect(check('content', at(9, 4, 5))).toMatchObject({ ok: false, element: 'V1', field: 'youtube.views', rule: 'order' })
    expect(check('content', at(9, 4, null, 5))).toMatchObject({ ok: false, rule: 'order' })
  })
  it('a day that is not on the calendar fails, as a publish time and as a graph day', () => {
    for (const bad of ['2026-99-99T10:00:00Z', '2026-02-30T10:00:00Z', 'soon']) {
      const c = goodContent()
      c.data.content[0].source_created_at = bad
      expect(check('content', c), bad).toMatchObject({ ok: false, element: 'C4', field: 'source_created_at', rule: 'date' })
    }
    expect(check('graph', { data: { metrics: { VIEWS: { ALL_CHANNELS: { '2026-11-31': 3 } } } } })).toMatchObject({ ok: false, element: 'G3', rule: 'date' })
    expect(validateOutput('graphs', { date: '2026-11-31', YouTube: 1 })).toMatchObject({ ok: false, field: 'date', rule: 'date' })
  })
  it('a graph day outside the month asked for fails; its first and last day pass', () => {
    const day = (d: string) => check('graph', { data: { metrics: { VIEWS: { ALL_CHANNELS: { [d]: 3 } } } } })
    expect(day('2026-11-01')).toEqual({ ok: true })
    expect(day('2026-11-30')).toEqual({ ok: true })
    for (const d of ['2026-10-31', '2026-12-01']) expect(day(d), d).toMatchObject({ ok: false, element: 'G3', field: 'VIEWS', rule: 'window' })
  })
  it('a graph must hold the metric asked for under ALL_CHANNELS; an empty series is a quiet window', () => {
    expect(check('graph', { data: { metrics: {} } })).toMatchObject({ ok: false, element: 'G3', field: 'VIEWS', rule: 'required' })
    expect(check('graph', { data: { metrics: { VIEWS: { YOUTUBE: { '2026-11-01': 3 } } } } })).toMatchObject({ ok: false, element: 'G3', field: 'VIEWS.ALL_CHANNELS', rule: 'required' })
    expect(check('graph', { data: { metrics: { VIEWS: { ALL_CHANNELS: {} } } } })).toEqual({ ok: true })
    expect(check('graph', { data: { metrics: { SUBSCRIBERS_TOTAL: { ALL_CHANNELS: {} } } } }, ['SUBSCRIBERS_TOTAL'])).toMatchObject({ ok: false, field: 'SUBSCRIBERS_TOTAL', rule: 'unknown' })
  })
  it('every RAW field rejects the wrong kind', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      t.data[BRAND].metrics[s.name].value = '5' as unknown as number
      expect(check('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'kind' })
    }
    for (const s of RAW.content.post) {
      const c = goodContent()
      setPath(c.data.content[0], s.name, s.kind === 'string' ? 5 : 'x')
      expect(check('content', c), s.name).toMatchObject({ ok: false, field: s.name, rule: s.kind === 'datePrefix' ? 'date' : 'kind' })
    }
  })
  // Final review, 2026-12-14: a metric with no value key drew 0 (buildOutlineKpis) and could lock. value is required
  // (null allowed); context stays optional (a month with no comparison window sends none).
  it('a tile metric without a value key fails; one without a context key passes', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      delete (t.data[BRAND].metrics[s.name] as Record<string, unknown>).value
      expect(check('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'required' })
    }
    const t = goodTiles()
    for (const m of Object.values(t.data[BRAND].metrics)) delete (m as Record<string, unknown>).context
    expect(check('tiles', t)).toEqual({ ok: true })
    const n = goodTiles()
    ;(n.data[BRAND].metrics[RAW.tiles.fields[0].name] as Record<string, unknown>).value = null
    expect(check('tiles', n)).toEqual({ ok: true })
  })
  it('every required tile metric rejects its absence, and a tile answer without the brand entry fails', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      delete t.data[BRAND].metrics[s.name]
      expect(check('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'required' })
    }
    expect(check('tiles', { data: {} })).toMatchObject({ ok: false, rule: 'required' })
  })
  it('a graph day that is not a date, or a negative count, fails', () => {
    const g = goodGraph()
    g.data.metrics.VIEWS.ALL_CHANNELS['not-a-day'] = 3
    expect(check('graph', g)).toMatchObject({ ok: false, element: 'G3', rule: 'date' })
    const n = goodGraph()
    n.data.metrics.VIEWS.ALL_CHANNELS['2026-11-01'] = -1
    expect(check('graph', n)).toMatchObject({ ok: false, element: 'G3', rule: 'min' })
  })
  it('a graph answer without its metrics, or a series not shaped by channel, fails', () => {
    expect(check('graph', { data: {} })).toMatchObject({ ok: false, element: 'G1', field: 'data.metrics', rule: 'required' })
    expect(check('graph', { data: { metrics: { VIEWS: 5 } } })).toMatchObject({ ok: false, element: 'G3', rule: 'kind' })
    expect(check('graph', { data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { '2026-11-01': -4 } } } } }, ['SUBSCRIBERS_NET_NEW'])).toEqual({ ok: true })
  })
  it('a content answer without its post list fails', () => {
    expect(check('content', { data: {} })).toMatchObject({ ok: false, rule: 'required' })
  })
  it('the failure never carries a value', () => {
    const t = goodTiles()
    t.data[BRAND].metrics.VIEWS.value = -12345
    expect(JSON.stringify(check('tiles', t))).not.toContain('12345')
  })
})

// PR 779 review, round 2 (issue 786): a brand with no YouTube in Dash answers with another shape, read on five brands
// 2026-12-15. Spec section 5 shows it as no data, so it passes. Anything else missing is still a changed format.
describe('a brand with no YouTube account connected in Dash', () => {
  const entry = (over: Record<string, unknown> = {}) => ({ name: 'B', disconnected_channels: ['YOUTUBE'], errors: ['platform_not_connected_for_report_channels'], ...over })
  const blank = () => Object.fromEntries(tileMetrics.map((m) => [m, { YOUTUBE: { value: null, context: null, context_change: null } as Record<string, unknown> } as Record<string, unknown>]))
  const noTiles = () => ({ data: { [BRAND]: { data_type: 'BRAND', ...entry(), metrics: blank() } } })
  const noGraph = () => ({ data: { [BRAND]: entry() } })

  it('its tiles and its graphs pass, and are known as not connected', () => {
    expect(check('tiles', noTiles())).toEqual({ ok: true })
    expect(youtubeNotConnected('tiles', noTiles(), REQ)).toBe(true)
    for (const m of ['SUBSCRIBERS_NET_NEW', 'AVG_VIEW_DURATION', 'VIEWS', 'ENGAGEMENTS']) expect(check('graph', noGraph(), [m]), m).toEqual({ ok: true })
    expect(youtubeNotConnected('graph', noGraph(), REQ)).toBe(true)
  })
  // Issue 791: the video list carries the same mark beside an empty list (five brands, 2026-12-15).
  it('its empty video list is known as not connected, and only with the mark and no video', () => {
    const list = (over: Record<string, unknown> = {}, content: unknown = []) => ({ data: { content, [BRAND]: entry(over) } })
    expect(youtubeNotConnected('content', list(), REQ)).toBe(true)
    for (const flag of [undefined, null, [], ['TIKTOK'], 'YOUTUBE']) expect(youtubeNotConnected('content', list({ disconnected_channels: flag }), REQ), JSON.stringify(flag)).toBe(false)
    expect(youtubeNotConnected('content', list({}, [{ id: 1 }]), REQ)).toBe(false)
    expect(youtubeNotConnected('content', list({}, null), REQ)).toBe(false)
    expect(youtubeNotConnected('content', { data: { content: [], 2: entry() } }, REQ)).toBe(false)
  })
  it('a connected brand is never taken for one', () => {
    expect(youtubeNotConnected('tiles', goodTiles(), REQ)).toBe(false)
    expect(youtubeNotConnected('graph', goodGraph(), REQ)).toBe(false)
    expect(youtubeNotConnected('graph', null, REQ)).toBe(false)
  })
  it('without Dash saying YouTube is the disconnected one, the same shapes still fail', () => {
    for (const flag of [undefined, null, [], ['TIKTOK'], 'YOUTUBE', { YOUTUBE: true }]) {
      const t = noTiles(); const g = noGraph()
      t.data[BRAND].disconnected_channels = flag as never; g.data[BRAND].disconnected_channels = flag as never
      expect(check('tiles', t), JSON.stringify(flag)).toMatchObject({ ok: false, element: 'A1', rule: 'required' })
      expect(check('graph', g), JSON.stringify(flag)).toMatchObject({ ok: false, field: 'data.metrics', rule: 'required' })
    }
  })
  it('another brand saying so does not count', () => {
    expect(check('graph', { data: { 2: entry() } })).toMatchObject({ ok: false, rule: 'required' })
    expect(check('tiles', { data: { 2: noTiles().data[BRAND] } })).toMatchObject({ ok: false, rule: 'required' })
  })
  it('a number, or a metric missing, beside the flag is checked as any other answer', () => {
    const n = noTiles(); (n.data[BRAND].metrics.VIEWS.YOUTUBE as Record<string, unknown>).value = 5
    expect(check('tiles', n)).toMatchObject({ ok: false, rule: 'required' })
    const both = noTiles(); both.data[BRAND].metrics.VIEWS.value = -5
    expect(check('tiles', both)).toMatchObject({ ok: false })
    const m = noTiles(); delete m.data[BRAND].metrics.TOTAL_SHARES
    expect(check('tiles', m)).toMatchObject({ ok: false, rule: 'required' })
    const full = goodTiles(); Object.assign(full.data[BRAND], { disconnected_channels: ['YOUTUBE'] })
    expect(check('tiles', full)).toEqual({ ok: true })
    expect(youtubeNotConnected('tiles', full, REQ)).toBe(false)
    const g = { data: { ...goodGraph().data, [BRAND]: entry() } }
    expect(check('graph', g)).toEqual({ ok: true })
    expect(youtubeNotConnected('graph', g, REQ)).toBe(false)
    g.data.metrics.VIEWS.ALL_CHANNELS['2026-11-01'] = -1
    expect(check('graph', g)).toMatchObject({ ok: false, element: 'G3', rule: 'min' })
  })
})

describe('OUTPUTS are closed', () => {
  for (const name of Object.keys(OUTPUTS) as (keyof typeof OUTPUTS)[]) {
    it(`${name}: a sample passes, a missing field and an extra field each fail`, () => {
      expect(validateOutput(name, sampleOutput(name))).toEqual({ ok: true })
      const required = OUTPUTS[name].find((s) => !s.optional)!
      const missing = sampleOutput(name)
      delete missing[required.name]
      expect(validateOutput(name, missing)).toMatchObject({ ok: false, field: required.name, rule: 'required' })
      expect(validateOutput(name, { ...sampleOutput(name), stray: 1 })).toMatchObject({ ok: false, field: 'stray', rule: 'extra' })
    })
  }
  it('a video carries exactly the 17 More stats, keyed by element id', () => {
    const v = sampleOutput('videos')
    expect(Object.keys(v.more as object)).toEqual(moreStats().map((e) => e.id))
    const extra = { ...v, more: { ...(v.more as object), M99: 1 } }
    expect(validateOutput('videos', extra)).toMatchObject({ ok: false, field: 'more.M99', rule: 'extra' })
  })
})

function setPath(o: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split('.')
  let cur = o
  for (const p of parts.slice(0, -1)) cur = cur[p] as Record<string, unknown>
  cur[parts[parts.length - 1]] = value
}
