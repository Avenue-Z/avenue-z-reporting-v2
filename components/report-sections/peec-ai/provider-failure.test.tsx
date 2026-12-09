import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement, ReactNode } from 'react'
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

type TabsProps = { availableProviders: string[]; sections: Record<string, ReactNode> }
/** The ProviderTabs element in the page's returned tree. */
function findProviderTabs(node: unknown): TabsProps {
  const seen: unknown[] = [node]
  while (seen.length) {
    const n = seen.pop()
    if (Array.isArray(n)) { seen.push(...n); continue }
    if (n && typeof n === 'object' && 'props' in n) {
      const props = (n as ReactElement<Record<string, unknown>>).props
      if ('availableProviders' in props) return props as unknown as TabsProps
      seen.push(props.children)
    }
  }
  throw new Error('no ProviderTabs in the tree')
}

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

  it('when one of two providers fails, the other renders first and the failed one keeps its tab with a load-failed card', async () => {
    clients['peec-fails'] = { peec: 'p', profound: 'c' }
    getPeecOverview.mockRejectedValue(new Error('Peec.AI API error 429: /reports/brands'))
    getProfoundOverview.mockResolvedValue(FIXTURE_PEEC_CTX.data)
    const out = await PeecAIReport({ audience: 'internal', clientSlug: 'peec-fails', dateRange: 'last_30_days' })
    const tabs = findProviderTabs(out)
    // The working provider comes first, so it is the default tab and the one the PDF export prints.
    expect(tabs.availableProviders).toEqual(['profound', 'peec'])
    expect(renderToStaticMarkup(tabs.sections.peec as ReactElement)).toContain('Couldn&#x27;t load Peec AI data')
    expect((tabs.sections.profound as ReactElement<{ provider?: string }>).props.provider).toBe('profound') // the real section
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('[aeo] peec overview failed slug=peec-fails'))
  })
})
