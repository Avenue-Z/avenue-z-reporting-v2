// lib/organic-social/social-listening/tooltips.ts
// The definitions behind the "?" on every Social Listening tile, chart card and overview card (plan
// docs/superpowers/plans/2026-11-24-social-listening-feedback.md, Unit B; spec F2: "tool tips in the data pills", "for all
// these"). Every text is quoted word for word from Savannah's "Social Listening Tool Tips" (the outlines doc, read
// 2026-11-30), the Brand Sentiment Topic list for the brand page and the Industry Sentiment Topic list for the industry page.
// No text is invented: a spot her lists do not name (the industry Positive, Neutral and Negative tiles) has no entry and
// draws no hint. Keyed by tile and chart, never by client. Plain data, safe in server and client code.
import type { SlBoxId } from './boxes'
import type { SlTopic } from './types'
import type { SlOverviewId, SlTileId } from './view-model'

/** A tile is keyed by its topic and its fixed tile id ("brand:results", view-model.ts SlTileId); a chart card by its
 *  analysis box id ("b-daily", boxes.ts); an overview card by its fixed id (view-model.ts SL_OVERVIEW_IDS). Never by title
 *  text, which a copy change could alter (plan review round 1). */
export type SlTooltipTable = {
  tiles: ReadonlyMap<string, string>
  cards: ReadonlyMap<SlBoxId, string>
  overview: ReadonlyMap<SlOverviewId, string>
}

// Text used on both pages, worded the same in both of her lists.
const RESULTS_OVER_TIME = 'The volume of result changes throughout the selected period, helping to identify trends, spikes, or declines in conversation.'
const SENTIMENT_BY_MEDIA = 'Shows sentiment distribution across different media types, helping demonstrate where sentiment is strongest or weakest.'

export const SL_TOOLTIPS: SlTooltipTable = {
  tiles: new Map<string, string>([
    // Brand Sentiment Topic
    ['brand:results', 'The total number of mentions that match the selected topic keywords and filters, providing a snapshot of the volume of conversation about the brand.'], // Results
    ['brand:unique-authors', 'The count of distinct individuals or accounts who have contributed to the conversation, highlighting the diversity of the audience.'], // Unique Authors
    ['brand:engagement', 'How often people interact with results, indicating level of audience participation and resonance.'], // Engagement
    ['brand:potential-reach', 'Estimates the number of people who could have seen the results, based on the audience size of the accounts posting about the brand.'], // Potential Reach
    // Industry Sentiment Topic
    ['industry:results', 'The total number of mentions that match the selected topic keywords and filters, providing a snapshot of the volume of conversation for the topic.'], // Results
  ]),
  cards: new Map<SlBoxId, string>([
    // Brand Sentiment Topic
    ['b-daily', RESULTS_OVER_TIME], // Results Over Time
    ['b-sent', 'The proportion of positive, negative, and neutral mentions, offering a clear view of public perception toward the brand.'], // Share of Sentiment
    ['b-owned', 'Displays sentiment distribution after excluding mentions from brand-owned accounts, revealing unbiased sentiment from external sources.'], // Share of Sentiment Without Brand-Owned Results
    ['b-cross', SENTIMENT_BY_MEDIA], // Sentiment by Media Types
    ['b-ytd', 'The proportion of positive, negative, and neutral mentions about the brand year to date, offering a comprehensive view of trends in perception.'], // Sentiment, Year To Date
    ['b-posneu', 'Represents the percentage of mentions that are either positive or neutral, highlighting the share of conversation that is not negative year to date.'], // Positive + Neutral Sentiment Combined, Year To Date
    ['b-reddit', 'Breaks down sentiment for all Reddit mentions year to date, to more closely monitor community attitudes and trends on Reddit specifically.'], // Reddit Sentiment, Year To Date
    ['b-media', 'Illustrates which media types are driving the most conversation.'], // Share of Media Types
    ['b-mediasent', 'Combines media type and sentiment data to show which platforms are generating positive, negative, or neutral mentions.'], // Share of Media Types by Sentiment
    ['b-themes', 'Visualizes the most prominent keywords and themes in the conversation as a word cloud, highlighting what topics are most associated with the brand.'], // Keyword Themes Word Cloud
    ['b-trends', 'Identifies emerging topics and patterns in the conversation, helping to find new opportunities or risks as they develop.'], // Trending Themes
    ['b-authors', 'The individuals or accounts generating the most impact around the brand, filtered by posts, reach, or engagement.'], // Top 5 Authors
    // Industry Sentiment Topic
    ['i-daily', RESULTS_OVER_TIME], // Results Over Time
    ['i-sent', 'The proportion of positive, negative, and neutral mentions, offering a clear view of public perception toward the topic.'], // Share of Sentiment
    ['i-sentday', 'The volume of result changes throughout the selected period, filtered by sentiment, to help identify trends, spikes, or declines in conversation.'], // Sentiment Over Time
    ['i-cross', SENTIMENT_BY_MEDIA], // Sentiment by Media Type
    ['i-themes', 'Visualizes the most prominent keywords and themes in the conversation as a word cloud, highlighting what topics are most associated with the topic.'], // Keyword Themes Word Cloud
  ]),
  overview: new Map<SlOverviewId, string>([
    // Brand Sentiment Topic (the overview cards are brand only)
    ['most-active-author', 'Identifies the individual or account with the highest number of posts or mentions.'], // Most Active Author
    ['most-influential-author', 'Highlights the author whose posts generated the highest combined engagement.'], // Most Influential Author
    ['most-active-site', 'Shows the website or platform with the largest number of posts or mentions.'], // Most Active Site
    ['most-influential-site', 'The website or platform whose mentions have generated the highest total engagement.'], // Most Influential Site
  ]),
}

/** The text for a tile, or undefined (no hint). */
export function slTileTooltip(topic: SlTopic, tile: SlTileId, table: SlTooltipTable = SL_TOOLTIPS): string | undefined {
  return table.tiles.get(`${topic}:${tile}`)
}

/** The text for a chart card, or undefined (no hint). */
export function slCardTooltip(box: SlBoxId, table: SlTooltipTable = SL_TOOLTIPS): string | undefined {
  return table.cards.get(box)
}

/** The text for an overview card, or undefined (no hint, including a card with no id: view-model.ts slOverviewId). */
export function slOverviewTooltip(id: SlOverviewId | null, table: SlTooltipTable = SL_TOOLTIPS): string | undefined {
  return id ? table.overview.get(id) : undefined
}
