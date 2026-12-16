import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))

import { bqRows } from './client'
import { assertCovers, freshThrough } from './freshness'

/**
 * A fake warehouse: the newest day per table across every account (`all`), and per account.
 * Reads the SQL the way BigQuery would, so a query that drops its account filter answers with `all`.
 */
function warehouse(newest: Record<string, { all: string | null; [account: string]: string | null }>) {
  vi.mocked(bqRows).mockImplementation(async (sql: string, params: Record<string, unknown>) => {
    const table = Object.keys(newest).find((t) => sql.includes(`from ${t}`))
    if (!table) throw new Error(`unexpected table in ${sql}`)
    const byAccount = /ACCOUNT_ID/.test(sql)
    const d = byAccount ? newest[table][String(params.account)] ?? null : newest[table].all
    return [{ d }]
  })
}

beforeEach(() => {
  vi.mocked(bqRows).mockReset()
})

describe('freshThrough', () => {
  test("an account behind the rest of its mart is behind: one account's failed pull is not hidden by the others", async () => {
    warehouse({ mart_googleads_campaign_performance: { all: '2026-11-16', '4136001852': '2026-11-15' } })
    expect(await freshThrough('mart_googleads_campaign_performance', '4136001852')).toBe('2026-11-15')
  })

  test('the query for the account filters on that account, as a parameter', async () => {
    warehouse({ mart_a: { all: '2026-11-16', acct: '2026-11-16' } })
    await freshThrough('mart_a', 'acct')
    const byAccount = vi.mocked(bqRows).mock.calls.find(([sql]) => /ACCOUNT_ID/.test(sql))!
    expect(byAccount[0]).toMatch(/where cast\(ACCOUNT_ID as string\) = @account/)
    expect(byAccount[1]).toEqual({ account: 'acct' })
  })

  test('a mart whose build stopped is behind even when the account looks current', async () => {
    // The conversion mart is vouched for by the campaign mart's account day, so its own table-wide day still counts.
    warehouse({
      mart_googleads_conversion_action: { all: '2026-11-12' },
      mart_googleads_campaign_performance: { all: '2026-11-16', '4136001852': '2026-11-16' },
    })
    expect(await freshThrough('mart_googleads_conversion_action', '4136001852')).toBe('2026-11-12')
  })

  test.each([
    ['mart_googleads_conversion_action', 'mart_googleads_campaign_performance'],
    ['mart_googleads_keyword_conversion', 'mart_googleads_keyword_performance'],
    ['mart_googleads_geo_conversion', 'mart_googleads_geo_performance'],
  ])("a day with no conversions leaves no %s row: the account's day comes from %s, pulled with it", async (sparse, dense) => {
    warehouse({
      [sparse]: { all: '2026-11-16', '4136001852': '2026-11-13' },
      [dense]: { all: '2026-11-16', '4136001852': '2026-11-16' },
    })
    expect(await freshThrough(sparse, '4136001852')).toBe('2026-11-16')
  })

  test('the dense mart behind for the account holds the sparse one back too', async () => {
    warehouse({
      mart_googleads_geo_conversion: { all: '2026-11-16', '4136001852': '2026-11-16' },
      mart_googleads_geo_performance: { all: '2026-11-16', '4136001852': '2026-11-14' },
    })
    expect(await freshThrough('mart_googleads_geo_conversion', '4136001852')).toBe('2026-11-14')
  })

  test.each([
    ['the mart is empty', { all: null, acct: null }],
    ['the account has no rows', { all: '2026-11-16', acct: null }],
  ])('%s: nothing to vouch for (null)', async (_, t) => {
    warehouse({ mart_a: t })
    expect(await freshThrough('mart_a', 'acct')).toBeNull()
  })

  test('a malformed day is not a day (null)', async () => {
    warehouse({ mart_a: { all: '16/11/2026', acct: '2026-11-16' } })
    expect(await freshThrough('mart_a', 'acct')).toBeNull()
  })
})

describe('assertCovers', () => {
  test('passes when the account holds the range end', async () => {
    warehouse({ mart_a: { all: '2026-10-12', acct: '2026-10-12' } })
    await expect(assertCovers('mart_a', 'acct', '2026-10-12')).resolves.toBeUndefined()
  })
  test('a range ending after the newest day is stale (this_month, or before the nightly)', async () => {
    warehouse({ mart_a: { all: '2026-10-11', acct: '2026-10-11' } })
    await expect(assertCovers('mart_a', 'acct', '2026-10-12')).rejects.toMatchObject({ reason: 'stale' })
  })
  test("a range the mart holds but this account's rows do not is stale, and the message names the account", async () => {
    warehouse({ mart_a: { all: '2026-10-12', acct: '2026-10-10' } })
    await expect(assertCovers('mart_a', 'acct', '2026-10-12')).rejects.toMatchObject({
      reason: 'stale',
      message: expect.stringContaining('account acct'),
    })
  })
  test('an empty mart is stale', async () => {
    warehouse({ mart_a: { all: null, acct: null } })
    await expect(assertCovers('mart_a', 'acct', '2026-01-01')).rejects.toMatchObject({ reason: 'stale' })
  })
})
