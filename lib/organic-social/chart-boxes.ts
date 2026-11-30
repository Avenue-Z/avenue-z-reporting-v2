// lib/organic-social/chart-boxes.ts
// The analysis box under each design kit chart on the Organic Social tabs (#539; spec
// docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md, sections 3 and 4.1). Each box is commentary under its own
// view key, as the Social Listening boxes are (social-listening/boxes.ts), so drafts, approval and history work as on
// every other box. The list is fixed: an id is part of a stored view key, so renaming one orphans its rows. Plain data,
// safe to import from server and client code. Never imports lib/commentary/views.ts (it imports this file).
import { CHANNELS, CHANNEL_LABEL, type DashChannel } from './metrics'

type Ch = Lowercase<DashChannel>

/** A tab that has chart boxes: Overview or a platform tab. */
export type ChartBoxTab = 'overview' | Ch

/** What a box sits under. The KPI kinds are Overview's KPI Check-In cards, one per platform. */
export type ChartKind = 'followers' | 'engagements' | 'ytd-followers' | 'ytd-views' | `kpi-${Ch}`

type PlatformId = `${Ch}:${'followers' | 'engagements' | 'ytd-followers' | 'ytd-views'}`
type OverviewId = 'overview:engagements' | `overview:kpi-${Ch}`
/** One box. X has no year to date graphs (the YTD sections return null on it), so it has no YTD ids. */
export type ChartBoxId = Exclude<PlatformId, 'twitter:ytd-followers' | 'twitter:ytd-views'> | OverviewId

/** Every box's view key starts with this. */
export const CHART_BOX_PREFIX = 'organic-social:chart:' as const

const lower = (c: DashChannel) => c.toLowerCase() as Ch

/** The 24 ids: each platform in CHANNELS order (follower graph, engagement graph, then the two YTD graphs except on X),
 *  then Overview's engagement graph and one KPI card per platform. */
export const CHART_BOX_IDS: readonly ChartBoxId[] = [
  ...CHANNELS.flatMap((c) => {
    const t = lower(c)
    const trends = [`${t}:followers`, `${t}:engagements`] as ChartBoxId[]
    return c === 'TWITTER' ? trends : [...trends, `${t}:ytd-followers`, `${t}:ytd-views`] as ChartBoxId[]
  }),
  'overview:engagements',
  ...CHANNELS.map((c) => `overview:kpi-${lower(c)}` as ChartBoxId),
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

const KIND_LABEL: Record<'followers' | 'engagements' | 'ytd-followers' | 'ytd-views', string> = {
  followers: 'Follower Growth Graph',
  engagements: 'Engagement Graph',
  'ytd-followers': 'Follower Growth, Year to Date',
  'ytd-views': 'Views, Year to Date',
}
const CHANNEL_OF = Object.fromEntries(CHANNELS.map((c) => [lower(c), c])) as Record<Ch, DashChannel>

function label(id: ChartBoxId): string {
  const [tab, kind] = id.split(':') as [ChartBoxTab, ChartKind]
  if (tab === 'overview') {
    if (kind === 'engagements') return 'Overview, Engagement Over Time'
    return `Overview, KPI Check-In, ${CHANNEL_LABEL[CHANNEL_OF[kind.slice(4) as Ch]]}`
  }
  return `${CHANNEL_LABEL[CHANNEL_OF[tab]]}, ${KIND_LABEL[kind as keyof typeof KIND_LABEL]}`
}

/** Each box's "<tab>, <chart>" name as on screen, for the commentary registry label. */
export const CHART_BOX_LABEL = Object.fromEntries(CHART_BOX_IDS.map((id) => [id, label(id)])) as Record<ChartBoxId, string>
