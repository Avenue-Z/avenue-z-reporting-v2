// lib/organic-social/paid-sentiment/messages.ts
// What staff read for every failure code (spec 2026-12-02-paid-ads-sentiment-design.md, 7.8, 10). Never a message from the
// model, the sheet or the database.
import type { PaidErrorCode } from './types'

export const ERROR_TEXT: Record<PaidErrorCode | 'no-comments' | 'too-many' | 'running' | 'not-configured', string> = {
  'sheet-read': "Couldn't read the comment sheet.",
  'sheet-header': "A column the sheet needs is missing.",
  'openai-unavailable': 'OpenAI is busy or unreachable. Try again in a few minutes.',
  'openai-billing': 'OpenAI billing or spend limit reached.',
  'openai-request': 'The draft failed. Try again.',
  'openai-auth': "The OpenAI key isn't valid.",
  'openai-model-unavailable': "This OpenAI project can't use the model.",
  refusal: 'OpenAI declined part of the draft. Try again.',
  truncated: 'An answer came back cut off. Try again.',
  'request-changed': 'The app or the setting changed while the draft ran. Try again.',
  'too-many-steps': 'Too many comments for one run.',
  stalled: 'The draft stopped. Try again.',
  db: 'The draft failed. Try again.',
  'no-comments': 'No ad comments in this month.',
  'too-many': 'Too many comments for one run.',
  running: 'A draft is already running.',
  'not-configured': "Drafting isn't set up.",
}

/** A sheet error's code and message: a missing header is named, every other status is a read failure. */
export function sheetFailure(status: string): { error: 'sheet-header' | 'sheet-read'; message: string } {
  if (status.startsWith('header:')) return { error: 'sheet-header', message: `The sheet's ${status.slice(7)} column is missing.` }
  if (status === 'no-key' || status === 'bad-key' || status === 'auth') return { error: 'sheet-read', message: "The sheet connection isn't set up." }
  return { error: 'sheet-read', message: ERROR_TEXT['sheet-read'] }
}
