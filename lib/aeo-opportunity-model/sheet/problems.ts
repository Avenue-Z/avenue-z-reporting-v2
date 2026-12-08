/**
 * One thing wrong with the sheet. `message` is safe to post to Slack: it holds labels, model
 * values and places, never free cell text. `detail` is developer only and is never posted or logged.
 */
export type SheetProblem = {
  kind: 'value' | 'structure' | 'range' | 'unreadable'
  key: string
  message: string
  detail?: string
  /** ISO 8601 time the problem opened. Carried while it stays open, never part of the posted hash. */
  since?: string
}

/** An unreadable sheet is posted, listed and announced only on the third failed check in a row. */
export const FAILURES_TO_POST = 3

/** The one rule for "is this problem real yet": everything but `unreadable` at once, `unreadable` at 3 in a row. */
export function isOpenProblem(p: SheetProblem, failures: number): boolean {
  return p.kind !== 'unreadable' || failures >= FAILURES_TO_POST
}
