// lib/organic-social/aeo-tab/graph-titles.ts
// The AEO Informed Social graph titles, as the outline writes them (spec 2026-11-12, R6). In lib, pure, so the analysis box labels
// (boxes.ts, which the commentary registry imports) can read them without reaching into components; the tab's copy.ts re-exports them.
import { graphOrder, type FourthGraph, type GraphId } from '../aeo-informed/graphs'

/** The fourth is "Citations on Instagram", or TikTok for a client whose fourthGraph says so (the outline: "Instagram, or other relevant
 *  social channels"). */
export const GRAPH_TITLE: Record<GraphId, string> = {
  used_as_source_all: 'Used as a source on Reddit, YouTube, Instagram, TikTok, and LinkedIn',
  citations_all: 'Citations on LinkedIn, TikTok, Reddit, YouTube, and Instagram',
  citations_linkedin: 'Citations on LinkedIn',
  citations_instagram: 'Citations on Instagram',
  citations_tiktok: 'Citations on TikTok',
}

/** The graphs the tab draws, in page order: four, or the first three when the client's setting hides the fourth (hideFourthGraph, feedback
 *  2026-12-01). One rule for the server section and the browser graphs. */
export function drawnGraphIds(fourth: FourthGraph, hideFourth = false): GraphId[] {
  const ids = graphOrder(fourth)
  return hideFourth ? ids.slice(0, 3) : ids
}
