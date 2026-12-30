// lib/organic-social/social-listening/boxes.ts
// The Social Listening tab's analysis boxes (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md,
// section 9). Each chart and section has one optional box, stored as commentary under its own view key so it gets
// draft, approve and history for free. The list is fixed: a box id is part of a stored view key, so renaming one
// orphans its rows. Plain data, safe to import from server and client code.
import { ANALYSIS_LABELS, KEYWORD_LABELS, type CommentaryLabels } from '@/lib/commentary/labels'

/** Brand boxes, in page order. */
export const SL_BRAND_BOX_IDS = [
  'b-kpis', 'b-daily', 'b-sent', 'b-owned', 'b-cross', 'b-ytd', 'b-posneu', 'b-reddit', 'b-media', 'b-mediasent', 'b-themes',
  'b-trends', 'b-conv', 'b-authors', 'b-posts', 'b-takeaways', 'b-keywords',
] as const

/** Industry boxes, in page order. */
export const SL_INDUSTRY_BOX_IDS = [
  'i-kpis', 'i-daily', 'i-sent', 'i-ytd', 'i-sentday', 'i-cross', 'i-themes', 'i-conv', 'i-takeaways', 'i-keywords',
] as const

/** Paid Ads Sentiment boxes, in page order (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 8.2).
 *  p-data is a person's analysis box; the model drafts the other seven. */
export const SL_PAID_BOX_IDS = [
  'p-data', 'p-themes-pos', 'p-themes-neu', 'p-themes-neg', 'p-examples-pos', 'p-examples-neu', 'p-examples-neg', 'p-takeaways',
] as const

export type SlPaidBoxId = (typeof SL_PAID_BOX_IDS)[number]

/** The Brand page without brand-owned results (spec 2026-12-29), in page order: the 12 charts that view draws. Its text is its
 *  own, so nothing written here ever shows on All results. */
export const SL_UNOWNED_BOX_IDS = [
  'bu-kpis', 'bu-daily', 'bu-sent', 'bu-cross', 'bu-ytd', 'bu-posneu', 'bu-reddit', 'bu-media', 'bu-mediasent', 'bu-themes', 'bu-trends', 'bu-authors',
] as const

/** All 47 box ids, brand, industry, paid, then brand without brand-owned (b-mediasent added 2026-11-24, Unit D; the paid
 *  boxes 2026-12-02; the last twelve 2026-12-29; no id was renamed). */
export const SL_BOX_IDS = [...SL_BRAND_BOX_IDS, ...SL_INDUSTRY_BOX_IDS, ...SL_PAID_BOX_IDS, ...SL_UNOWNED_BOX_IDS] as const

export type SlBoxId = (typeof SL_BOX_IDS)[number]

/** Every box's view key starts with this; the page reads all of them in one query with it. */
export const SL_VIEW_PREFIX = 'organic-social:social-listening:' as const

/** The commentary view key of one box. */
export function slBoxViewKey<I extends SlBoxId>(id: I): `${typeof SL_VIEW_PREFIX}${I}` {
  return `${SL_VIEW_PREFIX}${id}`
}

/** The section each box sits in, for the commentary registry label ("Social Listening, <section>"). The topic is part
 *  of the section, so the brand and industry boxes of the same chart stay apart in the history log. */
export const SL_BOX_SECTION: Record<SlBoxId, string> = {
  'b-kpis': 'Brand data tiles',
  'b-daily': 'Brand results over time',
  'b-sent': 'Brand share of sentiment',
  'b-owned': 'Brand without brand-owned channels',
  'b-cross': 'Brand sentiment by media type',
  'b-ytd': 'Brand sentiment, year to date',
  'b-posneu': 'Brand positive and neutral with negative, year to date',
  'b-reddit': 'Brand Reddit sentiment, year to date',
  'b-media': 'Brand share of media types',
  'b-mediasent': 'Brand share of media types by sentiment',
  'b-themes': 'Brand keyword themes',
  'b-trends': 'Brand trends in keyword themes',
  'b-conv': 'Brand top conversation themes',
  'b-authors': 'Brand top authors',
  'b-posts': 'Brand most relevant posts',
  'b-takeaways': 'Brand key takeaways',
  'b-keywords': 'Brand keyword appendix',
  'i-kpis': 'Industry data tiles',
  'i-daily': 'Industry results over time',
  'i-sent': 'Industry share of sentiment',
  'i-ytd': 'Industry sentiment, year to date',
  'i-sentday': 'Industry sentiment over time',
  'i-cross': 'Industry sentiment by media type',
  'i-themes': 'Industry keyword themes',
  'i-conv': 'Industry top conversation themes',
  'i-takeaways': 'Industry key takeaways',
  'i-keywords': 'Industry keyword appendix',
  'p-data': 'Paid ads sentiment overview',
  'p-themes-pos': 'Paid positive themes',
  'p-themes-neu': 'Paid neutral themes',
  'p-themes-neg': 'Paid negative themes',
  'p-examples-pos': 'Paid positive comment examples',
  'p-examples-neu': 'Paid neutral comment examples',
  'p-examples-neg': 'Paid negative comment examples',
  'p-takeaways': 'Paid key takeaways',
  'bu-kpis': 'Brand without brand-owned, data tiles',
  'bu-daily': 'Brand without brand-owned, results over time',
  'bu-sent': 'Brand without brand-owned, share of sentiment',
  'bu-cross': 'Brand without brand-owned, sentiment by media type',
  'bu-ytd': 'Brand without brand-owned, sentiment, year to date',
  'bu-posneu': 'Brand without brand-owned, positive and neutral with negative, year to date',
  'bu-reddit': 'Brand without brand-owned, Reddit sentiment, year to date',
  'bu-media': 'Brand without brand-owned, share of media types',
  'bu-mediasent': 'Brand without brand-owned, share of media types by sentiment',
  'bu-themes': 'Brand without brand-owned, keyword themes',
  'bu-trends': 'Brand without brand-owned, trends in keyword themes',
  'bu-authors': 'Brand without brand-owned, top authors',
}

/** The words a box shows: the keyword appendix boxes their own, every other box the shared analysis wording. */
export function slBoxLabels(id: SlBoxId): CommentaryLabels {
  return id === 'b-keywords' || id === 'i-keywords' ? KEYWORD_LABELS : ANALYSIS_LABELS
}
