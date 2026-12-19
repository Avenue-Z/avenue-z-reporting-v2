import { expect, test } from 'vitest'
import { pulledLine } from './dates'
import {
  failureLine, hasWorkAhead, isDead, pressLimit, refreshJob, refreshLine, type RefreshRow,
} from './refresh'

const now = Date.parse('2026-12-15T19:14:00Z')
const minute = 60_000
const waiting: RefreshRow = {
  id: '1', kind: 'numbers', status: 'waiting', step: null, steps: null,
  requestedBy: 'me@example.com', requestedAt: now, startedAt: null, beatAt: null, finishedAt: null,
  error: null, loadId: null, readyLoadId: null, latestSavedAt: now - minute, behind: false, limit: null,
}
const running = { ...waiting, status: 'running' as const, step: 4, steps: 9 }
const failed = { ...waiting, status: 'failed' as const, error: 'stopped', finishedAt: now }
const done = { ...waiting, status: 'done' as const, loadId: 'new', readyLoadId: 'new', finishedAt: now }

test('enables only a plain job resource name', () => {
  const job = 'projects/p/locations/r/jobs/j'
  for (const value of [undefined, '', ' ', job + '\n', '/' + job, job + '/extra', job + ':run', job + '?x',
    job + '#', job + '%2f', job + ' ', 'projects/p/locations//jobs/j', 'projects/../locations/r/jobs/j',
    'projects/p/locations/r/jobs/-', 'https://example.com/' + job]) expect(refreshJob(value)).toBeNull()
  expect(refreshJob(job)).toBe(job)
  expect(refreshJob('projects/123/locations/region-1/jobs/example-job')).toBeTruthy()
})

test('running uses beat, then start, then request for both expiry and queue order', () => {
  const old = now - 5 * minute
  const stale = { ...running, requestedAt: old }
  const fresh = { ...stale, startedAt: old + 1 }
  for (const [row, dead] of [
    [stale, true], [fresh, false], [{ ...stale, beatAt: now }, false],
    [{ ...fresh, beatAt: old }, true], [{ ...stale, startedAt: old, beatAt: now }, false],
  ] as const) {
    expect(isDead(row, now)).toBe(dead)
    expect(hasWorkAhead(waiting, [row], now)).toBe(!dead)
  }
  expect(isDead(done, now + 200 * minute)).toBe(false)
})

test('only earlier, recently queued clients and live runners are ahead', () => {
  const earlier = { ...waiting, id: '2', requestedAt: now - 1 }
  expect(hasWorkAhead(waiting, [earlier], now)).toBe(true)
  expect(hasWorkAhead(earlier, [waiting, done, failed], now)).toBe(false)
  expect(hasWorkAhead(earlier, [running], now)).toBe(true)
  expect(hasWorkAhead(running, [earlier], now)).toBe(false)
  expect(hasWorkAhead(waiting, [{ ...earlier, requestedAt: now - 5 * minute }], now)).toBe(false)
  expect(isDead(waiting, now + 180 * minute)).toBe(false)
  expect(isDead(waiting, now + 180 * minute + 1)).toBe(true)
})

test('a successful pull counts from completion for one hour, including the morning run', () => {
  const morning = { ...done, requestedBy: 'schedule', requestedAt: now - 90 * minute }
  expect(pressLimit([morning, failed], now)).toEqual({ reason: 'pulled', until: now + 60 * minute })
  expect(pressLimit([morning], now + 60 * minute)).toBeNull()
})

test('counts only presses, and expires at the third most recent qualifying request', () => {
  const tries = [1, 3, 9, 10].map((age) => ({ ...failed, requestedAt: now - age * minute }))
  expect(pressLimit([...tries.slice(0, 2), { ...failed, requestedBy: 'schedule' },
    { ...failed, error: 'start_failed' }], now)).toBeNull()
  expect(pressLimit(tries, now)).toEqual({ reason: 'tries', until: now + 51 * minute })
  expect(pressLimit(tries, now + 51 * minute)).toBeNull()
  expect(pressLimit([...tries, { ...done, requestedAt: now - 90 * minute, finishedAt: now - 55 * minute }], now))
    .toEqual({ reason: 'tries', until: now + 51 * minute })
})

test('displays one state, in priority order, using the later of restart and queue clearance', () => {
  const limit = { reason: 'pulled' as const, until: now + 60 * minute }
  const line = (row: RefreshRow | null, time = now, since = 0) => refreshLine(row, 'shown', time, since)
  expect(line(null).button).toBe('Pull new numbers')
  expect(line({ ...waiting, readyLoadId: 'new', limit }).text).toBe('Starting. You can close this page.')
  expect(line({ ...waiting, behind: true }, now + 6 * minute).text).toBe('Waiting for another client to finish. This starts on its own.')
  expect(line(waiting, now + 6 * minute, now + 2 * minute).text).toMatch(/^Starting/)
  expect(line(waiting, now + 6 * minute)).toEqual({ text: "This hasn't started yet.", button: 'Try again' })
  expect(line(running).text).toBe('Pulling new numbers, step 4 of 9. You can close this page. Asked for by me@example.com.')
  expect(line({ ...running, requestedBy: 'schedule', kind: 'full' }).text)
    .toBe("Pulling new numbers, step 4 of 9. You can close this page. This morning's refresh. This also checks the account again.")
  expect(line({ ...done, limit })).toEqual({ text: 'New numbers are ready.', button: 'Show them' })
  expect(line({ ...failed, limit, readyLoadId: 'new' }).button).toBe('Show them')
  expect(line({ ...done, readyLoadId: 'shown', limit }).text).toBe('Pulled at 2:14 PM. You can pull again at 3:14 PM.')
  expect(line({ ...done, readyLoadId: null, limit: { ...limit, reason: 'tries' } }).text)
    .toBe('Tried 3 times this hour. You can try again at 3:14 PM.')
  expect(line({ ...failed, limit }).text).toBe("The pull didn't finish. Try again. You can pull again at 3:14 PM.")
  expect(line(failed)).toEqual({ text: "The pull didn't finish. Try again.", button: 'Pull new numbers' })
  expect(line({ ...failed, latestSavedAt: now + 1 })).toEqual(line(null))
  expect(line(failed, now + 24 * 60 * minute)).toEqual(line(null))
})

test.each([
  ['start_failed', "Couldn't start the pull. Try again in a few minutes."],
  ['meta_unavailable', "Meta didn't answer. The numbers here haven't changed. Try again later."],
  ['checks_failed', "The new numbers didn't pass our checks, so we kept the old ones. Tell Thomas."],
  ['zero_results', 'Meta shows no results for this client, so we kept the old numbers. Tell Thomas.'],
  ['setup', 'The connection to Meta needs fixing. Tell Thomas.'],
  ['access', "Our access to this client's account needs fixing. Ask your media buying lead to set it to View performance only."],
  ['save_failed', "The pull worked but couldn't be saved. Try again later."],
  ['stopped', "The pull didn't finish. Try again."],
  ['toString', "Something went wrong. The numbers here haven't changed. Tell Thomas."],
])('has a plain sentence for %s', (code, sentence) => {
  expect(failureLine(code)).toBe(sentence)
  expect(refreshLine({ ...failed, error: code }, 'shown', now, 0).text).toBe(sentence)
})

test.each([
  ['2026-12-16T04:59:59Z', false], ['2026-12-16T05:00:00Z', false],
  ['2026-12-16T12:59:59Z', false], ['2026-12-16T13:00:00Z', true],
  ['2026-12-17T05:00:00Z', true],
])('uses Eastern calendar days and the morning cutoff at %s', (instant, old) => {
  expect(pulledLine(new Date(now), new Date(instant), true).old).toBe(old)
  expect(pulledLine(new Date(now), new Date(instant)).old).toBe(false)
})

test('a failure without a finish time does not get an extra three hours of display time', () => {
  expect(refreshLine({ ...failed, finishedAt: null }, 'shown', now + 24 * 60 * minute, 0).text).toBe('')
})
