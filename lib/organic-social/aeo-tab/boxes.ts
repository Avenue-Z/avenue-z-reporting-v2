// lib/organic-social/aeo-tab/boxes.ts
// The analysis box under each AEO Informed Social graph, one per graph per range (feedback 2026-12-01: "add the insight boxes for all
// month over month, year to date and all time"; spec docs/superpowers/specs/2026-12-01-aeo-tab-1201-feedback.md, section 4.5). Each box is
// commentary under its own view key, as the Organic Social chart boxes are (chart-boxes.ts), but under a prefix of this tab's own, so the
// Organic Social chart box prefix keeps covering only its 26. The list is fixed: an id is part of a stored view key, so renaming one orphans
// its rows. Plain data, safe for server and client. Never imports lib/commentary/views.ts (it imports this file).
import type { GraphId } from '../aeo-informed/graphs'
import { AEO_RANGE_LABEL, type AeoRange } from './params'
import { GRAPH_TITLE } from './graph-titles'

const RANGES: readonly AeoRange[] = ['month', 'ytd', 'all']
const GRAPHS = ['used-as-source', 'citations-all', 'citations-linkedin', 'citations-instagram', 'citations-tiktok'] as const
type BoxGraph = (typeof GRAPHS)[number]
export type AeoBoxId = `${AeoRange}:${BoxGraph}`

/** Every box key starts with this. It never matches the tab's own Insights key, 'organic-social:aeo-informed' (no trailing colon). */
export const AEO_BOX_PREFIX = 'organic-social:aeo-informed:chart:' as const

/** The 15 ids: each range, then each graph in page order. */
export const AEO_BOX_IDS: readonly AeoBoxId[] = RANGES.flatMap((r) => GRAPHS.map((g) => `${r}:${g}` as AeoBoxId))

const GRAPH_OF: Record<BoxGraph, GraphId> = {
  'used-as-source': 'used_as_source_all', 'citations-all': 'citations_all', 'citations-linkedin': 'citations_linkedin',
  'citations-instagram': 'citations_instagram', 'citations-tiktok': 'citations_tiktok',
}
const BOX_OF = Object.fromEntries(Object.entries(GRAPH_OF).map(([b, g]) => [g, b])) as Record<GraphId, BoxGraph>

/** The box under a graph for the range on screen. */
export function aeoBoxId(range: AeoRange, graph: GraphId): AeoBoxId {
  return `${range}:${BOX_OF[graph]}`
}

/** The commentary view key of one box. */
export function aeoBoxViewKey<I extends AeoBoxId>(id: I): `${typeof AEO_BOX_PREFIX}${I}` {
  return `${AEO_BOX_PREFIX}${id}`
}

/** "AEO Informed Social, <graph title>, <MoM|YTD|All time>", for the commentary registry. */
export const AEO_BOX_LABEL = Object.fromEntries(AEO_BOX_IDS.map((id) => {
  const [range, graph] = id.split(':') as [AeoRange, BoxGraph]
  return [id, `AEO Informed Social, ${GRAPH_TITLE[GRAPH_OF[graph]]}, ${AEO_RANGE_LABEL[range]}`]
})) as Record<AeoBoxId, string>
