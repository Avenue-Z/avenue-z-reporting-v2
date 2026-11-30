import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'
import { overviewCompare } from './compare'
import { deriveCompareRange } from '@/lib/ga4/client'

const getPeecOverview = vi.fn()
const getProfoundOverview = vi.fn()
const ga4Query = vi.fn()

vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({
    peecCustomerProjectId: 'p',
    profoundCategoryId: 'pc',
    ga4PropertyId: 'g',
    reportSectionConfig: {},
  })),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: (...a: unknown[]) => getPeecOverview(...a) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: (...a: unknown[]) => getProfoundOverview(...a) }))
vi.mock('@/lib/ga4/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ga4/client')>()
  return { ...actual, ga4Query: (...a: unknown[]) => ga4Query(...a) }
})

type Report = typeof import('../index').PeecAIReport

// PR 532 review, finding 4: the report is imported once per layout, in beforeAll with its own limit, so no case pays
// the cold import against the test timeout. Each case also uses its own client slug and reads only its own calls, so
// a case that times out and keeps running can never land its calls in the next case's assertions.
let v1: Report
let v2: Report
beforeAll(async () => {
  vi.resetModules()
  v1 = (await import('../index')).PeecAIReport
  vi.resetModules()
  vi.doMock('./sections', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./sections')>()
    return { ...actual, V2_PART_SECTIONS: { 'footer@1': '05' } }
  })
  v2 = (await import('../index')).PeecAIReport
  vi.doUnmock('./sections')
}, 60_000)

const iso = (r: { startDate: string; endDate: string } | null) => `${r!.startDate},${r!.endDate}`
const callsFor = (fn: ReturnType<typeof vi.fn>, slug: string) => fn.mock.calls.filter((c) => c[0] === slug)
const ga4For = (slug: string) => ga4Query.mock.calls.map((c) => c[0] as { clientSlug: string; dateRange: string }).filter((a) => a.clientSlug === slug)

beforeEach(() => {
  getPeecOverview.mockReset().mockResolvedValue(FIXTURE_PEEC_CTX.data)
  getProfoundOverview.mockReset().mockResolvedValue(null)
  ga4Query.mockReset().mockResolvedValue({ rows: [] })
})

describe('PeecAIReport compare wiring', () => {
  it('v1 ignores compareRange and deltas', async () => {
    await v1({ audience: 'internal', clientSlug: 'v1-case', dateRange: 'last_30_days', compareRange: 'previous_year', deltas: 'off' })
    expect(callsFor(getPeecOverview, 'v1-case')).toEqual([['v1-case', 'last_30_days']])
    expect(callsFor(getProfoundOverview, 'v1-case')).toEqual([['v1-case', 'last_30_days']])
    expect(ga4For('v1-case')[1].dateRange).toBe(iso(deriveCompareRange('last_30_days', 'previous_period')))
  })

  it('v2 previous_year reaches both fetchers and the GA4 prior window', async () => {
    await v2({ audience: 'internal', clientSlug: 'v2-yoy', dateRange: 'last_30_days', compareRange: 'previous_year', deltas: 'off' })
    expect(callsFor(getPeecOverview, 'v2-yoy')).toEqual([['v2-yoy', 'last_30_days', 'previous_year']])
    expect(callsFor(getProfoundOverview, 'v2-yoy')).toEqual([['v2-yoy', 'last_30_days', 'previous_year']])
    expect(ga4For('v2-yoy')[1].dateRange).toBe(iso(deriveCompareRange('last_30_days', 'previous_year')))
  })

  it('v2 none fetches previous period and hides deltas', async () => {
    await v2({ audience: 'internal', clientSlug: 'v2-none', dateRange: 'last_30_days', compareRange: 'none' })
    expect(callsFor(getPeecOverview, 'v2-none')).toEqual([['v2-none', 'last_30_days']])
    expect(callsFor(getProfoundOverview, 'v2-none')).toEqual([['v2-none', 'last_30_days']])
  })
})

describe('overviewCompare', () => {
  it('none on v2', () => {
    expect(overviewCompare(true, 'none', undefined)).toEqual({ compare: 'none', showDeltas: false, fetchMode: 'previous_period' })
  })
  it('previous_year on v2 with deltas off', () => {
    expect(overviewCompare(true, 'previous_year', 'off')).toEqual({ compare: 'previous_year', showDeltas: false, fetchMode: 'previous_year' })
  })
  it('v1 ignores both', () => {
    expect(overviewCompare(false, 'previous_year', 'off')).toEqual({ compare: 'previous_period', showDeltas: true, fetchMode: 'previous_period' })
  })
})
