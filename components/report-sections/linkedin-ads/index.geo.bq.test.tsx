// #721 outer test (Thomas's review, 2026-12-10): the LinkedIn page on BigQuery through the real Geography reader
// (lib/linkedin/geo.ts → linkedinQuery → readLinkedInMarts → the region mart). Only BigQuery's query call and
// Supermetrics' smQuery are doubled; the KPI and creative parts are stubbed. The region double answers only for
// the exact dates of the stored snapshot row, as the mart's WINDOW clause does.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/bq/client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))
vi.mock('@/lib/supermetrics/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supermetrics/client')>()),
  smQuery: vi.fn(async () => ({ header: [], rows: [] })),
  parseSmRows: vi.fn(() => []),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/linkedin/creative', () => ({ getCreativeTree: vi.fn(async () => []) }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('@/components/report-sections/paid-search/kpi-grid', () => ({ KpiGrid: () => null }))
vi.mock('./creative-table', () => ({ LinkedInCreativeTable: () => null }))
vi.mock('@/components/charts/bar-chart', () => ({ BarChart: () => <div data-testid="chart" /> }))

import { bqRows } from '@/lib/bq/client'
import { smQuery } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'
import { LinkedInAdsReport } from './index'

const REGIONS = [
  { memberRegion: 'Ohio', spend: 90, impressions: 900, clicks: 9, oneClickLeads: 0, placeholder: false },
  { memberRegion: 'Texas', spend: 40, impressions: 400, clicks: 4, oneClickLeads: 0, placeholder: false },
]

/** The marts hold `through`, the snapshots were pulled `pulled`, and the region mart holds one row, for `stored`. */
function warehouse(o: { through: string; pulled: string; stored: string }) {
  const asked: string[] = []
  vi.mocked(bqRows).mockImplementation(async (sql: string, p?: Record<string, string | string[]>) => {
    if (sql.includes('max(event_date)')) return [{ d: o.through }]
    if (sql.includes('max(pulled_on)')) return [{ d: o.pulled }]
    if (sql.includes('mart_linkedin_region_by_range')) {
      asked.push(`${p?.start},${p?.end}`)
      return `${p?.start},${p?.end}` === o.stored ? REGIONS.map((r) => ({ ...r, pulled_on: o.pulled })) : []
    }
    if (sql.includes('reach_by_range')) return []
    return [{ spend: 100, impressions: 6000 }]
  })
  return asked
}

const realTz = process.env.TZ
const at = (iso: string) => {
  process.env.TZ = 'UTC'
  // TZ takes effect only in a forked worker (Vitest's default pool): fail loudly rather than run in the host's zone.
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
  vi.setSystemTime(new Date(iso))
}
const page = async (dateRange: string) => render(await LinkedInAdsReport({ clientSlug: 'renaissance', dateRange }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.stubEnv('SM_KEY', 'k')
  vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
  vi.mocked(bqRows).mockReset()
  vi.mocked(smQuery).mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  if (realTz === undefined) delete process.env.TZ
  else process.env.TZ = realTz
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('LinkedIn Geography on BigQuery asks for the stored snapshot dates (#721, Thomas)', () => {
  test('This Month at noon UTC on Dec 10: the Dec 1–9 row, not Dec 1–10, and the regions are shown', async () => {
    at('2026-12-10T12:00:00Z')
    const asked = warehouse({ through: '2026-12-09', pulled: '2026-12-10', stored: '2026-12-01,2026-12-09' })
    const { getAllByText, queryByText, getByTestId } = await page('this_month')
    expect(asked).toEqual(['2026-12-01,2026-12-09'])
    expect(getAllByText('Ohio').length).toBeGreaterThan(0)
    expect(getByTestId('chart')).toBeTruthy()
    expect(queryByText('Geography is shown for the preset date ranges only.')).toBeNull()
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('Last 30 Days at 02:00 UTC on Dec 10, both marts through Dec 8: the Nov 9–Dec 8 row, not Nov 10–Dec 9', async () => {
    at('2026-12-10T02:00:00Z')
    const asked = warehouse({ through: '2026-12-08', pulled: '2026-12-09', stored: '2026-11-09,2026-12-08' })
    const { getAllByText, queryByText, getByTestId } = await page('last_30_days')
    expect(asked).toEqual(['2026-11-09,2026-12-08'])
    expect(getAllByText('Ohio').length).toBeGreaterThan(0)
    expect(getByTestId('chart')).toBeTruthy()
    expect(queryByText('Geography is shown for the preset date ranges only.')).toBeNull()
    expect(smQuery).not.toHaveBeenCalled()
  })
})
