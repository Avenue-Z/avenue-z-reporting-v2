import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A client moved off Peec (Profound only) has no peecCustomerProjectId. Every Peec fetch for it must
// come back empty, never read the env project: PEEC_AI_PROJECT_ID is set in every Vercel environment
// and points at another client's Peec project.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (slug: string) => getClientBySlug(slug) }))

import { getPeecOverview } from './client'
import { getUrlCitations, getOwnedUrlCitations, getPlacementCitations, getDomainCoverage } from './url-citations'
import { getCoverageProjection, EMPTY_COVERAGE_PROJECTION } from './coverage-projection'
import { getPlacementCitationDates } from './citation-dates'

const window = { startDate: '2026-11-01', endDate: '2026-11-30' }
let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('PEEC_AI_PROJECT_ID', 'ENV_PROJECT')
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'token')
  vi.stubEnv('PEEC_AI_YOUR_BRAND', 'Env Brand')
  fetchSpy = vi.fn(async () => Response.json({ data: [], totalCount: 0 }))
  vi.stubGlobal('fetch', fetchSpy)
  getClientBySlug.mockResolvedValue({ slug: 'profound-only', peecCustomerProjectId: null, peecYourBrand: null, profoundCategoryId: 'cat1', domain: 'example.com' })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); getClientBySlug.mockReset() })

describe('a client with no Peec project', () => {
  it('getPeecOverview refuses rather than reading the env project', async () => {
    await expect(getPeecOverview('profound-only', 'last_30_days')).rejects.toThrow(/no Peec project configured for profound-only/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('every citation and coverage fetch comes back empty without calling Peec', async () => {
    expect(await getUrlCitations('profound-only', window)).toEqual([])
    expect(await getOwnedUrlCitations('profound-only', ['example.com'], window)).toEqual({ rows: [], totalCitationCount: 0, complete: true })
    expect(await getPlacementCitations('profound-only', ['example.com/a'], window)).toEqual([])
    expect(await getDomainCoverage('profound-only', window)).toMatchObject({ promptIdsByDomain: {}, tagIdsByDomain: {} })
    expect(await getCoverageProjection('profound-only', window)).toEqual(EMPTY_COVERAGE_PROJECTION)
    expect(await getPlacementCitationDates('profound-only', { ...window, targetHosts: ['example.com'] })).toEqual({})
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a client that has a Peec project still queries its own project, never the env one', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'peec-client', peecCustomerProjectId: 'CLIENT_PROJECT', peecYourBrand: 'Mine', domain: 'mine.com' })
    await getUrlCitations('peec-client', window)
    expect(fetchSpy).toHaveBeenCalled()
    const sent = fetchSpy.mock.calls.map(([url, init]) => `${String(url)} ${String((init as RequestInit | undefined)?.body ?? '')}`)
    expect(sent.every((s) => s.includes('CLIENT_PROJECT') && !s.includes('ENV_PROJECT'))).toBe(true)
  })
})
