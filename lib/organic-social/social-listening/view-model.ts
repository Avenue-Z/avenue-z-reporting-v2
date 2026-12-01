// lib/organic-social/social-listening/view-model.ts
// Everything one topic of the Social Listening tab shows, decided in one pure function (spec
// docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, sections 5, 7 and 9). The components only render this,
// so every rule about who sees what, and every number and change, is tested here. No I/O.
import { monthTitle } from '../reporting-months'
import type { SlBoxId } from './boxes'
import { brandThemeColor, mediaColor, themeTone } from './colors'
import { authorBaseline, authorChanges, mediaBaseline, mediaChanges, pct, pointsChange, posNeu, presentedValues, prevMonth, tileChange, ytdSeries, type SlPct, type YtdPoint } from './compare'
import { MAX_IMAGES, MAX_POSTS } from './posts'
import { applyPicks, perMention, sortAuthors, type SlAuthorSort } from './picks'
import { currentUpload, presentedUpload } from './select'
import { clientTrends } from './trends'
import type { SlDay, SlExport, SlMonth, SlMonthData, SlPost, SlSentimentCounts, SlTopic, SlTrendLists, SlUpload } from './types'

export type SlSettingView = { brandTopic: string; industryTopic: string | null; industrySample: number | null }

export type SlViewInput = {
  topic: SlTopic
  /** The served month. */
  month: SlMonth
  /** The served month is the live month (staff only; a client is never served it). */
  live: boolean
  /** A client role, or any export: the client's view (spec section 9, R2-1). */
  clientView: boolean
  setting: SlSettingView
  data: SlMonthData
  /** Boxes with approved text a client would see this month (clientMonthEntry). */
  approvedBoxes: ReadonlySet<SlBoxId>
  /** The authors table's order (slsort, Unit F); posts when absent. */
  sort?: SlAuthorSort
}

/** A tile's fixed id (Unit B): the tooltip table is keyed by it, never by the title text a later copy change could alter. */
export type SlTileId = 'results' | 'unique-authors' | 'engagement' | 'potential-reach' | 'positive' | 'neutral' | 'negative'
export type SlTile = { id: SlTileId; title: string; value: number | null; change?: number; points?: number | null; unit?: '%' }
export type SlMediaRow = { media: string; count: number; pct: number; change: number | null; color: string }
export type SlCrossRow = { media: string; total: number } & SlSentimentCounts
type Influencer = NonNullable<SlExport['influencers']>[number]
/** An author row as the table shows it (Unit F): its posts change, whether the month shows it (staff see every author, a
 *  client only the shown ones), and reach and engagement per mention (Q4). */
export type SlAuthorRow = Influencer & { change: number | null; shown: boolean; reachPer: number | null; engagementPer: number | null }

/** An overview card's fixed id, by its position in the export's Overview widget: the parser reads its four cards from
 *  fixed rows (export-parse.ts OVERVIEW_ROWS), and three real exports list them in this order (checked 2026-11-30). The
 *  tooltip table is keyed by it, never by the label text the export carries. */
export const SL_OVERVIEW_IDS = ['most-active-author', 'most-influential-author', 'most-active-site', 'most-influential-site'] as const
export type SlOverviewId = (typeof SL_OVERVIEW_IDS)[number]
const OVERVIEW_LABELS: Record<SlOverviewId, string> = {
  'most-active-author': 'most active author',
  'most-influential-author': 'most influential author',
  'most-active-site': 'most active site',
  'most-influential-site': 'most influential site',
}
/** The id of the card at `index`, or null when its label is not that position's card (a reordered or renamed export), so
 *  a card never takes another card's hint. */
export function slOverviewId(index: number, label: string): SlOverviewId | null {
  const id = SL_OVERVIEW_IDS[index]
  if (!id) return null
  return label.trim().replace(/\s+/g, ' ').toLowerCase() === OVERVIEW_LABELS[id] ? id : null
}
export type SlOverviewCard = NonNullable<SlExport['overview']>[number] & { shown: boolean; id: SlOverviewId | null }

export type SlReadyView = {
  results: number
  /** "vs <previous month> report". */
  changeLabel: string
  hasPrevious: boolean
  tiles: SlTile[]
  daily: SlDay[]
  dailyBySentiment: NonNullable<SlExport['dailyBySentiment']>
  sentiment: { counts: SlSentimentCounts; pct: SlPct; change: { pos: number | null; neu: number | null; neg: number | null } }
  owned: { counts: SlSentimentCounts; pct: SlPct; total: number } | null
  cross: SlCrossRow[]
  media: SlMediaRow[]
  /** What the media change compares with: the delivered report's counts, last month's export, or nothing (plan 2026-11-24, D4). */
  mediaVs: 'report' | 'export' | null
  ytd: YtdPoint[]
  posNeu: { month: SlMonth; value: number | null }[]
  reddit: YtdPoint[] | null
  themes: { theme: string; share: number; color: string }[]
  /** How the cloud's colours read (Unit H, F15): by sentiment (brand always; industry once every theme's colour is one of the
   *  five sentiment colours, which Savannah's widget change gives), or decoration (an industry export with any other colour,
   *  as every industry export is today). */
  themeColors: 'sentiment' | 'decoration'
  influencers: SlAuthorRow[]
  overview: SlOverviewCard[]
}

export type SlTopicView = {
  topic: SlTopic
  month: SlMonth
  monthTitle: string
  state: 'ready' | 'missing' | 'not-ready' | 'live'
  liveText: string | null
  staffNotes: string[]
  sampleLine: string | null
  ready: SlReadyView | null
  show: { owned: boolean; conv: boolean; takeaways: boolean; keywords: boolean; posts: boolean; trends: boolean }
  posts: SlPost[]
  trends: { lists: SlTrendLists | null; draft: { lists: SlTrendLists; status: 'draft' | 'approved' } | null }
}

export const NOT_READY_TEXT = "This month's social listening report isn't ready yet."
const HISTORY_NOTE = "This month also has a delivered report on record. Later months compare with the report's numbers."
const REUPLOAD_NOTE = 'This export was uploaded after the month opened to the client. Later months still compare with the earlier numbers.'
const GROUP_ORDER = { social: 0, forum: 1, web: 2 } as const

const keyOf = (year: number, m: number) => `${year}-${String(m).padStart(2, '0')}`

/** The months the page reads: January to the served month of its year, and the month before the served month (the
 *  previous year's December when it is January). */
export function servedMonths(month: SlMonth): SlMonth[] {
  const [y, m] = month.split('-').map(Number)
  const out = Array.from({ length: m }, (_, i) => keyOf(y, i + 1))
  const prev = prevMonth(month)
  return out.includes(prev) ? out : [prev, ...out]
}

const uploadsOf = (data: SlMonthData, month: SlMonth, topic: SlTopic): SlUpload[] =>
  data.uploads.filter((u) => u.month === month && u.topic === topic)

/** Which pills show. Staff: Brand always, Industry whenever the client has an industry topic. A client: nothing without a
 *  brand upload (the whole tab is the not-ready text), and Industry only with an industry upload (section 5). */
export function topicPills(i: { month: SlMonth; data: SlMonthData; setting: SlSettingView; clientView: boolean }): { brand: boolean; industry: boolean } {
  const hasIndustryTopic = i.setting.industryTopic !== null
  if (!i.clientView) return { brand: true, industry: hasIndustryTopic }
  if (!currentUpload(uploadsOf(i.data, i.month, 'brand'))) return { brand: false, industry: false }
  return { brand: true, industry: hasIndustryTopic && currentUpload(uploadsOf(i.data, i.month, 'industry')) !== null }
}

const splitPct = (c: SlSentimentCounts, total: number): SlPct => ({ pos: pct(c.pos, total), neu: pct(c.neu, total), neg: pct(c.neg, total) })
const sum = (c: SlSentimentCounts) => c.pos + c.neu + c.neg

function readyView(topic: SlTopic, month: SlMonth, d: SlExport, data: SlMonthData, clientView: boolean, sort: SlAuthorSort): SlReadyView {
  const prev = presentedValues(prevMonth(month), topic, data.history, data.uploads)
  const sentPct = splitPct(d.sentiment, d.results)
  const point = (k: keyof SlPct) => pointsChange(sentPct[k], prev ? { pct: prev.pct[k], whole: prev.whole } : null)
  const change = { pos: point('pos'), neu: point('neu'), neg: point('neg') }

  const tiles: SlTile[] = topic === 'brand'
    ? [
        { id: 'results', title: 'Results', value: d.results, change: tileChange(d.results, prev?.results) },
        { id: 'unique-authors', title: 'Unique authors', value: d.uniqueAuthors ?? null, change: d.uniqueAuthors === undefined ? undefined : tileChange(d.uniqueAuthors, prev?.uniqueAuthors) },
        { id: 'engagement', title: 'Engagement', value: d.engagement ?? null, change: d.engagement === undefined ? undefined : tileChange(d.engagement, prev?.engagement) },
        { id: 'potential-reach', title: 'Potential reach', value: d.potentialReach ?? null, change: d.potentialReach === undefined ? undefined : tileChange(d.potentialReach, prev?.potentialReach) },
      ]
    : [
        { id: 'results', title: 'Results', value: d.results, change: tileChange(d.results, prev?.results) },
        { id: 'positive', title: 'Positive', value: sentPct.pos, points: change.pos, unit: '%' },
        { id: 'neutral', title: 'Neutral', value: sentPct.neu, points: change.neu, unit: '%' },
        { id: 'negative', title: 'Negative', value: sentPct.neg, points: change.neg, unit: '%' },
      ]

  const mediaTotal = d.sentimentByMedia.reduce((a, r) => a + sum(r), 0)
  const mBase = mediaBaseline(prevMonth(month), topic, data.history, data.uploads)
  const mChanges = mediaChanges(d, mBase?.counts ?? null)
  const media = d.sentimentByMedia
    .map((r) => ({ media: r.media, count: sum(r), pct: pct(sum(r), mediaTotal), change: mChanges.get(r.media) ?? null, color: mediaColor(r.media) }))
    .sort((a, b) => b.count - a.count)
  const cross = d.sentimentByMedia.map((r) => ({ media: r.media, pos: r.pos, neu: r.neu, neg: r.neg, total: sum(r) })).sort((a, b) => b.total - a.total)

  const ytd = ytdSeries(d, data.history, data.uploads, 'all')
  // Authors (Unit F): the posts change against what the client saw last month, the team's picks for this month, and the
  // chosen order. A client gets only the shown authors and cards.
  const aChanges = authorChanges(d, authorBaseline(prevMonth(month), topic, data.history, data.uploads))
  const picked = applyPicks(d.influencers ?? [], d.overview ?? [], data.picks ?? [])
  const authors: SlAuthorRow[] = (d.influencers ?? []).map((i) => ({
    ...i, change: aChanges.get(i.authorId) ?? null, shown: picked.authors.get(i.authorId) ?? false,
    reachPer: perMention(i.reach, i.posts), engagementPer: perMention(i.engagement, i.posts),
  }))
  // Unit H: the industry cloud reads sentiment only when the export's colours are all sentiment colours; one stray colour
  // means the widget was not set to sentiment, and the colours stay decoration.
  const bySentiment = topic === 'brand' || (d.themes.length > 0 && d.themes.every((t) => themeTone(t.color) !== null))
  const cards: SlOverviewCard[] = (d.overview ?? []).map((c, i) => ({ ...c, shown: picked.cards.get(c.label) ?? true, id: slOverviewId(i, c.label) }))
  return {
    results: d.results,
    changeLabel: `vs ${monthTitle(prevMonth(month))} report`,
    hasPrevious: prev !== null,
    tiles,
    daily: d.daily,
    dailyBySentiment: d.dailyBySentiment ?? [],
    sentiment: { counts: d.sentiment, pct: sentPct, change },
    owned: d.ownedExcluded ? { counts: d.ownedExcluded, pct: splitPct(d.ownedExcluded, sum(d.ownedExcluded)), total: sum(d.ownedExcluded) } : null,
    cross,
    media,
    mediaVs: mBase?.source ?? null,
    ytd,
    posNeu: topic === 'brand' ? ytd.map((p) => ({ month: p.month, value: p.value ? posNeu(p.value) : null })) : [],
    reddit: topic === 'brand' ? ytdSeries(d, data.history, data.uploads, 'reddit') : null,
    themes: d.themes.map((t) => ({ theme: t.theme, share: t.share, color: bySentiment ? brandThemeColor(t.color) : t.color })),
    themeColors: bySentiment ? 'sentiment' : 'decoration',
    influencers: sortAuthors(clientView ? authors.filter((a) => a.shown) : authors, sort),
    overview: clientView ? cards.filter((c) => c.shown) : cards,
  }
}

/** One topic's view. */
export function buildTopicView(i: SlViewInput): SlTopicView {
  const { topic, month, clientView, data } = i
  const monthUploads = uploadsOf(data, month, topic)
  const current = currentUpload(monthUploads)
  const state: SlTopicView['state'] = current ? 'ready'
    : i.live && !clientView ? 'live'
    : clientView ? 'not-ready' : 'missing'

  const staffNotes: string[] = []
  if (!clientView && current) {
    if (data.history.some((h) => h.month === month && h.topic === topic)) staffNotes.push(HISTORY_NOTE)
    const presented = presentedUpload(monthUploads)
    if (presented && presented.id !== current.id) staffNotes.push(REUPLOAD_NOTE)
  }

  const box = (suffix: 'conv' | 'takeaways' | 'keywords' | 'posts') => i.approvedBoxes.has(`${topic === 'brand' ? 'b' : 'i'}-${suffix}` as SlBoxId)
  const posts = (clientView ? data.posts.filter((p) => p.status === 'approved') : data.posts)
    .filter((p) => p.month === month)
    .slice()
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.position - b.position)
  const shownPosts = (clientView ? posts.slice(0, MAX_POSTS) : posts).map((p) => ({ ...p, imageIds: p.imageIds.slice(0, MAX_IMAGES) }))

  const approvedLists = clientTrends(data.trends)
  const trends = {
    lists: approvedLists,
    draft: clientView || !data.trends ? null : { lists: data.trends.draft, status: data.trends.status },
  }
  const ready = current ? readyView(topic, month, current.data, data, clientView, i.sort ?? 'posts') : null
  const isBrand = topic === 'brand'
  return {
    topic,
    month,
    monthTitle: monthTitle(month),
    state,
    liveText: state === 'live' ? `Upload opens when ${monthTitle(month)} ends.` : null,
    staffNotes,
    sampleLine: topic === 'industry' && i.setting.industrySample !== null ? `The industry topic is a ${i.setting.industrySample}% sample of the conversation, by design.` : null,
    ready,
    show: {
      owned: ready?.owned != null,
      conv: !clientView || box('conv'),
      takeaways: !clientView || box('takeaways'),
      keywords: !clientView || box('keywords'),
      posts: isBrand && (!clientView || shownPosts.length > 0 || box('posts')),
      trends: isBrand && (!clientView || approvedLists !== null),
    },
    posts: isBrand ? shownPosts : [],
    trends,
  }
}
