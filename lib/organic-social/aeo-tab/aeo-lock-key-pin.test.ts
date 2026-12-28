import { beforeEach, expect, test, vi } from 'vitest'

// The AEO Informed Social lock keys, pinned the way lib/organic-social/lock-key-pin.test.ts pins the Dash ones (Paul, PR 256): this records
// the keys getAeoTabData HANDS the lock store for fixed requests, not keys recomputed here.
//
// If a hash below changes, the key's inputs changed (a field, its name, the contract version). That is never free: every lock already stored
// under the old key becomes unreachable, and those months silently recapture from live Peec, the only signal a `late lock` warning. Decide
// deliberately, then update the pin: recapture is fine for a month no client has seen; otherwise map the old keys forward first.
//
// 2026-11-13, issue 451: the key gained `compare` (only MoM compares; in January MoM and YTD are the same window). Re-pinned deliberately: a
// read-only check that day found no AEO lock row in production, staging or dev (no client has the tab on), so no stored lock was orphaned.
//
// 2026-11-13, later (spec 2026-11-13-aeo-tag-selector-design.md, C4): the key gained `via` (AEO_TAB_SELECTOR_VIA, the source tag), so every
// stored month is one pulled through Jasmine's tag. Re-pinned deliberately after a read-only check at 20:03 UTC: production and dev had no
// AEO lock row; staging had 5 (Renaissance, from that day's review: September MoM; October MoM, YTD, All time and MoM at min 3). Those
// become unreachable and recapture through the tag on their next view. The tag and the old classification gave identical results in every
// pull and view that day, so only Peec's late citations can move a recaptured number, and each recapture logs a `late lock` line.
//
// 2026-12-28 (spec 2026-12-28-aeo-tab-concept-rebuild.md, M1 and 4.7): contract 2.0.0, because the stored result gains the post lists and the
// trend. Re-pinned deliberately after a read-only check that day: production has no AEO lock row, and staging's saved months (Renaissance, in
// review) are pulled again on their next view, each with a `late lock` line. No client has seen the tab.

const { readLock } = vi.hoisted(() => ({ readLock: vi.fn(async (): Promise<{ response: unknown } | null> => ({ response: { stored: true } })) }))
vi.mock('@/lib/organic-social/response-lock-store', () => ({ readLock, writeLock: vi.fn() }))

import { getAeoTabData } from './data'

const CLIENT = { id: 'c1', slug: 'client-a', dashSocialConfig: { brandId: 7, reportingMonths: { firstMonth: '2026-08' } } }
const SETTING = { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram' as const, minCompetitors: 2, leaveOutChannels: [] }
const request = (range: 'month' | 'ytd' | 'all', start: string, min = 2) => ({
  client: CLIENT, projectId: 'or_fixed_project', setting: SETTING, window: { start, end: '2026-09-30' }, asOf: '2026-09-30', min, range, deadlineMs: 1000, today: '2026-10-12',
})

beforeEach(() => readLock.mockClear())

test('the lock keys a September view hands the store, per range and min, are pinned', async () => {
  const keys: string[] = []
  for (const r of [request('month', '2026-09-01'), request('ytd', '2026-01-01'), request('all', '2026-01-22'), request('month', '2026-09-01', 1)]) {
    readLock.mockClear()
    await getAeoTabData(r)
    keys.push(String((readLock.mock.calls[0] as unknown[])[1]))
  }
  expect(keys).toEqual([
    '04181bc997ecf4af3e2993d4309d22a1e57ee98da6e8b050246022e1a184bbdc', // Month, min 2
    '25366cceb6616bf8453038b64edfcadc48a636a357cd5afa06396bbfb5237b5c', // YTD, min 2
    '743f31dabca0d5243cdf1efafccd32ad4876103beb9b586d7001ead3553df9f3', // All time, min 2
    'f3200ee9d14f0ccbc11d1b20f8e6ba322c1077234211da16ca05cc34a32cb5ce', // Month, min 1
  ])
})
