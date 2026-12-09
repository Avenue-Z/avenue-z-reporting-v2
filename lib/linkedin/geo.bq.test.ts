// The Geography panel's fetch through linkedinQuery and the mart reader. Only the network edges are doubles
// (BigQuery's query call, Supermetrics' smQuery), as components/report-sections/linkedin-ads/index.bq.test.tsx.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/bq/client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))
vi.mock('@/lib/supermetrics/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supermetrics/client')>()),
  smQuery: vi.fn(async () => ({ header: [], rows: [] })),
  parseSmRows: vi.fn(() => []),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))

import { bqRows } from '@/lib/bq/client'
import { smQuery, parseSmRows } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'
import { getLinkedInGeoRows } from './geo'

/** The region lookup's answer, as its SQL orders it (spend desc, then region); the mart pulled today. */
function mart(rows: Record<string, unknown>[] | Error) {
  vi.mocked(bqRows).mockImplementation(async (sql: string) => {
    if (sql.includes('max(pulled_on)')) return [{ d: '2026-11-24' }]
    if (rows instanceof Error) throw rows
    return rows
  })
}
const region = (name: string, spend: number) =>
  ({ memberRegion: name, spend, impressions: 100, clicks: 5, oneClickLeads: null, placeholder: false, pulled_on: '2026-11-24' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.stubEnv('SM_KEY', 'k')
  vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
  vi.mocked(bqRows).mockReset()
  vi.mocked(smQuery).mockClear()
  vi.mocked(parseSmRows).mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('LinkedIn Geography on BigQuery', () => {
  test('a preset: the top 15 regions by spend, ties in the lookup order (region A-Z), NULL leads as 0; never live', async () => {
    const rows = [region('Texas', 800.1235), region('Alabama', 5), region('Ohio', 5), ...Array.from({ length: 17 }, (_, i) => region(`R${i}`, 1))]
    mart(rows)
    const out = await getLinkedInGeoRows('renaissance', 'last_30_days')
    expect(Array.isArray(out) && out.length).toBe(15)
    expect((out as { region: string }[]).slice(0, 3)).toEqual([
      { region: 'Texas', spend: 800.1235, impressions: 100, clicks: 5, leads: 0 },
      { region: 'Alabama', spend: 5, impressions: 100, clicks: 5, leads: 0 },
      { region: 'Ohio', spend: 5, impressions: 100, clicks: 5, leads: 0 },
    ])
    // last_30_days at noon on 2026-11-24 ends yesterday: the preset's own dates.
    expect(vi.mocked(bqRows).mock.calls.at(-1)![1]).toEqual({ account: '503368877', start: '2026-10-25', end: '2026-11-23' })
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('a preset with only the placeholder row has no regions: an empty panel, not a dash', async () => {
    mart([{ memberRegion: null, spend: null, impressions: null, clicks: null, oneClickLeads: null, placeholder: true, pulled_on: '2026-11-24' }])
    expect(await getLinkedInGeoRows('renaissance', 'last_30_days')).toEqual([])
  })
  test('a custom range has no snapshot: preset-only, never live', async () => {
    mart([])
    expect(await getLinkedInGeoRows('renaissance', 'custom:2026-11-03,2026-11-10')).toBe('preset-only')
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('a BigQuery failure is unavailable, never live', async () => {
    mart(new Error('Job timed out'))
    expect(await getLinkedInGeoRows('renaissance', 'last_30_days')).toBe('unavailable')
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('switched off: live Supermetrics, unchanged, and BigQuery is never asked', async () => {
    vi.stubEnv('DATA_BACKEND_LINKEDIN', '')
    vi.mocked(parseSmRows).mockReturnValue([
      { memberRegion: 'California', spend: '500', impressions: '20000', clicks: '250', oneClickLeads: '10' },
      { memberRegion: 'Texas', spend: '800', impressions: '30000', clicks: '300', oneClickLeads: '12' },
    ])
    expect(await getLinkedInGeoRows('renaissance', 'last_30_days')).toEqual([
      { region: 'Texas', spend: 800, impressions: 30000, clicks: 300, leads: 12 },
      { region: 'California', spend: 500, impressions: 20000, clicks: 250, leads: 10 },
    ])
    expect(vi.mocked(smQuery).mock.calls[0][0]).toMatchObject({ fields: ['memberRegion', 'spend', 'impressions', 'clicks', 'oneClickLeads'], maxRows: 500 })
    expect(bqRows).not.toHaveBeenCalled()
  })
})
