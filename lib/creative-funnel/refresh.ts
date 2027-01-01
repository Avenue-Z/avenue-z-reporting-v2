import { dueRefresh, easternDay } from './dates'

// All instants on the wire are epoch milliseconds, including the database's deadlines.
export const FIVE_MINUTES = 5 * 60_000
export const HOUR = 60 * 60_000

export function refreshJob(value: string | undefined) {
  return value && /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/locations\/[a-z0-9]+(?:-[a-z0-9]+)*\/jobs\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)
    ? value : null
}

type Limit = { reason: 'pulled' | 'tries'; until: number }
type Timing = {
  status: 'waiting' | 'running' | 'done' | 'failed'
  requestedAt: number
  startedAt: number | null
  beatAt: number | null
}

export type RefreshRow = Timing & {
  id: string
  kind: 'numbers' | 'full'
  step: number | null
  steps: number | null
  requestedBy: string
  finishedAt: number | null
  error: string | null
  loadId: string | null
  readyLoadId: string | null
  latestSavedAt: number
  stoppedAt?: number
  behind: boolean
  limit: Limit | null
}

export type PullResult =
  /** `joined` when this press only joined a wait and started nothing. */
  | { ok: true; row: RefreshRow; joined?: true }
  | { ok: false; reason: 'refused' | 'unknown_client' | 'paused' | 'limit' | 'spending_limit' | 'start_failed' | 'unavailable'; until?: number }

export function isOpen(row: RefreshRow | null) {
  return row?.status === 'waiting' || row?.status === 'running'
}

export function failureTime(row: RefreshRow) {
  return row.finishedAt ?? row.stoppedAt ?? row.requestedAt
}

export function stoppedAt(row: Timing) {
  return row.status === 'running'
    ? (row.beatAt ?? row.startedAt ?? row.requestedAt) + FIVE_MINUTES
    : row.requestedAt + 3 * HOUR
}

export function isDead(row: Timing, now: number) {
  if (row.status === 'running') return now >= stoppedAt(row)
  return row.status === 'waiting' && now > stoppedAt(row)
}

// Only other clients can be ahead. A runner has priority even if it arrived later.
export function hasWorkAhead(row: Timing, others: Timing[], now: number) {
  return row.status === 'waiting' && others.some((other) =>
    other.status === 'running' ? !isDead(other, now)
      : other.status === 'waiting' && other.requestedAt < row.requestedAt && now - other.requestedAt < FIVE_MINUTES)
}

type Attempt = Pick<RefreshRow, 'status' | 'requestedBy' | 'requestedAt' | 'finishedAt' | 'error'>

export function pressLimit(rows: Attempt[], now: number): Limit | null {
  let pulled = 0
  const presses: number[] = []
  for (const row of rows) {
    if (row.status === 'done' && row.finishedAt !== null) pulled = Math.max(pulled, row.finishedAt + HOUR)
    if (row.requestedAt > now - HOUR && row.requestedBy !== 'schedule'
      && !(row.status === 'failed' && row.error === 'start_failed')) presses.push(row.requestedAt)
  }
  presses.sort((a, b) => b - a)
  const tries = presses.length >= 3 ? presses[2] + HOUR : 0
  if (tries > pulled) return { reason: 'tries', until: tries }
  return pulled > now ? { reason: 'pulled', until: pulled } : null
}

const sentences = new Map([
  ['start_failed', "Couldn't start the pull. Try again in a few minutes."],
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Try again later."],
  ['checks_failed', "The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."],
  ['zero_results', 'Meta shows no results for this client, so we kept the old numbers. Tell Thomas.'],
  ['setup', 'The connection to Meta needs fixing. Tell Thomas.'],
  ['access', "Our access to this client's account needs fixing. Ask your media buying lead to set it to View performance only."],
  ['save_failed', "The pull worked but couldn't be saved. Try again later."],
  ['stopped', "The pull didn't finish. Try again."],
])

export function safeCode(code: string | null) {
  return code === null || sentences.has(code) ? code : 'unknown'
}

export function failureLine(code: string | null) {
  return sentences.get(code ?? '') ?? "Something went wrong. The numbers here haven't changed. Tell Thomas."
}

export const SPENDING_LIMIT = "This month's spending limit for this tool was reached, so Google paused new pulls until the 1st. Tell Thomas if you need them sooner."

/** What the newest request failed on, for a day, and only while nothing newer was saved. */
function failureOf(row: RefreshRow | null, now: number) {
  if (row?.status !== 'failed') return ''
  const end = failureTime(row)
  return row.latestSavedAt <= end && now < end + 24 * HOUR ? failureLine(row.error) : ''
}

/** Newer numbers were saved than the ones on screen. */
export const landed = (row: RefreshRow, shownLoadId: string) => !!row.readyLoadId && row.readyLoadId !== shownLoadId

/** Why the newest refresh isn't on the page. Only for a client the mornings pull, and only when its numbers are late. With `button`,
 *  the button's own line says what's running and what just failed, so this speaks only when that line doesn't. */
export function missingLine(row: RefreshRow | null, shownLoadId: string, now: number, button: boolean) {
  if (!row) return ''
  if (isOpen(row)) {
    if (button) return ''
    const stuck = row.status === 'waiting' && !row.behind && now - row.requestedAt > FIVE_MINUTES
    return stuck ? "The refresh hasn't started. Tell Thomas." : 'New numbers are being pulled now.'
  }
  if (landed(row, shownLoadId)) return button ? '' : 'New numbers are ready. Reload the page.'
  const due = dueRefresh(new Date(now))
  // Something asked for before that refresh was due says nothing about it, whenever it ended.
  const known = row.status === 'failed' && easternDay(new Date(row.requestedAt)) >= due.day && row.latestSavedAt <= failureTime(row)
  if (!known) return `${due.whose} refresh hasn't come in, and we can't see why. Tell Thomas.`
  return button && failureOf(row, now) ? '' : failureLine(row.error).replace(/ Try again.*$/, ' Tell Thomas.')
}

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
type Line = { text: string; button?: 'Pull new numbers' | 'Try again' | 'Show them' }

export function refreshLine(row: RefreshRow | null, shownLoadId: string, now: number, lastStart: number): Line {
  if (row?.status === 'waiting') {
    if (row.behind) return { text: 'Waiting for another client to finish. This starts on its own.' }
    if (now - Math.max(row.requestedAt, lastStart) > FIVE_MINUTES) {
      return { text: "This hasn't started yet.", button: 'Try again' }
    }
    return { text: 'Starting. You can close this page.' }
  }
  if (row?.status === 'running') {
    const step = row.step !== null && row.steps !== null ? `, step ${row.step} of ${row.steps}` : ''
    const who = row.requestedBy === 'schedule' ? "This morning's refresh." : `Asked for by ${row.requestedBy}.`
    const full = row.kind === 'full' ? ' This also checks the account again.' : ''
    return { text: `Pulling new numbers${step}. You can close this page. ${who}${full}` }
  }
  if (row && landed(row, shownLoadId)) {
    return { text: 'New numbers are ready.', button: 'Show them' }
  }
  const failure = failureOf(row, now)
  if (row?.limit && row.limit.until > now) {
    const { reason, until } = row.limit
    const pulled = reason === 'pulled'
    const lead = pulled ? `Pulled at ${clock.format(until - HOUR)}.` : 'Tried 3 times this hour.'
    return { text: `${failure || lead} You can ${pulled ? 'pull' : 'try'} again at ${clock.format(until)}.` }
  }
  return { text: failure, button: 'Pull new numbers' }
}
