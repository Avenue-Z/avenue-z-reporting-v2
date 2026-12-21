// lib/organic-social/chart-boxes.ts
// The analysis box under each design kit chart on the Organic Social tabs (#539; spec
// docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md, sections 3 and 4.1). Each box is commentary under its own
// view key, as the Social Listening boxes are (social-listening/boxes.ts), so drafts, approval and history work as on
// every other box. The list is fixed: an id is part of a stored view key, so renaming one orphans its rows. Plain data,
// safe to import from server and client code. Never imports lib/commentary/views.ts (it imports this file).
import { CHANNELS, CHANNEL_LABEL, OVERVIEW_CHANNELS, type DashChannel } from './metrics'
import { graphs } from './youtube/contract'

type Ch = Lowercase<DashChannel>

/** A tab that has chart boxes: Overview or a platform tab. */
export type ChartBoxTab = 'overview' | Ch

/** What a box sits under. The KPI kinds are Overview's KPI Check-In cards, one per platform. */
export type ChartKind = PlatformKind | `kpi-${Ch}`
/** The last two are YouTube's only (spec 2026-12-14-youtube-tab-design.md 4.3). avg-view-duration's graph is off the tab
 *  (Jasmine, 2026-12-16), so its box is never drawn; its id stays, as every id does. */
type PlatformKind = 'followers' | 'engagements' | 'ytd-followers' | 'ytd-views' | 'avg-view-duration' | 'video-views'

type PlatformId = `${Ch}:${PlatformKind}`
type OverviewId = 'overview:engagements' | `overview:kpi-${Ch}`
/** One box. Every platform has the four, X included: ytd-review@2/@5 draw nothing on X, but Renaissance's ytd-review@4
 *  (and its kit form @6) draws YTD on every platform tab (ytd-review-locked.tsx), so X needs its two YTD boxes. */
export type ChartBoxId = PlatformId | OverviewId

/** Every box's view key starts with this. */
export const CHART_BOX_PREFIX = 'organic-social:chart:' as const

const lower = (c: DashChannel) => c.toLowerCase() as Ch

/** The kinds a platform tab has boxes for. Every platform has the four, except YouTube: one for each of its outline's four
 *  daily graphs, three of them drawn, and no YTD (spec 2026-12-14-youtube-tab-design.md 4.3 and 2b). */
const STANDARD_KINDS: readonly PlatformKind[] = ['followers', 'engagements', 'ytd-followers', 'ytd-views']
const KINDS_BY_CHANNEL: Partial<Record<DashChannel, readonly PlatformKind[]>> = {
  YOUTUBE: ['followers', 'avg-view-duration', 'video-views', 'engagements'],
}
const OVERVIEW_PLATFORMS = OVERVIEW_CHANNELS(CHANNELS)

/** The 30 ids: each Overview platform in CHANNELS order (follower graph, engagement graph, then the two YTD graphs), then
 *  Overview's engagement graph and one KPI card per Overview platform (the 26 before YouTube, in their order), then
 *  YouTube's four. An id is part of a stored view key, so the first 26 never move. */
export const CHART_BOX_IDS: readonly ChartBoxId[] = [
  ...OVERVIEW_PLATFORMS.flatMap((c) => STANDARD_KINDS.map((k) => `${lower(c)}:${k}` as ChartBoxId)),
  'overview:engagements',
  ...OVERVIEW_PLATFORMS.map((c) => `overview:kpi-${lower(c)}` as ChartBoxId),
  ...CHANNELS.filter((c) => KINDS_BY_CHANNEL[c]).flatMap((c) => KINDS_BY_CHANNEL[c]!.map((k) => `${lower(c)}:${k}` as ChartBoxId)),
]

const ID_SET: ReadonlySet<string> = new Set(CHART_BOX_IDS)

/** The tab a part is on: its channel lowercased, or Overview when it has none. */
export function chartBoxTab(channel: DashChannel | null): ChartBoxTab {
  return channel ? lower(channel) : 'overview'
}

/** The box id for a chart on a tab, or null when that tab has no such box. */
export function chartBoxId(tab: ChartBoxTab, kind: ChartKind): ChartBoxId | null {
  const id = `${tab}:${kind}`
  return ID_SET.has(id) ? (id as ChartBoxId) : null
}

/** The commentary view key of one box. */
export function chartBoxViewKey<I extends ChartBoxId>(id: I): `${typeof CHART_BOX_PREFIX}${I}` {
  return `${CHART_BOX_PREFIX}${id}`
}

/** Every box key on one tab starts with this; the tab reads all its boxes in one query with it. */
export function chartBoxTabPrefix(tab: ChartBoxTab): `${typeof CHART_BOX_PREFIX}${ChartBoxTab}:` {
  return `${CHART_BOX_PREFIX}${tab}:`
}

const KIND_LABEL: Record<PlatformKind, string> = {
  followers: 'Follower Growth Graph',
  engagements: 'Engagement Graph',
  'ytd-followers': 'Follower Growth, Year to Date',
  'ytd-views': 'Views, Year to Date',
  'avg-view-duration': 'Avg. View Duration Over Time',
  'video-views': 'Video Views Over Time',
}
/** YouTube's boxes carry its outline's graph titles (the contract's G1 to G4). */
const YOUTUBE_KIND_LABEL = Object.fromEntries(graphs().map((g) => [g.key!, g.label])) as Partial<Record<PlatformKind, string>>
const CHANNEL_OF = Object.fromEntries(CHANNELS.map((c) => [lower(c), c])) as Record<Ch, DashChannel>

function label(id: ChartBoxId): string {
  const [tab, kind] = id.split(':') as [ChartBoxTab, ChartKind]
  if (tab === 'overview') {
    if (kind === 'engagements') return 'Overview, Engagement Over Time'
    return `Overview, KPI Check-In, ${CHANNEL_LABEL[CHANNEL_OF[kind.slice(4) as Ch]]}`
  }
  const k = kind as PlatformKind
  return `${CHANNEL_LABEL[CHANNEL_OF[tab]]}, ${(CHANNEL_OF[tab] === 'YOUTUBE' ? YOUTUBE_KIND_LABEL[k] : undefined) ?? KIND_LABEL[k]}`
}

/** Each box's "<tab>, <chart>" name as on screen, for the commentary registry label. */
export const CHART_BOX_LABEL = Object.fromEntries(CHART_BOX_IDS.map((id) => [id, label(id)])) as Record<ChartBoxId, string>
