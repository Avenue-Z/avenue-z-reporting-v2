import { afterEach, describe, expect, test, vi } from 'vitest'
import { lockedRangeFor, logHiddenMonthAttempt, logMalformedConfig, requestClock, socialListeningRangeFor } from './locked-range'
import { noMonthsText } from './reporting-months'

const CLOCK = { today: '2026-10-20', lastCompleteUtcDay: '2026-10-19', liveDayInProgress: false }
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

test('a client without the key gets null, which every caller treats as today', () => {
  for (const c of [{ dashSocialConfig: { brandId: 1 } }, null, undefined, { dashSocialConfig: null }]) {
    expect(lockedRangeFor(c, 'CLIENT_VIEWER', 'custom:2026-10-01,2026-10-19', CLOCK)).toBeNull()
  }
})

test('an opted-in client resolves with the role and the clock it is given', () => {
  const c = { dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } } }
  expect(lockedRangeFor(c, 'CLIENT_VIEWER', undefined, CLOCK)?.month?.key).toBe('2026-09')
  expect(lockedRangeFor(c, 'INTERNAL_ADMIN', undefined, CLOCK)?.months[0].live).toBe(true)
  expect(lockedRangeFor(c, undefined, undefined, CLOCK)?.months[0].live).toBe(false)
})

test('requestClock builds the clock from the current time', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-21T01:00:00Z'))
  expect(requestClock()).toEqual({ today: '2026-10-20', lastCompleteUtcDay: '2026-10-20', liveDayInProgress: true })
})

test('a hidden-month attempt logs one line: slug, served range, the request cut to 64 and escaped', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const raw = `\u2028custom:2026-10-01,2026-10-19\u2029${'x'.repeat(100)}`
  logHiddenMonthAttempt('c', raw, 'custom:2026-09-01,2026-09-30')
  expect(warn).toHaveBeenCalledTimes(1)
  const line = String(warn.mock.calls[0][0])
  expect(line.startsWith('[organic-social] hidden month attempt slug=c served=custom:2026-09-01,2026-09-30 requested=')).toBe(true)
  expect(line).not.toMatch(/[\u2028\u2029]/)
  expect(line.split('requested=')[1]).toBe(JSON.stringify(raw.slice(0, 64)).replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'))
  logHiddenMonthAttempt('c', ['a', 'b'], 'x')
  expect(String(warn.mock.calls[1][0]).endsWith('requested="a,b"')).toBe(true)
})

test('a malformed config logs the slug and the key, never the config', () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  logMalformedConfig('c', 'opensOnDay')
  logMalformedConfig('c', null)
  expect(err.mock.calls).toEqual([
    ['[organic-social] reportingMonths setting is invalid slug=c key=opensOnDay'],
    ['[organic-social] reportingMonths setting is invalid slug=c key=reportingMonths'],
  ])
})

describe('socialListeningRangeFor (the Social Listening tab starts at socialListening.firstMonth)', () => {
  const SL = { enabled: true, brandTopic: 'Topic A' }
  const client = (sl: unknown, rm: unknown = { firstMonth: '2026-08', clientMonths: 2 }) => ({ dashSocialConfig: { brandId: 1, reportingMonths: rm, socialListening: sl } })
  const DEC4 = { today: '2026-12-04', lastCompleteUtcDay: '2026-12-03', liveDayInProgress: false }
  const DEC15 = { today: '2026-12-15', lastCompleteUtcDay: '2026-12-14', liveDayInProgress: false }
  const keys = (r: ReturnType<typeof socialListeningRangeFor>) => r?.months.map((m) => m.key)

  test('a client without reporting months gets null, as lockedRangeFor', () => {
    expect(socialListeningRangeFor({ dashSocialConfig: { socialListening: { ...SL, firstMonth: '2026-11' } } }, 'INTERNAL_ADMIN', undefined, DEC4)).toBeNull()
    expect(socialListeningRangeFor(null, 'INTERNAL_ADMIN', undefined, DEC4)).toBeNull()
  })

  test('without the key it is exactly lockedRangeFor', () => {
    for (const role of ['INTERNAL_ADMIN', 'CLIENT_VIEWER']) {
      for (const clock of [DEC4, DEC15]) {
        expect(socialListeningRangeFor(client(SL), role, 'custom:2026-10-01,2026-10-31', clock)).toEqual(lockedRangeFor(client(SL), role, 'custom:2026-10-01,2026-10-31', clock))
      }
    }
  })

  test('staff see the live month and the months from firstMonth on, never earlier', () => {
    expect(keys(socialListeningRangeFor(client({ ...SL, firstMonth: '2026-11' }), 'INTERNAL_ADMIN', undefined, DEC4))).toEqual(['2026-12', '2026-11'])
  })

  test('before firstMonth opens a client gets no months and the open-day line', () => {
    const r = socialListeningRangeFor(client({ ...SL, firstMonth: '2026-11' }), 'CLIENT_VIEWER', undefined, DEC4)!
    expect([r.months, r.month, r.firstOpensOn]).toEqual([[], null, '2026-12-14'])
    expect(noMonthsText(r, 'client')).toBe('Your first report opens on Dec 14')
  })

  test('the open day follows reportingMonths, so a client sees November from its open day only', () => {
    expect(keys(socialListeningRangeFor(client({ ...SL, firstMonth: '2026-11' }), 'CLIENT_VIEWER', undefined, DEC15))).toEqual(['2026-11'])
    const early = client({ ...SL, firstMonth: '2026-11' }, { firstMonth: '2026-08', clientMonths: 2, opensOnDay: 8 })
    expect(keys(socialListeningRangeFor(early, 'CLIENT_VIEWER', undefined, { ...DEC4, today: '2026-12-08' }))).toEqual(['2026-11'])
    expect(keys(socialListeningRangeFor(early, 'CLIENT_VIEWER', undefined, { ...DEC4, today: '2026-12-07' }))).toEqual([])
  })

  test('a request for a month before firstMonth is served the newest month, not logged as hidden', () => {
    const r = socialListeningRangeFor(client({ ...SL, firstMonth: '2026-11' }), 'CLIENT_VIEWER', 'custom:2026-10-01,2026-10-31', DEC15)!
    expect([r.month?.key, r.outcome, r.hiddenMonthAttempt]).toEqual(['2026-11', 'replaced', false])
    const t = socialListeningRangeFor(client({ ...SL, firstMonth: '2026-11' }), 'INTERNAL_ADMIN', 'custom:2026-10-01,2026-10-31', DEC4)!
    expect([t.month?.key, t.outcome]).toEqual(['2026-11', 'replaced'])
  })

  test('a firstMonth at or before reportingMonths.firstMonth changes nothing', () => {
    for (const fm of ['2026-08', '2026-01']) {
      expect(socialListeningRangeFor(client({ ...SL, firstMonth: fm }), 'CLIENT_VIEWER', undefined, DEC15)).toEqual(lockedRangeFor(client(SL), 'CLIENT_VIEWER', undefined, DEC15))
    }
  })

  test('a malformed or off Social Listening setting, or a malformed reportingMonths, falls back to lockedRangeFor', () => {
    for (const c of [client({ ...SL, firstMonth: 'Nov' }), client({ enabled: false, firstMonth: '2026-11' }), client({ ...SL, firstMonth: '2026-11' }, { firstMonth: 'bad' })]) {
      expect(socialListeningRangeFor(c, 'CLIENT_VIEWER', undefined, DEC15)).toEqual(lockedRangeFor(c, 'CLIENT_VIEWER', undefined, DEC15))
    }
  })
})
