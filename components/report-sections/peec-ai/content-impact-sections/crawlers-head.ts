// The title and description of the AI crawler section, shared by the section and its placeholder. Apart from heads.ts for the
// same reason as gaps-head.ts: staff can hide the section from a client, whose browser must then not get them. (The chart's own labels are in
// bot-vs-human-scatter.tsx, a client component, so they are in the portal's shared JavaScript either way; no data is.)
import type { Head } from './heads'

export const CRAWLERS: Head = {
  title: 'AI crawler visits vs. human visits, by page',
  description: 'See which pages are being crawled most by AI systems and how that compares with the human traffic those pages generate. Crawler visits come from Profound and count AI assistant, training and agent bots, not search-engine indexing. Human visits are GA4 sessions, excluding visits referred by AI tools. Follows the selected date range.',
}
