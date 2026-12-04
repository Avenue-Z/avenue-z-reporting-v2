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
import { describe, expect, test } from 'vitest'
import type { Client } from '@/lib/db/schema'
import { clientOpensOn } from '@/lib/commentary/month'
import { isLateLock, settledThrough } from './lock-day'
import { lockSweepUrls } from './lock-sweep'
import { clockFor, resolveLockedRange, type Clock } from './reporting-months'
import { uploadMonth } from './social-listening/upload-month'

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

// What the exception changes, proved with the app's own code, day by day from Dec 1 to Jan 20: APFM's real reportingMonths
// (firstMonth 2026-08, clientMonths 2, every other key default) with opensOnDay 8 until the revert on Dec 14, against the
// same row never changed. Paul's review: this is the whole blast radius.
describe('the exception changes November\'s opening for Dec 8 to Dec 13 and nothing else', () => {
  const BASE = { firstMonth: '2026-08', clientMonths: 2 }
  const EXCEPTION = { ...BASE, opensOnDay: 8, temporaryChange: 'TEMPORARY 2026-12 note' }
  const day = (d: string): Clock => ({ today: d, lastCompleteUtcDay: d, liveDayInProgress: false })
  const days: string[] = []
  for (let d = new Date('2026-12-01T00:00:00Z'); d <= new Date('2027-01-20T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10))
  const withRevert = (d: string) => (d < REVERT_FROM ? EXCEPTION : BASE)
  const asClient = (rm: unknown) => ({ id: 'c1', slug: 'a-client', enabledReports: ['organic-social'], hiddenReports: [], dashSocialConfig: { brandId: 1, channels: ['instagram'], reportingMonths: rm } })

  test('the extra note key is not a config error: every month still parses and the team sees no error tag', () => {
    const team = resolveLockedRange(EXCEPTION, 'team', day('2026-12-04'), undefined)
    expect([team.reason, team.malformedKey]).toEqual(['ok', null])
    expect(team.months.map((m) => m.tag)).not.toContain('Hidden from clients: config error')
  })

  test('a client sees November and October from Dec 8 (not Dec 14); every other day is identical, September drops either way', () => {
    const differ: string[] = []
    for (const d of days) {
      const a = resolveLockedRange(withRevert(d), 'client', day(d), undefined).months.map((m) => m.key).join('+')
      const b = resolveLockedRange(BASE, 'client', day(d), undefined).months.map((m) => m.key).join('+')
      if (a !== b) differ.push(`${d} ${a} vs ${b}`)
    }
    expect(differ).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].map((d) => `${d} 2026-11+2026-10 vs 2026-10+2026-09`))
  })

  test('locking does not move: the same settled day, the same late-lock flags and the same lock sweep pages every day', () => {
    for (const d of days) {
      expect(settledThrough(withRevert(d), d), d).toBe(settledThrough(BASE, d))
      for (const end of ['2026-11-30', '2026-12-31']) expect(isLateLock(end, withRevert(d), d), `${d} ${end}`).toBe(isLateLock(end, BASE, d))
      expect(lockSweepUrls('https://x', asClient(withRevert(d)) as unknown as Client, d), d).toEqual(lockSweepUrls('https://x', asClient(BASE) as unknown as Client, d))
    }
  })

  test('the staff-only "clients see this from" day reads Dec 8 until Dec 8, then nothing, as Dec 14 would', () => {
    expect(clientOpensOn('2026-11', EXCEPTION, day('2026-12-04'))).toBe('2026-12-08')
    expect(clientOpensOn('2026-11', EXCEPTION, day('2026-12-08'))).toBeNull()
    expect(clientOpensOn('2026-11', BASE, day('2026-12-14'))).toBeNull()
  })

  test('a Social Listening upload for November is stored as "after the month opened" from Dec 8 instead of Dec 14', () => {
    const at = (iso: string, rm: unknown) => uploadMonth({ dashSocialConfig: { reportingMonths: rm } }, 'custom:2026-11-01,2026-11-30', clockFor(new Date(iso)))
    expect(at('2026-12-08T04:59:00Z', EXCEPTION)).toMatchObject({ month: '2026-11', beforeOpen: true })
    expect(at('2026-12-08T05:01:00Z', EXCEPTION)).toMatchObject({ month: '2026-11', beforeOpen: false })
    expect(at('2026-12-08T05:01:00Z', BASE)).toMatchObject({ month: '2026-11', beforeOpen: true })
  })

  test('left in place past the window, December would open Jan 8 instead of Jan 12 (why the revert is required)', () => {
    const jan8 = (rm: unknown) => resolveLockedRange(rm, 'client', day('2027-01-08'), undefined).months.map((m) => m.key)
    expect([jan8(EXCEPTION), jan8(BASE)]).toEqual([['2026-12', '2026-11'], ['2026-11', '2026-10']])
  })
})
