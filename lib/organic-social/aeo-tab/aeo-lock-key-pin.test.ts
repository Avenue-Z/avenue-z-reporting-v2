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
// The same release adds the client's leave-out list (leaveOut) to the key, and takes min from the client's setting.
//
// 2026-12-29: the key gained `names` ('learned'): a day Peec left the channel name off now takes the name it gives that post on another day of
// the pull (channel-names.ts), so months and year to date views reaching before 2026-09-08 change. Re-pinned deliberately after a read-only check
// that day: production has no AEO lock row, and staging's saved months (Renaissance, in review) are pulled again on their next view. No client has
// seen the tab.

const { readLock } = vi.hoisted(() => ({ readLock: vi.fn(async (): Promise<{ response: unknown } | null> => ({ response: { stored: true } })) }))
vi.mock('@/lib/organic-social/response-lock-store', () => ({ readLock, writeLock: vi.fn() }))

import { getAeoTabData } from './data'

const CLIENT = { id: 'c1', slug: 'client-a', dashSocialConfig: { brandId: 7, reportingMonths: { firstMonth: '2026-08' } } }
const SETTING = { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram' as const, minCompetitors: 2, leaveOutChannels: [] }
const request = (range: 'month' | 'ytd' | 'all', start: string, min = 2) => ({
  client: CLIENT, projectId: 'or_fixed_project', setting: { ...SETTING, minCompetitors: min }, window: { start, end: '2026-09-30' }, asOf: '2026-09-30', range, deadlineMs: 1000, today: '2026-10-12',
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
    '7b5375bbebd65f073a60467a927d2e7fa2d98f358d129ea01a3c2babf7805727', // Month, min 2
    '5b08fc9cad137d9e556a08cce0febad6331832c62203b786cd3c4a31877090f8', // YTD, min 2
    '65bca6999ee20fdd23e201fb1ce7d38756634167979daea6ed0796817625e4f9', // All time, min 2
    'a223215e7f348d90e1c1d62cf33410a6c13cf3123044445e0b3373751a6b4a2c', // Month, min 1
  ])
})
