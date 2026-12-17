// lib/organic-social/youtube/contract.ts
// The data contract for the YouTube tab (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md, section 4.8). This file
// is the single source of truth:
//   - OUTLINE lists the 50 elements of Jasmine's Dash dashboard "A Place for Mom YouTube Performance Report" (her PDF and
//     xlsx exports of 2026-12-14). Every YouTube tile spec, outline row, graph, card field and More stats row is derived
//     from it, never typed a second time. An element marked `removed` stays in the list but is not drawn
//     (drawnTiles, drawnGraphs).
//   - RAW is what the tab reads from Dash (open: Dash may add keys), OUTPUTS what the parts draw (closed).
//   - gate.ts enforces both on every answer, contract-yaml.ts renders the YAML copy in docs/contracts/youtube-tab/.
// Public repo: names, Dash metric names and rules only, never a number or a brand id.

export type ElementKind = 'tile' | 'graph' | 'list' | 'card' | 'more'
export type Format = 'number' | 'percent' | 'duration' | 'text' | 'image' | 'url' | 'datetime' | 'badge'
export type Section = 'data' | 'graphs' | 'posts' | 'videos'

export type OutlineElement = {
  id: string
  kind: ElementKind
  /** The outline's words, as her dashboard prints them. */
  outline: string
  /** The label we draw (title case, as the other tabs). */
  label: string
  source: { report: 'TOTAL_GROUPED_METRIC' | 'GRAPH' | 'CONTENT'; metric?: string; field?: string }
  format: Format
  section: Section
  /** Where it is in her exports. */
  where: string
  /** Tiles: the KpiSpec key. Graphs: the chart kind. */
  key?: string
  lowerIsBetter?: true
  /** Who took it off the tab, and when. It is not drawn. A removed tile stays in the tiles request and its checks: that one
   *  request is part of every stored month's key, so changing it would orphan those months. A removed graph is its own
   *  request, which the tab no longer sends. */
  removed?: string
}

/** The AEO contract's field kinds (aeo-informed/contract.ts), plus `object` for a nested closed record. */
export type FieldKind = 'string' | 'int' | 'number' | 'bool' | 'date' | 'datePrefix' | 'object'

export type FieldSpec = {
  name: string
  kind: FieldKind
  nullable?: boolean
  /** The key may be absent. */
  optional?: boolean
  min?: number
  max?: number
  minLength?: number
  oneOf?: readonly (string | number | boolean)[]
  /** The outline element a violation is reported against. */
  element?: string
  /** For `object`: its fields, closed. */
  fields?: readonly FieldSpec[]
}

export const CONTRACT_VERSION = '1.2.0'

const tile = (id: string, outline: string, label: string, metric: string, format: Format, section: 'data' | 'posts', key: string, where: string, extra: Partial<OutlineElement> = {}): OutlineElement =>
  ({ id, kind: 'tile', outline, label, source: { report: 'TOTAL_GROUPED_METRIC', metric }, format, section, where, key, ...extra })
const graph = (id: string, outline: string, label: string, metric: string, format: Format, key: string, extra: Partial<OutlineElement> = {}): OutlineElement =>
  ({ id, kind: 'graph', outline, label, source: { report: 'GRAPH', metric }, format, section: 'graphs', where: 'pdf p1-2 graph, xlsx GRAPHS', key, ...extra })
const card = (id: string, outline: string, label: string, field: string, format: Format, where: string): OutlineElement =>
  ({ id, kind: 'card', outline, label, source: { report: 'CONTENT', field }, format, section: 'videos', where })
const more = (id: string, outline: string, label: string, field: string, format: Format): OutlineElement =>
  ({ id, kind: 'more', outline, label, source: { report: 'CONTENT', field: `youtube.${field}` }, format, section: 'videos', where: 'xlsx YOUTUBE CONTENT' })

const DATA = 'pdf p1 tile, xlsx METRICS'
const POSTS = 'pdf p2-3 tile, xlsx METRICS'
const CARD = 'pdf p3-4 card'
const REMOVED = { removed: 'Jasmine, 2026-12-16' }

export const OUTLINE: readonly OutlineElement[] = [
  tile('A1', 'Subscribers', 'Subscribers', 'SUBSCRIBERS_TOTAL', 'number', 'data', 'followers', DATA),
  tile('A2', 'Subscribers - net new', 'Subscribers - Net New', 'SUBSCRIBERS_NET_NEW', 'number', 'data', 'netNewFollowers', DATA),
  tile('A3', 'Avg. view duration', 'Avg. View Duration', 'AVG_VIEW_DURATION', 'duration', 'data', 'avgViewDuration', DATA, REMOVED),
  tile('A4', 'Engagements', 'Engagements', 'ENGAGEMENTS', 'number', 'data', 'engagements', DATA),
  tile('A5', 'Watch time', 'Watch Time', 'ESTIMATED_SECONDS_WATCHED', 'duration', 'data', 'watchTime', DATA, REMOVED),
  tile('A6', 'Video views', 'Video Views', 'VIEWS', 'number', 'data', 'exposure', DATA),
  graph('G1', 'Subscribers - net new over time', 'Subscribers Net New Over Time', 'SUBSCRIBERS_NET_NEW', 'number', 'followers'),
  graph('G2', 'Avg. view duration over time', 'Avg. View Duration Over Time', 'AVG_VIEW_DURATION', 'duration', 'avg-view-duration', REMOVED),
  graph('G3', 'Video views over time', 'Video Views Over Time', 'VIEWS', 'number', 'video-views'),
  graph('G4', 'Engagements over time', 'Engagements Over Time', 'ENGAGEMENTS', 'number', 'engagements'),
  tile('P1', 'Video views', 'Video Views', 'TOTAL_VIDEO_VIEWS', 'number', 'posts', 'postVideoViews', POSTS),
  tile('P2', 'Avg. view duration', 'Avg. View Duration', 'TOTAL_AVG_VIEW_DURATION', 'duration', 'posts', 'postAvgViewDuration', POSTS),
  tile('P3', 'Avg. percentage viewed', 'Avg. Percentage Viewed', 'TOTAL_AVG_VIEW_PERCENTAGE', 'percent', 'posts', 'postAvgPercentViewed', POSTS, REMOVED),
  tile('P4', 'Watch time', 'Watch Time', 'TOTAL_ESTIMATED_SECONDS_WATCHED', 'duration', 'posts', 'postWatchTime', POSTS),
  tile('P5', 'Engagements', 'Engagements', 'TOTAL_ENGAGEMENTS', 'number', 'posts', 'postEngagements', POSTS),
  tile('P6', 'Likes', 'Likes', 'TOTAL_LIKES', 'number', 'posts', 'likes', POSTS),
  tile('P7', 'Dislikes', 'Dislikes', 'TOTAL_DISLIKES', 'number', 'posts', 'dislikes', POSTS, { lowerIsBetter: true, ...REMOVED }),
  tile('P8', 'Comments', 'Comments', 'TOTAL_COMMENTS', 'number', 'posts', 'comments', POSTS),
  tile('P9', 'Shares', 'Shares', 'TOTAL_SHARES', 'number', 'posts', 'shares', POSTS),
  tile('P10', 'Added to playlist', 'Added to Playlist', 'TOTAL_VIDEOS_ADDED_TO_PLAYLIST', 'number', 'posts', 'playlistAdds', POSTS),
  { id: 'V1', kind: 'list', outline: 'Top performing posts', label: 'Top Performing Posts', source: { report: 'CONTENT', metric: 'TOTAL_VIDEO_VIEWS' }, format: 'text', section: 'videos', where: 'pdf p3, xlsx YOUTUBE CONTENT "Top Performing"' },
  { id: 'V2', kind: 'list', outline: 'Lowest performing posts', label: 'Lowest Performing Posts', source: { report: 'CONTENT', metric: 'TOTAL_VIDEO_VIEWS' }, format: 'text', section: 'videos', where: 'pdf p4, xlsx YOUTUBE CONTENT "Lowest Performing"' },
  card('C1', 'Thumbnail', 'Thumbnail', 'image.sizes', 'image', CARD),
  card('C2', 'Length', 'Length', 'youtube.duration', 'badge', CARD),
  card('C3', 'Shorts or video icon', 'Shorts', 'youtube.is_short', 'badge', `${CARD}, xlsx YOUTUBE CONTENT "Media Type"`),
  card('C4', 'Publish date and time', 'Published', 'source_created_at', 'datetime', `${CARD}, xlsx YOUTUBE CONTENT "Post Date"`),
  card('C5', 'Account avatar', 'Account avatar', 'data[brandId].avatar', 'image', CARD),
  card('C6', 'Account name', 'Account name', 'data[brandId].name', 'text', CARD),
  card('C7', 'Title and description', 'Caption', 'youtube.caption', 'text', `${CARD}, xlsx YOUTUBE CONTENT "Caption"`),
  card('C8', 'Avg. view duration', 'Avg. View Duration', 'youtube.avg_view_duration', 'duration', `${CARD}, xlsx YOUTUBE CONTENT`),
  card('C9', 'Engagements', 'Engagements', 'youtube.engagements', 'number', `${CARD}, xlsx YOUTUBE CONTENT`),
  card('C10', 'Video views', 'Video Views', 'youtube.views', 'number', `${CARD}, xlsx YOUTUBE CONTENT`),
  card('C11', 'Post URL', 'Link', 'youtube.youtube_link', 'url', 'xlsx YOUTUBE CONTENT "Post URL"'),
  more('M1', 'Card click rate', 'Card Click Rate', 'card_click_rate', 'percent'),
  more('M2', 'Card clicks', 'Card Clicks', 'card_clicks', 'number'),
  more('M3', 'Card impressions', 'Card Impressions', 'card_impressions', 'number'),
  more('M4', 'Card teaser click rate', 'Card Teaser Click Rate', 'card_teaser_click_rate', 'percent'),
  more('M5', 'Card teaser clicks', 'Card Teaser Clicks', 'card_teaser_clicks', 'number'),
  more('M6', 'Card teaser impressions', 'Card Teaser Impressions', 'card_teaser_impressions', 'number'),
  more('M7', 'Subscribers gained', 'Subscribers Gained', 'subscribers_gained', 'number'),
  more('M8', 'Subscribers lost', 'Subscribers Lost', 'subscribers_lost', 'number'),
  more('M9', 'Watch time', 'Watch Time', 'est_seconds_watched', 'duration'),
  more('M10', 'Premium watch time', 'Premium Watch Time', 'est_premium_seconds_watched', 'duration'),
  more('M11', 'Likes', 'Likes', 'likes', 'number'),
  more('M12', 'Dislikes', 'Dislikes', 'dislikes', 'number'),
  more('M13', 'Premium views', 'Premium Views', 'premium_views', 'number'),
  more('M14', 'Comments', 'Comments', 'comments', 'number'),
  more('M15', 'Shares', 'Shares', 'shares', 'number'),
  more('M16', 'Added to playlist', 'Added to Playlist', 'videos_added_to_playlist', 'number'),
  more('M17', 'Avg. percentage viewed', 'Avg. Percentage Viewed', 'avg_view_percentage', 'percent'),
]

export const tiles = (section: 'data' | 'posts'): OutlineElement[] => OUTLINE.filter((e) => e.kind === 'tile' && e.section === section)
export const graphs = (): OutlineElement[] => OUTLINE.filter((e) => e.kind === 'graph')
/** What the tab draws: the outline without the elements marked `removed`. */
export const drawnTiles = (section: 'data' | 'posts'): OutlineElement[] => tiles(section).filter((e) => !e.removed)
export const drawnGraphs = (): OutlineElement[] => graphs().filter((e) => !e.removed)
export const cardFields = (): OutlineElement[] => OUTLINE.filter((e) => e.kind === 'card')
export const moreStats = (): OutlineElement[] => OUTLINE.filter((e) => e.kind === 'more')
export const elementById = (id: string): OutlineElement => {
  const e = OUTLINE.find((x) => x.id === id)
  if (!e) throw new Error(`youtube contract: no element ${id}`)
  return e
}

const f = (name: string, kind: FieldKind, rest: Omit<FieldSpec, 'name' | 'kind'> = {}): FieldSpec => ({ name, kind, ...rest })
/** What Dash really sends below 0: net new subscribers, and likes, dislikes and the engagements that add them up, on a day
 *  viewers take more back than they give (read 2026-12-15: about half the 24 months before it hold such a day). */
const MAY_BE_NEGATIVE: ReadonlySet<string> = new Set([
  'SUBSCRIBERS_NET_NEW', 'ENGAGEMENTS', 'TOTAL_ENGAGEMENTS', 'TOTAL_LIKES', 'TOTAL_DISLIKES',
  'youtube.engagements', 'youtube.likes', 'youtube.dislikes',
])
/** A click rate is clicks over impressions, a fraction (read 2026-12-15 on 70 channel days with card clicks), so a value
 *  above 1 means Dash changed the unit. Percentage viewed is a fraction too but can pass 1 (Shorts loop), so it has no top. */
const CLICK_RATES: ReadonlySet<string> = new Set(['youtube.card_click_rate', 'youtube.card_teaser_click_rate'])
/** A source's bounds: 0 or more unless listed above, and 1 at most for a click rate. */
const bound = (source: string) => ({ ...(MAY_BE_NEGATIVE.has(source) ? {} : { min: 0 }), ...(CLICK_RATES.has(source) ? { max: 1 } : {}) })

// ---- raw Dash answers (open: Dash may add keys) ----
export const RAW = {
  tiles: {
    path: 'GET /reports/data report_type=TOTAL_GROUPED_METRIC aggregate_by=BRAND require_posts=true',
    note: 'Under data[brandId], the brand asked for (data_type BRAND): metrics[METRIC] = { value, context, context_change }. value is required (null allowed), context may be absent, and both are checked when present. Every requested metric must be present. A brand with no YouTube account lists YOUTUBE in disconnected_channels and sends each metric as { YOUTUBE: { value: null } }: no data, never stored.',
    fields: [...tiles('data'), ...tiles('posts')].map((e) => f(e.source.metric!, 'number', { nullable: true, ...bound(e.source.metric!), element: e.id })),
  },
  graph: {
    path: 'GET /reports/data report_type=GRAPH time_scale=DAILY',
    note: 'metrics[METRIC].ALL_CHANNELS = { YYYY-MM-DD: number or null }, for the metric asked for. Every day is a real day inside the window asked for. An unreported day is an absent key or null, drawn as a gap. A brand with no YouTube account has no metrics and lists YOUTUBE in disconnected_channels: an empty graph, never stored.',
    series: graphs().map((e) => f(e.source.metric!, 'number', { nullable: true, ...bound(e.source.metric!), element: e.id })),
  },
  content: {
    path: 'GET /reports/data report_type=CONTENT channels=YOUTUBE metric=TOTAL_VIDEO_VIEWS sort_order=DESC limit=500',
    note: 'data.content is the post list. Most viewed first, as the two lists rely on. data[brandId] carries the account name and avatar and is required when there are posts. Every field below but the thumbnail must be present (null allowed where marked).',
    post: [
      f('id', 'int', { min: 1, element: 'V1' }),
      f('youtube', 'object', { element: 'V1' }),
      f('source_created_at', 'datePrefix', { element: 'C4' }),
      f('image.sizes', 'object', { nullable: true, optional: true, element: 'C1' }),
      f('youtube.duration', 'number', { nullable: true, min: 0, element: 'C2' }),
      f('youtube.is_short', 'bool', { nullable: true, element: 'C3' }),
      f('youtube.caption', 'string', { nullable: true, element: 'C7' }),
      f('youtube.avg_view_duration', 'number', { nullable: true, min: 0, element: 'C8' }),
      f('youtube.engagements', 'number', { nullable: true, ...bound('youtube.engagements'), element: 'C9' }),
      f('youtube.views', 'number', { nullable: true, min: 0, element: 'C10' }),
      f('youtube.youtube_link', 'string', { nullable: true, element: 'C11' }),
      ...moreStats().map((e) => f(e.source.field!, 'number', { nullable: true, ...bound(e.source.field!), element: e.id })),
    ],
    brand: [
      f('name', 'string', { nullable: true, element: 'C6' }),
      f('avatar', 'string', { nullable: true, element: 'C5' }),
    ],
  },
} as const

// ---- outputs the parts draw (closed: a missing or extra field is a violation) ----
export const OUTPUTS = {
  /** One tile of the Data or Posts row (a HeadlineKpi). A null value is a blank tile with no change, never a 0. */
  tiles: [
    f('key', 'string', { minLength: 1 }),
    f('label', 'string', { minLength: 1 }),
    f('value', 'number', { nullable: true }),
    f('format', 'string', { oneOf: ['number', 'percent', 'duration'] }),
    f('delta', 'number', { optional: true }),
    f('lowerIsBetter', 'bool', { optional: true }),
  ],
  /** One day of a YouTube graph series. A gap day is no point at all. */
  graphs: [f('date', 'date'), f('YouTube', 'number')],
  /** One video (YoutubeVideo, videos.ts). `more` is keyed by the More stats element id. */
  videos: [
    f('id', 'int', { min: 1 }),
    f('views', 'number', { nullable: true, min: 0 }),
    f('engagements', 'number', { nullable: true, ...bound('youtube.engagements') }),
    f('avgViewDuration', 'number', { nullable: true, min: 0 }),
    f('length', 'number', { nullable: true, min: 0 }),
    f('isShort', 'bool'),
    f('caption', 'string'),
    f('publishedAt', 'datePrefix'),
    f('thumbnail', 'string', { nullable: true }),
    f('url', 'string', { nullable: true }),
    f('account', 'object', { fields: [f('name', 'string', { nullable: true }), f('avatar', 'string', { nullable: true })] }),
    f('more', 'object', { fields: moreStats().map((e) => f(e.id, 'number', { nullable: true, ...bound(e.source.field!) })) }),
  ],
} as const satisfies Record<string, readonly FieldSpec[]>

// ---- validation ----

export type Verdict = { ok: true } | { ok: false; element: string; field: string; rule: string }
const OK: Verdict = { ok: true }
const fail = (element: string, field: string, rule: string): Verdict => ({ ok: false, element, field, rule })

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** A day on the calendar, `YYYY-MM-DD`. `2026-99-99` and `2026-02-30` are not. */
function isRealDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const t = Date.parse(`${s}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s
}

/** The rule a present value breaks, or null. Never looks at anything but the one value. */
function ruleBroken(s: FieldSpec, v: unknown): string | null {
  if (v === null) return s.nullable ? null : 'null'
  switch (s.kind) {
    case 'string': if (typeof v !== 'string') return 'kind'; break
    case 'int': if (typeof v !== 'number' || !Number.isInteger(v)) return 'kind'; break
    case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) return 'kind'; break
    case 'bool': if (typeof v !== 'boolean') return 'kind'; break
    case 'date': if (typeof v !== 'string') return 'kind'; if (!isRealDay(v)) return 'date'; break
    case 'datePrefix': if (typeof v !== 'string') return 'kind'; if (!isRealDay(v.slice(0, 10))) return 'date'; break
    case 'object': if (!isObj(v)) return 'kind'; break
  }
  if (typeof v === 'number') {
    if (s.min !== undefined && v < s.min) return 'min'
    if (s.max !== undefined && v > s.max) return 'max'
  }
  if (typeof v === 'string' && s.minLength !== undefined && v.length < s.minLength) return 'minLength'
  if (s.oneOf && !s.oneOf.includes(v as string | number | boolean)) return 'oneOf'
  return null
}

/** A dotted path's value, and whether every step of it is there. */
function at(o: Record<string, unknown>, path: string): { present: boolean; value: unknown } {
  let cur: unknown = o
  for (const p of path.split('.')) {
    if (!isObj(cur) || !(p in cur)) return { present: false, value: undefined }
    cur = cur[p]
  }
  return { present: true, value: cur }
}

function check(s: FieldSpec, present: boolean, value: unknown, field: string, element: string): Verdict {
  if (!present) return s.optional ? OK : fail(element, field, 'required')
  const rule = ruleBroken(s, value)
  return rule ? fail(element, field, rule) : OK
}

/** The request an answer is checked against: the brand whose numbers are drawn, the window, and the metrics asked for.
 *  Every Dash request of the tab carries these names, so a getter passes its own request. */
export type RawRequest = { brandId: number | string; startDate: string; endDate: string; metrics?: readonly string[] }

/** Enforces RAW on one Dash answer. Reports the element, field and rule, never a value. A brand with no YouTube account
 *  passes with nothing to check: its parts draw no data (spec section 5). */
export function validateRaw(answer: 'tiles' | 'graph' | 'content', value: unknown, req: RawRequest): Verdict {
  const data = isObj(value) && isObj(value.data) ? value.data : null
  if (answer !== 'content' && youtubeNotConnected(answer, value, req)) return OK
  if (answer === 'tiles') return checkTiles(data, req)
  if (answer === 'graph') return checkGraph(data, req)
  return checkContent(data, req)
}

type Data = Record<string, unknown> | null

/** The entry of the brand asked for, the one the getter draws. */
const brandEntry = (data: Data, req: RawRequest): unknown => data?.[String(req.brandId)]

/** Dash says the brand asked for has no YouTube account connected, and the answer holds no YouTube number (PR 779 review,
 *  read on five brands 2026-12-15). Its entry lists YOUTUBE in disconnected_channels, each tile metric is
 *  `{ YOUTUBE: { value: null } }` in place of `{ value }`, a daily graph has no data.metrics, and the video list is
 *  empty. Both parts of the test are needed: a missing data.metrics alone is also what a malformed graph looks like, and a
 *  number beside the flag is checked as any other answer. */
export function youtubeNotConnected(answer: 'tiles' | 'graph' | 'content', value: unknown, req: RawRequest): boolean {
  const data = isObj(value) && isObj(value.data) ? value.data : null
  const brand = brandEntry(data, req)
  if (!data || !isObj(brand) || !Array.isArray(brand.disconnected_channels) || !brand.disconnected_channels.includes('YOUTUBE')) return false
  if (answer === 'graph') return !('metrics' in data)
  if (answer === 'content') return Array.isArray(data.content) && data.content.length === 0
  const metrics = brand.metrics
  return isObj(metrics) && RAW.tiles.fields.every((s) => {
    const m = metrics[s.name]
    return isObj(m) && !('value' in m) && isObj(m.YOUTUBE) && m.YOUTUBE.value === null
  })
}

function checkTiles(data: Data, req: RawRequest): Verdict {
  const brand = brandEntry(data, req)
  if (!isObj(brand) || brand.data_type !== 'BRAND' || !isObj(brand.metrics)) return fail('A1', 'data[brandId]', 'required')
  for (const s of RAW.tiles.fields) {
    const m = brand.metrics[s.name]
    if (!isObj(m) || !('value' in m)) return fail(s.element!, s.name, 'required')
    for (const part of ['value', 'context'] as const) {
      if (!(part in m)) continue
      const r = check(s, true, m[part], s.name, s.element!)
      if (!r.ok) return r
    }
  }
  return OK
}

/** data.metrics[METRIC].ALL_CHANNELS[day], the shape every graph getter reads (followers.ts:9). A metric asked for must be
 *  there under that key, or a changed format would draw as a quiet month. An empty series is a quiet window and passes. */
function checkGraph(data: Data, req: RawRequest): Verdict {
  const metrics = data && isObj(data.metrics) ? data.metrics : null
  if (!metrics) return fail('G1', 'data.metrics', 'required')
  for (const name of req.metrics ?? []) {
    const s = RAW.graph.series.find((x) => x.name === name)
    if (!s) return fail('G1', name, 'unknown')
    if (!(name in metrics)) return fail(s.element!, name, 'required')
    const entry = metrics[name]
    if (isObj(entry) && !('ALL_CHANNELS' in entry)) return fail(s.element!, `${name}.ALL_CHANNELS`, 'required')
  }
  const [from, to] = [req.startDate.slice(0, 10), req.endDate.slice(0, 10)]
  for (const s of RAW.graph.series) {
    const byChannel = metrics[s.name]
    if (byChannel === undefined) continue
    if (!isObj(byChannel)) return fail(s.element!, s.name, 'kind')
    for (const days of Object.values(byChannel)) {
      if (!isObj(days)) return fail(s.element!, s.name, 'kind')
      for (const [day, v] of Object.entries(days)) {
        if (!isRealDay(day)) return fail(s.element!, s.name, 'date')
        if (day < from || day > to) return fail(s.element!, s.name, 'window')
        const r = check(s, true, v, s.name, s.element!)
        if (!r.ok) return r
      }
    }
  }
  return OK
}

function checkContent(data: Data, req: RawRequest): Verdict {
  if (!data || !Array.isArray(data.content)) return fail('V1', 'data.content', 'required')
  let fewest = Infinity
  for (const post of data.content) {
    if (!isObj(post)) return fail('V1', 'data.content', 'kind')
    for (const s of RAW.content.post) {
      const { present, value: v } = at(post, s.name)
      // A field under an absent optional parent (image) is absent, not a broken parent.
      const r = check(s, present, v, s.name, s.element!)
      if (!r.ok) return r
    }
    // Top and Lowest are the two ends of Dash's own order (youtubeLists), so the order is part of the answer.
    const views = at(post, 'youtube.views').value
    if (typeof views !== 'number') continue
    if (views > fewest) return fail('V1', 'youtube.views', 'order')
    fewest = views
  }
  const brand = brandEntry(data, req)
  if (!isObj(brand)) return data.content.length ? fail('C6', 'data[brandId]', 'required') : OK
  for (const s of RAW.content.brand) {
    const r = check(s, s.name in brand, brand[s.name], `data[brandId].${s.name}`, s.element!)
    if (!r.ok) return r
  }
  return OK
}

function checkClosed(fields: readonly FieldSpec[], value: unknown, prefix: string, element: string): Verdict {
  if (!isObj(value)) return fail(element, prefix || element, 'kind')
  const known = new Set(fields.map((s) => s.name))
  for (const k of Object.keys(value)) if (!known.has(k)) return fail(element, `${prefix}${k}`, 'extra')
  for (const s of fields) {
    const r = check(s, s.name in value, value[s.name], `${prefix}${s.name}`, element)
    if (!r.ok) return r
    if (s.kind === 'object' && s.fields && value[s.name] != null) {
      const inner = checkClosed(s.fields, value[s.name], `${prefix}${s.name}.`, element)
      if (!inner.ok) return inner
    }
  }
  return OK
}

/** Enforces OUTPUTS (closed) on one drawn value: a tile, a graph point or a video. */
export function validateOutput(name: keyof typeof OUTPUTS, value: unknown): Verdict {
  return checkClosed(OUTPUTS[name], value, '', name)
}

function sampleOf(fields: readonly FieldSpec[]): Record<string, unknown> {
  const o: Record<string, unknown> = {}
  for (const s of fields) {
    switch (s.kind) {
      case 'string': o[s.name] = s.oneOf ? s.oneOf[0] : 'x'; break
      case 'int': o[s.name] = Math.max(s.min ?? 0, 0); break
      case 'number': o[s.name] = Math.max(s.min ?? 0, 0); break
      case 'bool': o[s.name] = false; break
      case 'date': o[s.name] = '2026-11-01'; break
      case 'datePrefix': o[s.name] = '2026-11-03T14:05:00Z'; break
      case 'object': o[s.name] = sampleOf(s.fields ?? []); break
    }
  }
  return o
}

/** A valid value for an output. Used by tests. */
export function sampleOutput(name: keyof typeof OUTPUTS): Record<string, unknown> {
  return sampleOf(OUTPUTS[name])
}
