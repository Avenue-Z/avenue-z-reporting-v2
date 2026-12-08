// lib/organic-social/paid-sentiment/csv.ts
// The staff labels CSV (spec 8.3): RFC 4180 quoting, and a cell that starts with = + - or @ gets a leading apostrophe so a
// spreadsheet never runs a comment as a formula.
import { isListComment } from './comments'
import type { RunComment } from './store'

function cell(v: string): string {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export const CSV_HEADER = ['interaction_id', 'comment_at', 'comment', 'sentiment', 'ambiguous', 'theme']

export function labelsCsv(rows: RunComment[]): string {
  const lines = [CSV_HEADER.join(',')]
  for (const r of rows) {
    // A monthly-list comment has no time of its own (spec D23): its column stays blank rather than show a made-up one.
    lines.push([r.interactionId, isListComment(r.interactionId) ? '' : r.commentAt, r.text, r.sentiment ?? '', r.ambiguous === null ? '' : String(r.ambiguous), r.theme ?? ''].map(cell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}
