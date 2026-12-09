import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { FIXTURE_PEEC_CTX } from './parts/__fixtures__/peec-ctx'

// 9 Dec 2026: Peec answered Renaissance's overview with 429s, getPeecOverview rejected, and the page read "No AEO
// provider is configured for this client." for a client that has one (finding 6 of
// docs/qa/profound-overview-named-columns-code-review.md). A configured provider that failed now gets a load-failed
// card and a log line naming the client, the provider and the error.

const getPeecOverview = vi.fn()
const getProfoundOverview = vi.fn()

const clients: Record<string, { peec: string | null; profound: string | null }> = {}

vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async (slug: string) => ({
    peecCustomerProjectId: clients[slug]?.peec ?? null,
    profoundCategoryId: clients[slug]?.profound ?? null,
    ga4PropertyId: null,
    ga4Config: null,
    reportSectionConfig: { 'peec-ai': {} },
  })),
  getSectionTemplate: vi.fn(async () => null),
}))
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: (...a: unknown[]) => getPeecOverview(...a) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: (...a: unknown[]) => getProfoundOverview(...a) }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: vi.fn(async () => null) }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: vi.fn(async () => ({})) }))

let PeecAIReport: typeof import('./index').PeecAIReport
beforeAll(async () => {
  ;({ PeecAIReport } = await import('./index'))
}, 90_000)

let errorLog: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  getPeecOverview.mockReset()
  getProfoundOverview.mockReset()
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
})

const render = async (slug: string) =>
  renderToStaticMarkup((await PeecAIReport({ audience: 'internal', clientSlug: slug, dateRange: 'last_30_days' })) as ReactElement)

describe('PeecAIReport when a provider fails', () => {
  it('says "not configured" only when the client has no provider', async () => {
    clients['none'] = { peec: null, profound: null }
    const html = await render('none')
    expect(html).toContain('No AEO provider is configured for this client.')
    expect(getPeecOverview).not.toHaveBeenCalled()
  })

  it('a configured Peec that rejects gets a load-failed card, not "not configured", and a log line', async () => {
    clients['peec-429'] = { peec: 'p', profound: null }
    getPeecOverview.mockRejectedValue(new Error('Peec.AI API error 429: /reports/brands'))
    const html = await render('peec-429')
    expect(html).not.toContain('No AEO provider is configured')
    expect(html).toContain("Couldn&#x27;t load AI visibility data")
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('[aeo] peec overview failed slug=peec-429'))
  })

  it('when both are configured and both reject, still the load-failed card', async () => {
    clients['both-fail'] = { peec: 'p', profound: 'c' }
    getPeecOverview.mockRejectedValue(new Error('boom'))
    getProfoundOverview.mockRejectedValue(new Error('boom'))
    const html = await render('both-fail')
    expect(html).not.toContain('No AEO provider is configured')
    expect(html).toContain("Couldn&#x27;t load AI visibility data")
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('[aeo] profound overview failed slug=both-fail'))
  })

  it('when one of two providers fails, the other still renders, and the failure is logged', async () => {
    clients['profound-fails'] = { peec: 'p', profound: 'c' }
    getPeecOverview.mockResolvedValue(FIXTURE_PEEC_CTX.data)
    getProfoundOverview.mockRejectedValue(new Error('Profound API error 503: /v1/reports/visibility'))
    const out = await PeecAIReport({ audience: 'internal', clientSlug: 'profound-fails', dateRange: 'last_30_days' })
    expect(JSON.stringify(out, (_k, v) => (typeof v === 'function' ? undefined : v))).not.toContain('No AEO provider')
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('[aeo] profound overview failed slug=profound-fails'))
  })
})
