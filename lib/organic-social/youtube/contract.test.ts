// lib/organic-social/youtube/contract.test.ts
// Strictness tests 1 and 4 of spec 2026-12-14-youtube-tab-design.md section 4.8: the outline is pinned element by element,
// and every RAW and OUTPUTS rule rejects a sample that breaks it.
import { describe, it, expect } from 'vitest'
import { OUTLINE, RAW, OUTPUTS, CONTRACT_VERSION, tiles, graphs, cardFields, moreStats, validateRaw, validateOutput, sampleOutput } from './contract'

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
    expect(validateRaw('tiles', goodTiles())).toEqual({ ok: true })
    expect(validateRaw('graph', goodGraph())).toEqual({ ok: true })
    const c = goodContent()
    ;(c.data.content[0].youtube as Record<string, unknown>).something_new = 'x'
    expect(validateRaw('content', c)).toEqual({ ok: true })
  })
  it('a missing More stats field is allowed (optional), a missing card metric is not', () => {
    const c = goodContent()
    delete (c.data.content[0].youtube as Record<string, unknown>).card_click_rate
    expect(validateRaw('content', c)).toEqual({ ok: true })
    delete (c.data.content[0].youtube as Record<string, unknown>).views
    expect(validateRaw('content', c)).toMatchObject({ ok: false, element: 'C10', field: 'youtube.views' })
  })
  it('every RAW number rule with a minimum rejects a value below it', () => {
    for (const s of RAW.tiles.fields) {
      if (s.min === undefined) continue
      const t = goodTiles()
      t.data[BRAND].metrics[s.name].value = s.min - 1
      expect(validateRaw('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'min' })
    }
    for (const s of RAW.content.post) {
      if (s.min === undefined) continue
      const c = goodContent()
      setPath(c.data.content[0], s.name, s.min - 1)
      expect(validateRaw('content', c), s.name).toMatchObject({ ok: false, field: s.name, rule: 'min' })
    }
  })
  it('net new may be negative', () => {
    const t = goodTiles()
    t.data[BRAND].metrics.SUBSCRIBERS_NET_NEW.value = -118
    expect(validateRaw('tiles', t)).toEqual({ ok: true })
  })
  it('every RAW field rejects the wrong kind', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      t.data[BRAND].metrics[s.name].value = '5' as unknown as number
      expect(validateRaw('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'kind' })
    }
    for (const s of RAW.content.post) {
      const c = goodContent()
      setPath(c.data.content[0], s.name, s.kind === 'string' ? 5 : 'x')
      expect(validateRaw('content', c), s.name).toMatchObject({ ok: false, field: s.name, rule: 'kind' })
    }
  })
  // Final review, 2026-12-14: a metric with no value key drew 0 (buildOutlineKpis) and could lock. value is required
  // (null allowed); context stays optional (a month with no comparison window sends none).
  it('a tile metric without a value key fails; one without a context key passes', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      delete (t.data[BRAND].metrics[s.name] as Record<string, unknown>).value
      expect(validateRaw('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'required' })
    }
    const t = goodTiles()
    for (const m of Object.values(t.data[BRAND].metrics)) delete (m as Record<string, unknown>).context
    expect(validateRaw('tiles', t)).toEqual({ ok: true })
    const n = goodTiles()
    ;(n.data[BRAND].metrics[RAW.tiles.fields[0].name] as Record<string, unknown>).value = null
    expect(validateRaw('tiles', n)).toEqual({ ok: true })
  })
  it('every required tile metric rejects its absence, and a tile answer without the brand entry fails', () => {
    for (const s of RAW.tiles.fields) {
      const t = goodTiles()
      delete t.data[BRAND].metrics[s.name]
      expect(validateRaw('tiles', t), s.name).toMatchObject({ ok: false, field: s.name, rule: 'required' })
    }
    expect(validateRaw('tiles', { data: {} })).toMatchObject({ ok: false, rule: 'required' })
  })
  it('a graph day that is not a date, or a negative count, fails', () => {
    const g = goodGraph()
    g.data.metrics.VIEWS.ALL_CHANNELS['not-a-day'] = 3
    expect(validateRaw('graph', g)).toMatchObject({ ok: false, element: 'G3', rule: 'date' })
    const n = goodGraph()
    n.data.metrics.VIEWS.ALL_CHANNELS['2026-11-01'] = -1
    expect(validateRaw('graph', n)).toMatchObject({ ok: false, element: 'G3', rule: 'min' })
  })
  it('a graph answer without its metrics, or a series not shaped by channel, fails', () => {
    expect(validateRaw('graph', { data: {} })).toMatchObject({ ok: false, element: 'G1', field: 'data.metrics', rule: 'required' })
    expect(validateRaw('graph', { data: { metrics: { VIEWS: 5 } } })).toMatchObject({ ok: false, element: 'G3', rule: 'kind' })
    expect(validateRaw('graph', { data: { metrics: { SUBSCRIBERS_NET_NEW: { ALL_CHANNELS: { '2026-11-01': -4 } } } } })).toEqual({ ok: true })
  })
  it('a content answer without its post list fails', () => {
    expect(validateRaw('content', { data: {} })).toMatchObject({ ok: false, rule: 'required' })
  })
  it('the failure never carries a value', () => {
    const t = goodTiles()
    t.data[BRAND].metrics.VIEWS.value = -12345
    expect(JSON.stringify(validateRaw('tiles', t))).not.toContain('12345')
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
