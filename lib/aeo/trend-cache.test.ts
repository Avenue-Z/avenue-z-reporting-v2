import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Issue 885: the trend chart's year turns at midnight New York, but a cached result is filed under the UTC date, which turns
// five hours earlier. Without the year in the key, New Year's Eve's answer ("Year to date") was still served after midnight.
const { keys } = vi.hoisted(() => ({ keys: [] as string[] }))
vi.mock('next/cache', () => ({
  unstable_cache: (_fn: unknown, parts: string[]) => async (...args: unknown[]) => { keys.push(JSON.stringify([parts, args])); return {} },
}))

import { getPeecOverview } from '@/lib/peec/client'
import { getPeecVisibilityV2 } from '@/lib/peec/visibility-v2'
import { getProfoundOverview } from '@/lib/profound/client'
import { getProfoundVisibilityV2 } from '@/lib/profound/visibility-v2'

describe.each([
  ['getPeecOverview', () => getPeecOverview('c', 'last_30_days')],
  ['getPeecVisibilityV2', () => getPeecVisibilityV2('c', 'last_30_days', 'previous_period')],
  ['getProfoundOverview', () => getProfoundOverview('c', 'last_30_days')],
  ['getProfoundVisibilityV2', () => getProfoundVisibilityV2('c', 'last_30_days', 'previous_period')],
] as const)('%s', (_name, get) => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers() })
  const keyAt = async (now: string) => {
    vi.setSystemTime(new Date(now))
    keys.length = 0
    await get()
    expect(keys).toHaveLength(1)
    return keys[0]
  }

  it('is not served across midnight New York on New Year, inside one UTC day', async () => {
    expect(await keyAt('2027-01-01T04:59:00Z')).not.toBe(await keyAt('2027-01-01T05:01:00Z'))
  })
  it('is not served across midnight New York on Feb 1, when the chart goes back to the year to date', async () => {
    expect(await keyAt('2027-02-01T04:59:00Z')).not.toBe(await keyAt('2027-02-01T05:01:00Z'))
  })
  it('is still one entry a UTC day the rest of the time', async () => {
    expect(await keyAt('2026-11-30T00:30:00Z')).toBe(await keyAt('2026-11-30T23:30:00Z'))
    expect(await keyAt('2027-01-15T04:59:00Z')).toBe(await keyAt('2027-01-15T05:01:00Z'))
  })
})
