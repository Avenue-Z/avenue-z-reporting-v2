import { beforeEach, describe, expect, test, vi } from 'vitest'

// Records each cached() wrapper's options, so the test can see which reads are health-critical.
const cachedOpts = vi.hoisted(() => new Map<string, { healthCritical?: boolean }>())
vi.mock('@/lib/cache', () => ({
  cached: (_v: string, fn: string, impl: unknown, opts: { healthCritical?: boolean }) => {
    cachedOpts.set(fn, opts)
    return impl
  },
}))
vi.mock('./client', () => ({ martRef: (t: string) => t, bqRows: vi.fn(async () => [{ spend: 1 }]) }))
vi.mock('./freshness', () => ({ assertCovers: vi.fn(async () => undefined) }))

import { bqRows } from './client'
import { assertCovers } from './freshness'
import { BqUnavailable } from './errors'
import { buildLiSql, readLinkedInMarts } from './linkedin'

const ACCOUNT = '503368877'
const KPI = ['spend', 'impressions', 'clicks', 'landingPageClicks']

beforeEach(() => {
  vi.mocked(bqRows).mockClear()
  vi.mocked(assertCovers).mockReset().mockResolvedValue(undefined)
})

describe('readLinkedInMarts freshness', () => {
  test("a range the account's rows do not reach is refused as stale before any read (LinkedIn's only staleness guard)", async () => {
    vi.mocked(assertCovers).mockRejectedValueOnce(new BqUnavailable('stale', 'behind'))
    await expect(readLinkedInMarts(ACCOUNT, ['spend'], '2026-09-01', '2026-09-30')).rejects.toMatchObject({ reason: 'stale' })
    expect(bqRows).not.toHaveBeenCalled()
  })

  test('every mart the read touches is checked for the account: the creative mart can be behind the campaign mart', async () => {
    await readLinkedInMarts(ACCOUNT, KPI, '2026-09-01', '2026-09-30')
    const quiet = { healthCritical: false }
    expect(assertCovers).toHaveBeenCalledWith('mart_linkedin_campaign_performance', ACCOUNT, '2026-09-30', quiet)
    expect(assertCovers).toHaveBeenCalledWith('mart_linkedin_creative_performance', ACCOUNT, '2026-09-30', quiet)
  })

  test('the creative mart behind alone refuses the read', async () => {
    vi.mocked(assertCovers).mockImplementation(async (table: string) => {
      if (table === 'mart_linkedin_creative_performance') throw new BqUnavailable('stale', 'behind')
    })
    await expect(readLinkedInMarts(ACCOUNT, KPI, '2026-09-01', '2026-09-30')).rejects.toMatchObject({ reason: 'stale' })
  })

  test('a failed mart read is not health-critical: the caller serves it live, so the page is not down', () => {
    expect(cachedOpts.get('readLinkedInMarts')).toMatchObject({ healthCritical: false })
  })
})

describe('buildLiSql account filter', () => {
  test.each([['mart_linkedin_campaign_performance', ['spend']], ['mart_linkedin_creative_performance', ['creativeDscName', 'spend']]])(
    '%s reads one account only, as a parameter',
    async (table, fields) => {
      expect(buildLiSql({ table, fields })).toContain('where cast(ACCOUNT_ID as string) = @account')
      await readLinkedInMarts(ACCOUNT, fields, '2026-09-01', '2026-09-30')
      expect(vi.mocked(bqRows).mock.calls[0][1]).toMatchObject({ account: ACCOUNT })
    },
  )
})
