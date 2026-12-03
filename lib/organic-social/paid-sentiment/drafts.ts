// lib/organic-social/paid-sentiment/drafts.ts
// The seven model-drafted boxes as commentary HTML (spec 2026-12-02-paid-ads-sentiment-design.md, 8.2, D15). Every string
// from the sheet or the model is escaped and placed into fixed markup built here, then sanitized: no text is ever parsed
// as HTML, so a comment holding a link or a script shows as plain text.
import { sanitizeCommentaryHtml } from '@/lib/commentary/sanitize'
import type { SlPaidBoxId } from '@/lib/organic-social/social-listening/boxes'
import type { PaidSentiment } from './types'

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const items = (xs: string[], wrap: (s: string) => string = (s) => s) => xs.map((x) => `<li>${wrap(escapeHtml(x))}</li>`).join('')
const SUFFIX: Record<PaidSentiment, 'pos' | 'neu' | 'neg'> = { positive: 'pos', neutral: 'neu', negative: 'neg' }

export function buildDrafts(i: {
  themes: Record<PaidSentiment, string[]>; examples: Record<PaidSentiment, string[]>; takeaways: { insights: string[]; strategy: string[] }
}): { boxId: SlPaidBoxId; bodyHtml: string }[] {
  const s = ['positive', 'neutral', 'negative'] as const
  const out: { boxId: SlPaidBoxId; bodyHtml: string }[] = [
    ...s.map((k) => ({ boxId: `p-themes-${SUFFIX[k]}` as SlPaidBoxId, bodyHtml: i.themes[k].length ? `<ol>${items(i.themes[k])}</ol>` : '<p>No themes this month.</p>' })),
    ...s.map((k) => ({ boxId: `p-examples-${SUFFIX[k]}` as SlPaidBoxId, bodyHtml: i.examples[k].length ? `<ul>${items(i.examples[k], (q) => `“${q}”`)}</ul>` : '<p>No examples this month.</p>' })),
    { boxId: 'p-takeaways', bodyHtml: `<h3>Insights</h3><ul>${items(i.takeaways.insights)}</ul><h3>How This Should Inform Strategy</h3><ul>${items(i.takeaways.strategy)}</ul>` },
  ]
  return out.map((d) => ({ ...d, bodyHtml: sanitizeCommentaryHtml(d.bodyHtml) }))
}
