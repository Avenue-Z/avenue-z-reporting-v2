/**
 * One thing wrong with the sheet. `message` is safe to post to Slack: it holds labels, model
 * values and places, never free cell text. `detail` is developer only and is never posted or logged.
 */
export type SheetProblem = {
  kind: 'value' | 'structure' | 'range' | 'unreadable'
  key: string
  message: string
  detail?: string
}
