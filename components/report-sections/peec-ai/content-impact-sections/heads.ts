// The title and description of every Content Impact section, shared by the section and the placeholder drawn while it loads.
// A plain module: the table is a client component, and a server component cannot read a string out of a 'use client' file.
// The table brings this file to every viewer's browser, so the blocks that can be hidden from clients have their own:
// gaps-head.ts and crawlers-head.ts.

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
