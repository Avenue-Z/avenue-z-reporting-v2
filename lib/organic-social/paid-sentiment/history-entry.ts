// lib/organic-social/paid-sentiment/history-entry.ts
// The check behind scripts/sl-enter-paid-history.ts (spec 2026-12-02-paid-ads-sentiment-design.md, 8.4): a delivered deck's
// Paid Ads Sentiment split, as whole percents, with its comment count when known. Pure.

export type PaidHistoryRow = { pos: number; neu: number; neg: number; results: number | null }

const KEYS = new Set(['pos', 'neu', 'neg', 'results'])
const pct = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100

export function checkPaidHistory(input: unknown): { ok: true; row: PaidHistoryRow } | { ok: false; errors: string[] } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false, errors: ['the file is not an object'] }
  const o = input as Record<string, unknown>
  const errors: string[] = []
  for (const k of Object.keys(o)) if (!KEYS.has(k)) errors.push(`unknown key ${k}`)
  for (const k of ['pos', 'neu', 'neg'] as const) if (!pct(o[k])) errors.push(`${k} must be a whole percent from 0 to 100`)
  const results = o.results ?? null
  if (results !== null && !(typeof results === 'number' && Number.isInteger(results) && results > 0)) errors.push('results must be a positive whole number or null')
  if (errors.length) return { ok: false, errors }
  const sum = (o.pos as number) + (o.neu as number) + (o.neg as number)
  if (sum < 99 || sum > 101) return { ok: false, errors: [`pos, neu and neg add to ${sum}, not 99 to 101`] }
  return { ok: true, row: { pos: o.pos as number, neu: o.neu as number, neg: o.neg as number, results: results as number | null } }
}
