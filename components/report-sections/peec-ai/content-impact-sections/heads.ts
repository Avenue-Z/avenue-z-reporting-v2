// The title and description of every Content Impact section, shared by the section and the placeholder drawn while it loads.
// A plain module: the table is a client component, and a server component cannot read a string out of a 'use client' file.

export type Head = { title: string; description?: string }

export const CONTENT: Head = {
  title: 'Content performance',
  description: 'See where each page is represented in AI citations, how often it is being retrieved, and whether that exposure is translating into referral traffic and meaningful on-site behavior.',
}

export const DISCOVERY: Head = {
  title: 'How quickly does new content get found?',
  description: "For new content: days from publish date to the first visit by a person arriving from search, and from an AI answer (ChatGPT, Perplexity, Gemini…). Crawler visits don't count. Measured from publish date to today, whatever range is selected.",
}

export const MOMENTUM: Head = { title: 'Which pages are gaining or losing momentum?' }

export const CRAWLERS: Head = {
  title: 'AI crawler visits vs. human visits, by page',
  description: 'See which pages are being crawled most by AI systems and how that compares with the human traffic those pages generate. Crawler visits come from Profound and count AI assistant, training and agent bots, not search-engine indexing. Human visits are GA4 sessions, excluding visits referred by AI tools. Follows the selected date range.',
}

export const GAPS: Head = {
  title: 'Prompt gaps',
  description: "Tracked prompts where no owned page is cited, was cited last period but isn't now, or where our average position fell, compared with the previous period.",
}
