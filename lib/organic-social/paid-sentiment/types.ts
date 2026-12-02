// lib/organic-social/paid-sentiment/types.ts
// The shared shapes of the Paid Ads Sentiment pill (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md).
// Types only: safe to import from server and client code alike.

export type PaidSentiment = 'positive' | 'neutral' | 'negative'
export const PAID_SENTIMENTS: readonly PaidSentiment[] = ['positive', 'neutral', 'negative']

/** One row of a month tab, as parsed by header name (spec 3.2). `commentAt` is the cell as text, checked later. */
export type PaidRow = { interactionId: string; commentAt: string; text: string; isAd: boolean }

/** A comment of a run: ordered by time then id, numbered from 1 (`cid`). `cut` when the text is longer than the model is
 *  sent (spec 7); a cut comment is never an example. */
export type PaidComment = { cid: number; interactionId: string; commentAt: string; text: string; textHash: string; cut: boolean }

/** Every way a run can fail (spec 7.6, 7.8, 10). Codes only: never a message from the model or the sheet. */
export type PaidErrorCode =
  | 'sheet-read' | 'sheet-header'
  | 'openai-unavailable' | 'openai-billing' | 'openai-request' | 'openai-auth' | 'openai-model-unavailable'
  | 'refusal' | 'truncated' | 'request-changed' | 'too-many-steps' | 'stalled' | 'db'
