// lib/organic-social/social-listening/overview.ts
// The four Overview cards of a Talkwalker brand export: their fixed ids and labels, used by the parser (to find a shifted
// card) and by the page (to pick a card's hint). Plain data.

/** A card's fixed id, by its position in the export's Overview widget: the parser reads its four cards from fixed rows
 *  (export-parse.ts OVERVIEW_ROWS), and three real exports list them in this order (checked 2026-11-30). The tooltip table is
 *  keyed by it, never by the label text the export carries. */
export const SL_OVERVIEW_IDS = ['most-active-author', 'most-influential-author', 'most-active-site', 'most-influential-site'] as const
export type SlOverviewId = (typeof SL_OVERVIEW_IDS)[number]
export const OVERVIEW_LABELS: Record<SlOverviewId, string> = {
  'most-active-author': 'most active author',
  'most-influential-author': 'most influential author',
  'most-active-site': 'most active site',
  'most-influential-site': 'most influential site',
}
/** A card's label as compared: single spaces, lower case. */
export const overviewLabelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase()
const KNOWN = new Set(Object.values(OVERVIEW_LABELS))
export const isOverviewLabel = (label: string): boolean => KNOWN.has(overviewLabelKey(label))
