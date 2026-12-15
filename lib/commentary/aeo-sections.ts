// lib/commentary/aeo-sections.ts
// The analysis box under each section of the three AEO tabs, and each tab's Recommendations box. Each box is commentary
// under its own view key (`<tab>:section:<id>`, or `<tab>:recommendations`), so drafts, approval and history work as on
// every other box. The ids are part of stored view keys and never change once shipped: renaming one orphans its rows.
// Plain data, never imports views.ts (it imports this file), as organic-social/chart-boxes.ts does.
export const AEO_SECTION_BOXES = {
  'peec-ai': { kpis: 'Snapshot KPIs', visibility: 'Visibility vs Competitors', models: 'Performance by AI Model', topics: 'Topics & Prompts', sources: 'Cited Sources' },
  'peec-ai:content-impact': { kpis: 'At a glance', content: 'Content performance', discovery: 'Time to first visit', momentum: 'Momentum', crawlers: 'AI crawlers vs. people' },
  'peec-ai:technical-audit': { health: 'Health scores', change: 'Change over time', issues: 'Issues to investigate' },
} as const

export type AeoTabKey = keyof typeof AEO_SECTION_BOXES
export type AeoSectionId<T extends AeoTabKey> = keyof (typeof AEO_SECTION_BOXES)[T] & string
export type AeoSectionViewKey = { [T in AeoTabKey]: `${T}:section:${AeoSectionId<T>}` }[AeoTabKey]
export type AeoRecommendationsViewKey = `${AeoTabKey}:recommendations`

/** The commentary view key of one section box. */
export function aeoSectionViewKey<T extends AeoTabKey>(tab: T, id: AeoSectionId<T>): AeoSectionViewKey {
  return `${tab}:section:${id}` as AeoSectionViewKey
}

/** Every section box key of a tab starts with this; a tab reads all its boxes in one query with it. */
export function aeoSectionPrefix(tab: AeoTabKey): string {
  return `${tab}:section:`
}
