import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/ga4/client', () => ({
  parseDateRange: (r: string) => { const [startDate, endDate] = r.split(','); return { startDate, endDate } },
  deriveCompareRange: vi.fn(),
}))
vi.mock('@/lib/supermetrics/client', () => ({
  smQuery: vi.fn(async () => ({ header: [], rows: [] })),
  parseSmRows: vi.fn(),
  DS_IDS: { GOOGLE_ADS: 'AW', LINKEDIN: 'LIA' },
}))
vi.mock('@/lib/bq/linkedin', async (orig) => ({ ...(await orig<typeof import('@/lib/bq/linkedin')>()), readLinkedInMarts: vi.fn() }))

import { getClientBySlug } from '@/lib/db/queries'
import { smQuery, parseSmRows } from '@/lib/supermetrics/client'
import { readLinkedInMarts } from '@/lib/bq/linkedin'
import { linkedinQuery } from './base'

const RANGE = '2026-09-01,2026-09-30'

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.stubEnv('SM_KEY', 'k')
  vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('linkedinQuery backend', () => {
  test('reach comes from the marts with the sums; Supermetrics is never called (C4; C1 merged it in live)', async () => {
    vi.mocked(readLinkedInMarts).mockResolvedValue([{ spend: '100', impressions: '5000', approximateUniqueImpressions: '2100' }])
    const rows = await linkedinQuery('renaissance', ['spend', 'impressions', 'approximateUniqueImpressions'], RANGE)
    expect(rows).toEqual([{ spend: '100', impressions: '5000', approximateUniqueImpressions: '2100' }])
    expect(readLinkedInMarts).toHaveBeenCalledWith('503368877', ['spend', 'impressions', 'approximateUniqueImpressions'], '2026-09-01', '2026-09-30', undefined)
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('reach with a dimension is unsupported in the marts: it throws, logged, and never goes live (C10)', async () => {
    const actual = await vi.importActual<typeof import('@/lib/bq/linkedin')>('@/lib/bq/linkedin')
    vi.mocked(readLinkedInMarts).mockImplementation(actual.readLinkedInMarts)
    await expect(linkedinQuery('renaissance', ['Date', 'approximateUniqueImpressions'], RANGE)).rejects.toMatchObject({ name: 'BqUnavailable', reason: 'unsupported' })
    expect(smQuery).not.toHaveBeenCalled()
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ source: 'linkedin', slug: 'renaissance', reason: 'unsupported', served: 'none' })
  })
  test('geography (memberRegion) is read from the marts, no longer a gap served live', async () => {
    vi.mocked(readLinkedInMarts).mockResolvedValue([{ _reach: 'preset-only' }])
    expect(await linkedinQuery('renaissance', ['memberRegion', 'spend'], RANGE, { maxRows: 500 })).toEqual([{ _reach: 'preset-only' }])
    expect(readLinkedInMarts).toHaveBeenCalledWith('503368877', ['memberRegion', 'spend'], '2026-09-01', '2026-09-30', 500)
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('with only Google Ads switched to bq (the C1 production config), LinkedIn stays live and never reads BigQuery', async () => {
    vi.stubEnv('DATA_BACKEND_LINKEDIN', '')
    vi.stubEnv('DATA_BACKEND_GOOGLEADS', 'bq')
    vi.mocked(parseSmRows).mockReturnValue([{ spend: 'LIVE' }])
    expect(await linkedinQuery('renaissance', ['spend'], RANGE)).toEqual([{ spend: 'LIVE' }])
    expect(readLinkedInMarts).not.toHaveBeenCalled()
    expect(vi.mocked(smQuery).mock.calls[0][0].fields).toEqual(['spend'])
  })
  test('BigQuery needs no Supermetrics key: a client without one is served from the marts', async () => {
    vi.stubEnv('BQ_CLIENTS', 'bq-only')
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '1' }, smApiKeyEnvVar: null } as never)
    vi.mocked(readLinkedInMarts).mockResolvedValue([{ spend: '1.5' }])
    expect(await linkedinQuery('bq-only', ['spend'], RANGE)).toEqual([{ spend: '1.5' }])
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('off BigQuery, a client without a Supermetrics key still fails, naming the missing setting', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '1' }, smApiKeyEnvVar: null } as never)
    await expect(linkedinQuery('bq-only', ['spend'], RANGE)).rejects.toThrow('sm_api_key_env_var missing for bq-only')
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('a BigQuery failure throws and is logged; Supermetrics is never called (C10, finding 6)', async () => {
    vi.mocked(readLinkedInMarts).mockRejectedValue(new Error('timeout'))
    await expect(linkedinQuery('renaissance', ['spend'], RANGE)).rejects.toThrow('timeout')
    expect(smQuery).not.toHaveBeenCalled()
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ event: 'bq_fallback', source: 'linkedin', slug: 'renaissance', reason: 'error', served: 'none' })
  })
  test('a range the marts do not hold yet (ending today) throws stale, never live', async () => {
    vi.mocked(readLinkedInMarts).mockRejectedValue(Object.assign(new Error('mart_linkedin_campaign_performance holds account 503368877 through 2026-09-29; range ends 2026-09-30'), { name: 'BqUnavailable', reason: 'stale' }))
    await expect(linkedinQuery('renaissance', ['spend'], RANGE)).rejects.toThrow('through 2026-09-29')
    expect(smQuery).not.toHaveBeenCalled()
  })
  test('passes maxRows through to the mart read', async () => {
    vi.mocked(readLinkedInMarts).mockResolvedValue([])
    await linkedinQuery('renaissance', ['creativeDscName', 'spend'], RANGE, { maxRows: 200 })
    expect(readLinkedInMarts).toHaveBeenCalledWith('503368877', ['creativeDscName', 'spend'], '2026-09-01', '2026-09-30', 200)
  })
  test.each([[{ filters: 'campaignName==X' }], [{ settings: { foo: 1 } }]])('a query with Supermetrics %j is refused: the marts would ignore it, and live is gone (C10)', async (opts) => {
    await expect(linkedinQuery('renaissance', ['spend'], RANGE, opts)).rejects.toMatchObject({ name: 'BqUnavailable', reason: 'unsupported' })
    expect(readLinkedInMarts).not.toHaveBeenCalled()
    expect(smQuery).not.toHaveBeenCalled()
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ source: 'linkedin', reason: 'unsupported', served: 'none' })
  })
  test.each([[{ filters: 'campaignName==X' }], [{ settings: { foo: 1 } }]])('switched off, a query with Supermetrics %j still goes live with them', async (opts) => {
    vi.stubEnv('DATA_BACKEND_LINKEDIN', '')
    vi.mocked(parseSmRows).mockReturnValue([{ spend: 'LIVE' }])
    expect(await linkedinQuery('renaissance', ['spend'], RANGE, opts)).toEqual([{ spend: 'LIVE' }])
    expect(vi.mocked(smQuery).mock.calls[0][0]).toMatchObject(opts)
  })
})
