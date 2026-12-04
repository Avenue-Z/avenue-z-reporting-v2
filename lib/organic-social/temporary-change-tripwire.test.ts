// TEMPORARY CHANGE TRIPWIRE. Fails ON PURPOSE from Monday 2026-12-14 (New York) until the change below is reverted and
// this file and the banner at the top of CLAUDE.md are deleted together, in one PR.
//
// The change: A Place for Mom (slug a-place-for-mom) has dash_social_config.reportingMonths.opensOnDay = 8 and a
// temporaryChange note on staging and production, so November 2026 opens to its clients at 00:00 New York on Tuesday
// 2026-12-08 instead of Monday 2026-12-14 (a one-month exception). It is a database setting, not code, so nothing else in
// the repo shows it. This test is the reminder every test run and every CI run gives.
//
// Revert window: on or after 2026-12-14 and before 2027-01-08. Before Dec 14 the revert hides November from the client
// again until Dec 14. From Jan 8 on, the setting opens December on Jan 8 instead of Jan 12.
import { expect, test } from 'vitest'
import { clockFor } from './reporting-months'

export const REVERT_FROM = '2026-12-14'

/** The tripwire's rule, on a New York date: quiet before the revert window opens, loud from its first day. */
export function tripwireMessage(today: string): string | null {
  if (today < REVERT_FROM) return null
  return [
    'TEMPORARY CHANGE STILL IN PLACE: A Place for Mom reportingMonths.opensOnDay = 8 (November 2026 opened Dec 8).',
    'Revert it now, on staging and production, before 2027-01-08: remove opensOnDay and temporaryChange from',
    "a-place-for-mom's dash_social_config.reportingMonths (the guarded script's --rollback, see the banner in CLAUDE.md).",
    'Then delete this test and the CLAUDE.md banner in one PR.',
  ].join(' ')
}

test('the tripwire is quiet before Dec 14 and loud from Dec 14', () => {
  expect(tripwireMessage('2026-12-13')).toBeNull()
  expect(tripwireMessage('2026-12-14')).toContain('TEMPORARY CHANGE STILL IN PLACE')
  expect(tripwireMessage('2027-01-07')).toContain('before 2027-01-08')
})

test('TEMPORARY CHANGE: revert A Place for Mom opensOnDay 8 (fails on purpose from 2026-12-14)', () => {
  const message = tripwireMessage(clockFor(new Date()).today)
  expect(message, message ?? '').toBeNull()
})
